# Keep platform runtime discovery in the development shell

Tauri on Linux links WebKitGTK and GTK through `pkg-config`, but GLib finds TLS modules and GTK finds settings schemas through environment data paths, not the linker's runtime paths. The Nix shell sets `GIO_EXTRA_MODULES` and `XDG_DATA_DIRS` so the app can load HTTPS content and GTK can find its schemas. It selects software WebKit rendering to avoid blank windows on affected NVIDIA/Wayland setups; dropping the override without platform coverage would reintroduce a launch failure for those setups.

Corepack's shims and cache are project-local because the shell's Node installation lives in a read-only Nix store. The developer shell can install and select pnpm without modifying that store or relying on the user's global Node setup. Vitest excludes the Nix input tree and local tool caches so checkout-local tooling is not included in test discovery.

The GUI development server uses strict port 1420 because Tauri loads a configured URL rather than discovering a replacement Vite port. Vite leaves the terminal intact so the combined `tauri dev` output keeps Rust diagnostics visible. [#109](https://github.com/usemoko/moko/issues/109) tracks narrowing the Linux renderer fallback.
