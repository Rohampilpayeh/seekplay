# Contributing to SeekPlay

Thanks for helping improve SeekPlay. This document explains the local workflow and the checks a
change must pass before it is merged.

## Getting started

Requirements:

- Windows 10/11 (x64), Node.js 20+, npm 10+
- Rust stable with the MSVC toolchain
- Visual Studio Build Tools with **Desktop development with C++** and the Windows SDK
- WebView2 Runtime

```powershell
git clone https://github.com/Rohampilpayeh/seekplay.git
cd seekplay
npm install
npm run tauri dev
```

`npm run prepare:media-tools` runs automatically before `tauri dev` and `tauri build`. It prepares
FFmpeg and FFprobe in `src-tauri/binaries/`; those binaries are intentionally not committed.

## Making a change

1. Create a branch from `main` (`git switch -c feat/short-description`).
2. Keep the change focused. Large features are easier to review as a sequence of small pull requests.
3. Follow the existing code style: Prettier + ESLint for TypeScript, `cargo fmt` + Clippy for Rust.
4. Add or update tests when behaviour changes, and update the relevant documentation.
5. Open a pull request against `main` and fill in the template, including how you tested the change.

Do not commit real user data, signing keys, API keys, `identity.json`, or local settings. Do not add
telemetry, remote logging, or a required cloud account: SeekPlay is intentionally local-first.

## Required checks

Run these before opening a pull request:

```powershell
npm run lint
npx tsc -b
npm run build
cd src-tauri
cargo fmt --all -- --check
cargo clippy --all-targets -- -D warnings
cargo test
```

CI runs the same checks on Windows for every pull request.

## Commit messages

Use concise, imperative messages that describe the change, for example:

- `Fix subtitle extraction for extensions with uppercase letters`
- `Add Top/Bottom subtitle placement setting`
- `Hide console windows during VLC detection`

## Releases

Releases are tagged `vX.Y.Z`. The release workflow builds the Windows installer and publishes a
GitHub release with signed updater artifacts (`latest.json` and its signature). Normal local builds
do not create updater artifacts, so contributors do not need the signing key. Release signing uses
the `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` repository secrets; never
commit the private key. Users can also point Settings → Updates at a custom update site hosting the
same manifest format.

## Reporting security issues

Please do not open a public issue for a vulnerability. Use the process in [SECURITY.md](SECURITY.md).
