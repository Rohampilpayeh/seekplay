<div align="center">
  <img src="public/app-icon.png" alt="SeekPlay logo" width="104" height="104">

  # SeekPlay

  **Watch together. Stay connected.**

  Local-first, peer-to-peer watch-together for Windows, Linux, macOS, and Android. Add friends on your network or across the
  internet by ID, create private rooms, and keep playback of files you already own in sync — no
  cloud account, central video server, or cloud storage.

  [![CI](https://img.shields.io/github/actions/workflow/status/Rohampilpayeh/seekplay/ci.yml?branch=main&label=CI)](https://github.com/Rohampilpayeh/seekplay/actions/workflows/ci.yml)
  [![Release](https://img.shields.io/github/v/release/Rohampilpayeh/seekplay?label=release)](https://github.com/Rohampilpayeh/seekplay/releases/latest)
  [![Downloads](https://img.shields.io/github/downloads/Rohampilpayeh/seekplay/total?label=downloads)](https://github.com/Rohampilpayeh/seekplay/releases)
  [![License: MIT](https://img.shields.io/badge/license-MIT-5B91A3)](LICENSE)
  [![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20Linux%20%7C%20macOS%20%7C%20Android-5B91A3)](#requirements)
</div>

![SeekPlay home screen](docs/screenshots/home.png)

## Contents

- [Download](#download)
- [Features](#what-works)
- [Current limitations](#what-is-not-implemented-or-not-verified)
- [Requirements](#requirements)
- [Development](#development)
- [Checks](#checks)
- [Building the installer](#building-the-installer)
- [Project layout](#project-layout)
- [Security model](#security-model)
- [Data locations](#data-locations)
- [Community](#community)
- [License](#license)

## Download

Project website: [**seekplay.nxxgfwcycvvioyn07.workers.dev**](https://seekplay.nxxgfwcycvvioyn07.workers.dev/) ·
[Watch-together guide](https://seekplay.nxxgfwcycvvioyn07.workers.dev/watch-together).

Download the latest release for your platform from
[**GitHub Releases**](https://github.com/Rohampilpayeh/seekplay/releases/latest):

- **Windows**: Download the `.exe` installer and run it. The installer is not Authenticode-signed yet, so Windows SmartScreen may show an unknown-publisher warning.
- **Linux**: Download the `.AppImage` (portable, no installation needed) or `.deb` package (for Debian/Ubuntu). Make the AppImage executable with `chmod +x` before running.
- **macOS**: Build from source using the instructions below.
- **Android (beta)**: Download `SeekPlay_1.3.0_arm64.apk` for Android 7.0+ phones and tablets, open it on the device, and allow installing unknown apps when prompted. Imported videos are copied into SeekPlay's private app storage; external players and in-app updates are desktop-only.

Each release also publishes SHA-256 checksums. To verify a download:

**Windows (PowerShell):**
```powershell
Get-FileHash .\SeekPlay_1.3.0_x64-setup.exe -Algorithm SHA256
```

**Linux / Android:**
```bash
sha256sum SeekPlay_1.3.0_amd64.AppImage
# or
sha256sum SeekPlay_1.3.0_amd64.deb
# or
sha256sum SeekPlay_1.3.0_arm64.apk
```

Compare the result with the matching line in the release's `SHA256SUMS.txt` before running the
installer (Linux AppImage: `SHA256SUMS-AppImage.txt`; Linux `.deb`: `SHA256SUMS-Deb.txt`; Android:
`SHA256SUMS-Android.txt`).

## What works

- **Local discovery and direct connections.** mDNS advertisement/browsing plus manual
  `host:port` connections. Connections use a custom authenticated, encrypted TCP transport
  (Ed25519 identity, X25519 ECDH, HKDF-SHA256, ChaCha20-Poly1305).
- **Internet rooms through a relay.** When a room code is not found on the local network,
  SeekPlay connects through a Cloudflare relay (configured in Settings → Network). The relay pairs
  peers and forwards the same encrypted frames used on the LAN, so it cannot read chats, files,
  room state or media. A self-hosted relay is supported, and invite links carry the host's relay
  URL.
- **Friends across the internet by ID or link.** Every install keeps a presence entry on the relay, so
  a friend ID (`peer_…`) or a shareable friend link works from any network with no room code, port
  forwarding or VPN. A link opens a small page with the ID and copy buttons, and the same link can be
  pasted straight into SeekPlay. Requests are queued and retried until the other device answers, so
  adding someone who is offline still works, and two people who add each other become friends
  immediately. Accepted friends reconnect through the relay automatically and show as online for
  invitations. A direct address that stops answering also falls back to the relay.
- **Rooms.** Multi-step room creation (name, description, capacity, password, visibility,
  playback mode, permissions), unique room IDs, human room codes, invite tokens, invite links and
  QR codes. A room code alone never authenticates; private rooms require the invite token and
  public rooms require host approval and/or the password.
- **Synchronised local playback.** The host is authoritative. Guests send playback intents to the
  host, the host applies and broadcasts them with a monotonic sequence number, and guests detect
  drift and gently correct it. New participants receive the current playback state.
- **Player.** HTML5 playback from a loopback-only HTTP media server with Range support. Custom
  controls, timeline, volume, speed, fullscreen, picture-in-picture, sidecar subtitles
  (`.srt`/`.vtt`/`.ass`/`.ssa` parsed in the app, with delay, styling and **Bottom/Top** placement),
  keyboard shortcuts, screenshots, resume and persistent preferences. Embedded audio-track switching
  and audio delay are only offered through the optional mpv adapter.
- **Optional external players.** SeekPlay can drive mpv through its JSON IPC socket or VLC through
  its local HTTP interface. Detection and version checks run without flashing console windows. These
  adapters are best-effort and have not been validated on physical Windows machines in this build.
- **Chat.** Host-authoritative messages with sequence numbers, acknowledgements, de-duplication,
  edits, deletes, replies, reactions, unicode emoji picker, image previews and file attachments.
  GIPHY trending/search is available with your own API key; selected GIFs are downloaded and sent
  directly to peers, so recipients need no key.
- **Profiles and avatars.** Names, colors and compact profile pictures are shared over the
  encrypted peer connection and appear in discovery, friends, rooms and chat. No image is uploaded
  to a cloud profile service.
- **Transfers.** Chunked file transfer over the same encrypted connection, with pause/resume,
  cancel, retry, SHA-256 verification, duplicate detection, destination selection and progress.
- **Media library.** Folder import, recursive scan, metadata via `ffprobe` when available, sidecar
  subtitle discovery, favourites, artwork, search, sort, filters and watch progress.
- **Diagnostics.** Live RTT/jitter/loss samples, peer table, logs, and a copyable text report.
  Values that cannot be measured are labelled as unavailable instead of invented.
- **Settings and onboarding.** A five-step local signup (name, avatar, optional PIN, media folders,
  playback, network), then General, Appearance, Player, Chat, Network, Privacy and Updates sections,
  including stable/beta update channels.
- **System tray.** A tray icon offers Open SeekPlay and Quit; "Start minimized" launches straight to
  the tray, and "Launch at startup" registers the app with Windows.
- **Packaging and updates.** Branded NSIS installer and a GitHub Actions release workflow that
  publishes signed updater artifacts. Updates can come from GitHub Releases or a custom update site
  configured in Settings → Updates.

## What is not implemented or not verified

This section is deliberately explicit so the project is not mistaken for something it is not.

| Area | Status |
| --- | --- |
| 21st.dev Magic MCP components | **Not used.** The configured MCP server named `21st` was not available in this environment. All UI was built by hand with Radix primitives and the project design system. |
| libp2p / QUIC / Noise / DCUtR | **Not used.** A custom encrypted TCP transport is implemented instead. A small optional WebSocket relay (Cloudflare Worker) handles internet rooms; there is no QUIC fallback, hole punching or DCUtR. |
| Physical two-PC LAN testing | **Not performed here.** The automated checks and local build pass, but the 20 physical scenarios in `docs/TESTING.md` still need to be run on real Windows and Linux machines. |
| mpv and VLC playback | **Optional and untested.** The HTML5 player is the default. The adapters require a local mpv/VLC installation and a working IPC pipe or HTTP interface. |
| Tauri runtime on this machine | **Verified.** `cargo build`, `cargo clippy`, the frontend production build, the NSIS bundle and a per-user install complete on Windows 11 with WebView2 installed. Linux AppImage and .deb packages build successfully on Ubuntu 24.04 with GTK3 and WebKit2GTK. A clean-machine install still needs to be tried. |
| Updater endpoint | **Configured.** Stable updates read this repository's latest release and beta updates read the `beta` tag. Signed updater artifacts are enabled in the release workflow; a custom update site can be set in Settings → Updates. |
| Code signing certificate | **Not included.** The NSIS installer is not Authenticode-signed. Windows SmartScreen may warn about an unknown publisher. |
| Streaming and downloads | **Implemented; two-PC verification still needed.** Guests can watch the host's token-protected live stream or download it inside the room. A completed download is size-checked, indexed and selected for synchronized local playback automatically. |
| Android app | **Beta.** The arm64 APK for Android 7.0+ runs onboarding, video import from the system picker, the built-in player, rooms and chat. External players, tray, launch at startup, folder watching, film downloads and in-app updates are desktop-only. |

## Requirements

**For users:**
- **Windows**: Windows 10/11 (x64)
- **Linux**: Any modern distribution with GTK3 and WebKit2GTK (AppImage includes dependencies, .deb package requires system libraries). For built-in video playback install the GStreamer plugins for your distro (Arch: `gst-plugins-good`, `gst-libav`, `gst-plugins-ugly`; Debian/Ubuntu: `gstreamer1.0-plugins-good`, `gstreamer1.0-libav`, `gstreamer1.0-plugins-ugly`).
- **macOS**: Build from source
- **Android (beta)**: Android 7.0 or newer on an arm64 device

**For developers:**
- Node.js 20+ and npm 10+
- Rust stable toolchain
- **Windows**: MSVC toolchain, Visual Studio Build Tools with the **Desktop development with C++** workload, and the Windows SDK
- **Linux**: System packages: `libwebkit2gtk-4.1-dev`, `libgtk-3-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `libssl-dev`
- **macOS**: Xcode Command Line Tools
- **Android**: Android SDK (platform 36), NDK 27, JDK 21, and the Rust `aarch64-linux-android` target
- WebView2 Runtime on Windows (the installer can download the bootstrapper)
- Optional: mpv or VLC for the external-player adapters. FFmpeg and FFprobe are prepared locally by
  `npm run prepare:media-tools` and bundled with the installer; they are not committed to git.

## Development

```bash
npm install
npm run tauri dev
```

Frontend-only preview (no native services, clearly labelled in the UI):

```bash
npm run dev
```

The browser preview seeds demo data **only** in development when Tauri is not present. Production
builds never invent rooms, peers, transfers or statistics.

## Checks

```bash
npm run lint
npx tsc -b
npm run build
cd src-tauri
cargo fmt --all -- --check
cargo clippy --all-targets -- -D warnings
cargo test
```

## Building the installer

```bash
npm run tauri build
```

Artifacts are written under `src-tauri/target/release/bundle/`:
- **Windows**: `.exe` installer in `nsis/`
- **Linux**: `.AppImage` in `appimage/` and `.deb` package in `deb/`
- **macOS**: `.app` bundle and `.dmg` in `macos/` and `dmg/`

Updater artifact generation is disabled for normal local builds, so contributors do not need the
release private key. The release workflow enables it with `--config '{"bundle":{"createUpdaterArtifacts":true}}'`
and signs the resulting packages.

### Android

The Android project is generated under `src-tauri/gen/android` (git-ignored) by
`node_modules/.bin/tauri android init`. It uses the separate `src-tauri/tauri.android.conf.json`
config and the `mobile` capability. After generating it, run `scripts/setup-android.sh` to
re-apply the SeekPlay patches: adaptive launcher icons, manifest permissions, cleartext LAN
access, edge-to-edge inset padding, mirrors and release signing. The generated Gradle project
already has the native changes if it was created with the script.

```bash
# Debug APK (arm64)
node_modules/.bin/tauri android build --debug --target aarch64 --apk
# Signed release APK (arm64); reads src-tauri/gen/android/keystore.properties
node_modules/.bin/tauri android build --target aarch64 --apk
```

The APK is written under `src-tauri/gen/android/app/build/outputs/apk/universal/`. Native code is
linked for 16 KB memory pages (`src-tauri/.cargo/config.toml`) so Android 15 and 16 devices install
it without a compatibility warning. `keystore.properties` and the keystore itself are never
committed.

### Updater signing

A release keypair is configured for this repository. The **public** key is embedded in
`src-tauri/tauri.conf.json` under `plugins.updater.pubkey`; the **private** key and its password are
stored only as GitHub Actions secrets:

- `TAURI_SIGNING_PRIVATE_KEY`
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`

Never commit the private key. The repository `.gitignore` excludes `*.key` and `*.pem`. To rotate the
keypair, run `npx tauri signer generate --ci`, replace the public key and both secrets, and publish a
new release. Clients running a build with the old public key must install the first release signed
with the new key manually.

CI at `.github/workflows/ci.yml` runs lint, type-checking, the production frontend build, Rust
formatting, Clippy and tests on every pull request. The release workflow at
`.github/workflows/release.yml` builds on `windows-latest` and publishes a release for tags matching
`v*`, including the signed installer, `latest.json` and signature required by the in-app updater.
`STABLE_ENDPOINT` and `BETA_ENDPOINT` in `src-tauri/src/updater.rs` already target this repository,
and can be overridden with environment variables for a fork. The beta channel expects a release
tagged `beta` with its own `latest.json`.

### Hosting updates on your own site

Updates normally come from this repository's GitHub Releases. To use a future project website
instead, open **Settings → Updates → Custom update server** and enter either:

- a base URL such as `https://updates.example.com/seekplay` — SeekPlay requests
  `.../latest.json` for stable and `.../beta/latest.json` for beta; or
- a complete manifest URL such as `https://updates.example.com/seekplay/latest.json`.

Host the Tauri-generated `latest.json`, installer and `.sig` files at the URLs referenced by that
manifest. The signature and package format are identical to GitHub-hosted updates, so no code change
is required. Environment variables (`SEEKPLAY_UPDATE_ENDPOINT`, `SEEKPLAY_UPDATE_ENDPOINT_BETA` or
`SEEKPLAY_UPDATE_BASE`) remain available for development and forks.

### Internet rooms and the relay

SeekPlay still prefers a direct LAN connection. If a room code is not advertised on the local
network, the app connects through the relay configured in **Settings → Network → Internet relay**.
The relay is a Cloudflare Worker that pairs one host with one guest and forwards the encrypted byte
stream unchanged. Room approval, passwords and invite tokens are still enforced by the app.

The same pairing path gives each install a stable peer entry, so **Add by ID** can reach a friend on
another network without a room code. The ID is the local peer identity shown in Settings; it is
shareable but not secret, so treat it like a username. Friend requests still require approval.

To deploy your own relay, see [`relay/README.md`](relay/README.md). The free Cloudflare Workers
plan is sufficient for personal use.

## Project layout

```
relay/                   Cloudflare Worker that pairs internet peers
src/                     React + TypeScript frontend
  components/            Design-system primitives and shell
  features/              Dashboard, discovery, rooms, player, chat, library, transfers, settings…
  services/              Tauri bridge, preview fallback, defaults
  store/                 Zustand application store
  styles/                Design tokens and global CSS
  types/                 Shared frontend types
src-tauri/               Rust backend
  src/crypto.rs          Identity, signatures, ECDH, AEAD framing
  src/protocol.rs        Wire messages and framed IO
  src/net.rs             Listener, mDNS, connections, heartbeat, dispatch
  src/room.rs            Rooms, invites, chat authority, playback authority
  src/transfer.rs        Chunked transfers and verification
  src/media.rs           Loopback media server, library scan, helpers
  src/subtitles.rs       Subtitle discovery and FFmpeg extraction
  src/players.rs         External-player discovery and dispatch
  src/mpv.rs             Optional mpv IPC adapter
  src/vlc.rs             Optional VLC HTTP adapter
  src/gifs.rs            Optional GIPHY search and peer GIF download
  src/state.rs           Shared state, persistence, snapshot emission
  src/commands.rs        Tauri command surface
  src/diagnostics.rs     Text report
  src/updater.rs         Update check/download/install
docs/                    Testing, architecture notes and screenshots
```

## Security model

- Every peer has an Ed25519 identity. The peer ID is derived from the public key.
- The handshake signs a transcript containing both peers' ephemeral X25519 keys and nonces.
- Session keys are derived with HKDF-SHA256 and frames are sealed with ChaCha20-Poly1305 using a
  monotonically increasing nonce counter.
- Invite tokens grant admission to private rooms. Room codes alone do not authenticate.
- Incoming file transfers require explicit approval and are verified with SHA-256.
- The local media server binds to `127.0.0.1` and requires a per-run token in the URL.
- There is no central server, telemetry, analytics or AI processing.

This is a local-network social app, not an anonymity tool. Do not expose the listener port directly
to the public internet.

## Data locations

Application data is stored in the Tauri app-data directory:

- **Windows**: `%APPDATA%\app.seekplay.desktop`
- **Linux**: `~/.local/share/app.seekplay.desktop`
- **macOS**: `~/Library/Application Support/app.seekplay.desktop`
- **Android**: the app's private data directory (for example `/data/user/0/app.seekplay.desktop`)

Contents:

- `identity.json` — private identity material. Protect this file.
- `settings.json`, `library.json`, `friends.json`, `activity.json`,
  `pending_friend_requests.json`
- `profile/` — imported profile avatar
- `chat/<room>.json` — room chat history
- `chat/attachments/` — pasted images and cached files
- `artwork/` — custom library artwork

Clearing history in Settings removes watch progress, activity and finished transfers. "Delete local
data" also removes the local profile, PIN, library index, friends, rooms, chat and imported avatars,
then returns to signup. Neither action deletes your video files.

## Community

- [Contributing guide](CONTRIBUTING.md) — setup, checks, pull requests and releases.
- [Changelog](CHANGELOG.md) — notable changes by release.
- [Security policy](SECURITY.md) — supported versions and private vulnerability reporting.
- [Code of conduct](CODE_OF_CONDUCT.md).

## License

SeekPlay is open source under the [MIT License](LICENSE). Third-party dependencies retain their own
licenses; the bundled FFmpeg/FFprobe notices are included with the media tools.
