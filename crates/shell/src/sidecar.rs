use std::io::{self, BufRead, BufReader, Read};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::mpsc;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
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
    connection: AgentConnection,
}

enum Slot {
    Starting(Child),
    Running(AgentSidecar),
    Stopped(String),
    Closed,
}

struct Shared {
    slot: Mutex<Slot>,
    changed: Condvar,
}

pub struct AgentState {
    app: AppHandle,
    shared: Arc<Shared>,
}

impl AgentState {
    pub fn spawn(app: &AppHandle) -> Self {
        let shared = Arc::new(Shared {
            slot: Mutex::new(Slot::Closed),
            changed: Condvar::new(),
        });
        shared.start(app, &mut shared.lock());
        Self {
            app: app.clone(),
            shared,
        }
    }

    pub async fn connection(&self) -> Result<AgentConnection, String> {
        let shared = Arc::clone(&self.shared);
        let app = self.app.clone();
        tauri::async_runtime::spawn_blocking(move || shared.connection(&app))
            .await
            .map_err(|_| "agent unavailable".to_string())?
    }

    pub fn shutdown(&self) {
        let previous = std::mem::replace(&mut *self.shared.lock(), Slot::Closed);
        self.shared.changed.notify_all();
        match previous {
            Slot::Running(sidecar) => sidecar.shutdown(),
            Slot::Starting(child) => stop(child),
            Slot::Stopped(_) | Slot::Closed => {}
        }
    }
}

impl Drop for AgentState {
    fn drop(&mut self) {
        self.shutdown();
    }
}

impl Shared {
    fn lock(&self) -> MutexGuard<'_, Slot> {
        self.slot.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn connection(self: &Arc<Self>, app: &AppHandle) -> Result<AgentConnection, String> {
        let mut slot = self.lock();
        let mut relaunched = false;
        loop {
            match &mut *slot {
                Slot::Running(running) => match running.child.try_wait() {
                    Ok(None) => return Ok(running.connection.clone()),
                    Ok(Some(_)) => *slot = Slot::Stopped("agent exited".to_string()),
                    Err(_) => return Err("unable to check agent process".to_string()),
                },
                Slot::Starting(_) => {
                    slot = self
                        .changed
                        .wait(slot)
                        .unwrap_or_else(PoisonError::into_inner);
                }
                Slot::Stopped(error) if relaunched => return Err(error.clone()),
                Slot::Stopped(_) => {
                    relaunched = true;
                    self.start(app, &mut slot);
                }
                Slot::Closed => return Err("agent stopped".to_string()),
            }
        }
    }

    fn start(self: &Arc<Self>, app: &AppHandle, slot: &mut Slot) {
        let (child, stdout) = match spawn_agent(app) {
            Ok(spawned) => spawned,
            Err(error) => {
                eprintln!("agent sidecar failed to start: {error}");
                *slot = Slot::Stopped(error);
                return;
            }
        };
        let id = child.id();
        *slot = Slot::Starting(child);
        let shared = Arc::clone(self);
        std::thread::spawn(move || {
            let handshake = read_handshake(stdout);
            shared.finish(id, handshake);
        });
    }

    fn finish(&self, id: u32, handshake: Result<(u16, String), String>) {
        let mut slot = self.lock();
        if !matches!(&*slot, Slot::Starting(child) if child.id() == id) {
            return;
        }
        let Slot::Starting(mut child) = std::mem::replace(&mut *slot, Slot::Closed) else {
            return;
        };
        *slot = match (handshake, child.stdin.take()) {
            (Ok((port, token)), Some(stdin)) => Slot::Running(AgentSidecar {
                child,
                stdin,
                connection: AgentConnection {
                    url: format!("http://127.0.0.1:{port}"),
                    token,
                },
            }),
            (handshake, _) => {
                let error = handshake
                    .err()
                    .unwrap_or_else(|| "agent stdin unavailable".to_string());
                eprintln!("agent sidecar failed to start: {error}");
                let _ = child.kill();
                let _ = child.wait();
                Slot::Stopped(error)
            }
        };
        drop(slot);
        self.changed.notify_all();
    }
}

impl AgentSidecar {
    fn shutdown(self) {
        drop(self.stdin);
        stop(self.child);
    }
}

fn spawn_agent(app: &AppHandle) -> Result<(Child, ChildStdout), String> {
    let (program, script) = agent_paths(app)?;
    let mut child = Command::new(program)
        .arg(script)
        .arg("--managed")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|error| format!("failed to spawn agent: {error}"))?;
    let stdout = child.stdout.take().expect("stdout was piped");
    Ok((child, stdout))
}

fn stop(mut child: Child) {
    drop(child.stdin.take());
    let deadline = Instant::now() + SHUTDOWN_GRACE;
    loop {
        match child.try_wait() {
            Ok(Some(_)) => return,
            Ok(None) if Instant::now() < deadline => {
                std::thread::sleep(Duration::from_millis(20));
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return;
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

fn read_handshake(stdout: ChildStdout) -> Result<(u16, String), String> {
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
