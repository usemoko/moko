use std::io::{self, BufRead, BufReader, Read};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::Mutex;
use std::sync::mpsc;
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Manager};

const HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(10);
const SHUTDOWN_GRACE: Duration = Duration::from_secs(2);

#[derive(Clone, Serialize)]
pub struct AgentConnection {
    url: String,
    token: String,
}

struct AgentSidecar {
    child: Child,
    stdin: ChildStdin,
}

pub struct AgentState {
    connection: Option<AgentConnection>,
    sidecar: Mutex<Option<AgentSidecar>>,
}

impl AgentState {
    pub fn spawn(app: &AppHandle) -> Self {
        match AgentSidecar::launch(app) {
            Ok((sidecar, connection)) => Self {
                connection: Some(connection),
                sidecar: Mutex::new(Some(sidecar)),
            },
            Err(error) => {
                eprintln!("agent sidecar failed to start: {error}");
                Self {
                    connection: None,
                    sidecar: Mutex::new(None),
                }
            }
        }
    }

    pub fn connection(&self) -> Result<AgentConnection, String> {
        let mut sidecar = self
            .sidecar
            .lock()
            .map_err(|_| "agent unavailable".to_string())?;
        let child = sidecar
            .as_mut()
            .ok_or_else(|| "agent unavailable".to_string())?;
        match child.child.try_wait() {
            Ok(None) => self
                .connection
                .clone()
                .ok_or_else(|| "agent unavailable".to_string()),
            Ok(Some(_)) => {
                sidecar.take();
                Err("agent exited".to_string())
            }
            Err(_) => Err("unable to check agent process".to_string()),
        }
    }

    pub fn shutdown(&self) {
        if let Some(sidecar) = self.sidecar.lock().unwrap().take() {
            sidecar.shutdown();
        }
    }
}

impl Drop for AgentState {
    fn drop(&mut self) {
        self.shutdown();
    }
}

impl AgentSidecar {
    fn launch(app: &AppHandle) -> Result<(Self, AgentConnection), String> {
        let (program, script) = agent_paths(app)?;
        let mut child = Command::new(program)
            .arg(script)
            .arg("--managed")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|error| format!("failed to spawn agent: {error}"))?;

        match read_handshake(&mut child) {
            Ok((port, token)) => {
                let connection = AgentConnection {
                    url: format!("http://127.0.0.1:{port}"),
                    token,
                };
                let stdin = child.stdin.take().expect("stdin was piped");
                Ok((Self { child, stdin }, connection))
            }
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                Err(error)
            }
        }
    }

    fn shutdown(mut self) {
        drop(self.stdin);
        let deadline = Instant::now() + SHUTDOWN_GRACE;
        loop {
            match self.child.try_wait() {
                Ok(Some(_)) => return,
                Ok(None) if Instant::now() < deadline => {
                    std::thread::sleep(Duration::from_millis(20));
                }
                _ => {
                    let _ = self.child.kill();
                    let _ = self.child.wait();
                    return;
                }
            }
        }
    }
}

fn agent_paths(app: &AppHandle) -> Result<(PathBuf, PathBuf), String> {
    if tauri::is_dev() {
        let script =
            PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../packages/agent/dist/local.js");
        Ok((PathBuf::from("node"), script))
    } else {
        let dir = app
            .path()
            .resource_dir()
            .map_err(|error| format!("failed to resolve resource dir: {error}"))?
            .join("agent");
        let program = dir.join(if cfg!(windows) { "node.exe" } else { "node" });
        Ok((program, dir.join("dist/local.js")))
    }
}

fn read_handshake(child: &mut Child) -> Result<(u16, String), String> {
    let stdout = child.stdout.take().expect("stdout was piped");
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let mut reader = BufReader::new(stdout);
        let mut line = String::new();
        let sent = match (&mut reader).take(64).read_line(&mut line) {
            Ok(0) => tx.send(Err("agent closed stdout before handshake".to_string())),
            Ok(_) => tx.send(parse_handshake(&line)),
            Err(error) => tx.send(Err(format!("failed to read handshake: {error}"))),
        };
        if sent.is_ok() {
            let _ = io::copy(&mut reader, &mut io::sink());
        }
    });
    rx.recv_timeout(HANDSHAKE_TIMEOUT)
        .map_err(|_| "timed out waiting for agent handshake".to_string())?
}

fn parse_handshake(line: &str) -> Result<(u16, String), String> {
    let invalid = || "invalid agent handshake line".to_string();
    let line = line.strip_suffix('\n').ok_or_else(invalid)?;
    let (port, token) = line.split_once(' ').ok_or_else(invalid)?;
    let port: u16 = port
        .parse()
        .ok()
        .filter(|port: &u16| *port != 0)
        .ok_or_else(invalid)?;
    if token.len() != 43
        || !token
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
    {
        return Err(invalid());
    }
    Ok((port, token.to_string()))
}

#[cfg(test)]
mod tests {
    use super::parse_handshake;

    #[test]
    fn accepts_port_and_token() {
        assert_eq!(
            parse_handshake("41234 abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMN-_1\n"),
            Ok((
                41234,
                "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMN-_1".to_string()
            ))
        );
    }

    #[test]
    fn rejects_malformed_lines() {
        for line in [
            "",
            "\n",
            "41234 token",
            "41234 token \n",
            "41234\n",
            "41234 \n",
            " 41234 token\n",
            "41234  token\n",
            "41234 two tokens\n",
            "0 token\n",
            "notaport token\n",
            "70000 token\n",
            "-1 token\n",
            "41234 abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMN-_!\n",
            "41234 abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMN-_12\n",
        ] {
            assert!(
                parse_handshake(line).is_err(),
                "expected rejection: {line:?}"
            );
        }
    }
}
