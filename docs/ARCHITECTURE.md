# Architecture

## Overview

SeekPlay is a Tauri 2 application. The React frontend renders the UI and talks to a Rust backend
through typed Tauri commands and events. The backend owns identity, networking, rooms, playback
authority, transfers, the media library, persistence and diagnostics.

```
React UI
  │  invoke(command) / listen(seekplay://state | seekplay://messages | seekplay://toast)
  ▼
Tauri command layer (src-tauri/src/commands.rs)
  │
  ├── state.rs        shared Inner state, snapshots, persistence, emitters
  ├── net.rs          listener, mDNS, manual peers, heartbeat, dispatch
  ├── room.rs         rooms, invites, chat authority, playback authority
  ├── transfer.rs     chunked transfers, hashing, pause/resume
  ├── media.rs        loopback media server, scanning, ffprobe, helpers
  ├── crypto.rs       identity, Ed25519, X25519, HKDF, ChaCha20-Poly1305
  ├── protocol.rs     wire messages and framed encrypted IO
  ├── updater.rs      update check/download/install
  ├── players.rs      mpv/VLC discovery and engine dispatch
  ├── mpv.rs          mpv JSON IPC adapter
  ├── vlc.rs          VLC HTTP interface adapter
  ├── library_server.rs  local library API and room streaming
  └── diagnostics.rs  copyable text report
```

## State model

`Inner` is shared behind an `Arc`. Collections use `parking_lot::RwLock` or `Mutex`. Every mutation
that affects the UI ends with `emit_state()`, which builds a complete `AppSnapshot` and emits
`seekplay://state`. Chat mutations additionally emit `seekplay://messages` with the room ID and the
current message list.

The frontend store (`src/store/app.ts`) replaces its snapshot on each event. This keeps the UI
simple and avoids a second source of truth. Chat history is fetched with `get_room_messages` and
kept per room.

## Identity and transport

Each installation stores an Ed25519 key pair in `identity.json`. The peer ID is derived from the
public key (`peer_<hex>`). During the handshake each side generates an ephemeral X25519 key pair,
signs a transcript containing both peer IDs, ephemeral public keys and nonces, and exchanges the
signed `Hello`. Both sides derive the same 64-byte key material with HKDF-SHA256 using the ordered
nonces as salt. The first 32 bytes are the client-to-server key and the last 32 bytes are the
server-to-client key.

Frames are length-prefixed JSON sealed with ChaCha20-Poly1305. The nonce is a 96-bit counter with
the counter in the low 8 bytes. A frame that fails authentication closes the connection.

This is **not** libp2p, QUIC, Noise, DCUtR or a relay. It is a purpose-built transport for direct
LAN connections with a clear, small surface area.

## Discovery and connection lifecycle

- `mdns-sd` advertises `_seekplay._tcp.local.` with the peer ID, name, device name, avatar colour,
  port and room code.
- Browsing resolves peers and merges them into the peer table with `PeerSource::Mdns`.
- Manual peers are stored in settings and retried on refresh.
- A heartbeat sends `Ping` and measures `Pong` RTT, jitter and loss.
- A dropped connection marks the peer offline, updates `last_seen`, and schedules a reconnect with
  backoff. The reconnect is cancelled if the app is shutting down or the peer is blocked.

## Rooms and authorisation

A room has:

- a unique `room_<uuid>` ID,
- a human code such as `P7QX-42`,
- an invite token and invite link,
- optional password (kept in memory for the room lifetime),
- visibility (`public` / `private`),
- capacity, playback mode and permissions.

Joining with an invite link supplies the token, which admits the peer directly. Joining with a room
code alone goes through host approval; password-protected rooms also require the password. The host
can accept or decline pending requests. Passwords are stored in memory for the room lifetime.

The host is authoritative for chat and playback. Guests send intents to the host, the host applies
them and broadcasts the result with an increasing sequence number. Chat messages carry IDs and
sequence numbers so duplicates can be dropped and edits/deletes can be applied idempotently.

## Playback

Each participant plays a local file. `local_url` returns a `127.0.0.1` URL with a per-run token; the
media server supports HTTP Range requests, which is required for seeking. The host's playback state
contains `playing`, `positionMs`, `rate`, `seq` and `updatedAt`. Guests compute the expected position
from `updatedAt` plus elapsed time and correct only when drift exceeds a threshold. Small drift is
left alone to avoid audible jumps.

`PlayerCommand` drives mpv through a named pipe (Windows) or Unix socket, or VLC through its HTTP
interface. `players.rs` looks in common install locations and on `PATH`, and the Settings → Player
screen exposes the detected executable. Both engines run in their own window; SeekPlay keeps the
room session for sync, chat and progress.

## Local library server

The local library server starts two listeners at launch:

- A loopback API on `127.0.0.1` serving `/v1/health`, `/v1/catalog`, `/v1/movies/:id` and ranged
  `stream`/`download` endpoints. Catalog, movie, stream and download requests require the per-run
  token through bearer authentication or the `token` query parameter.
- A LAN listener on `0.0.0.0` serving `/live/:token/:file` for guests in an open room. The token is
  the room invitation token, so a stream stops working when the room closes.

When the host selects a film, `RoomMedia.streamUrl` is filled for guests while `localPath` is removed
from the guest view. Guests with a local copy still play that copy; otherwise the video element reads
the host stream, and the room offers a download link for the host's file.

## Transfers

A transfer is offered with a transfer ID, file name, size and kind. The receiver approves, chooses a
destination and sends `TransferAccept`. The sender reads 64 KiB chunks, base64-encodes them and sends
`TransferChunk` messages with an offset. The receiver writes at the offset, updates progress and
hashes the completed file with SHA-256. Pause and resume are cooperative; resume starts from the
last confirmed byte offset. The receiver can reject, cancel or retry.

Attachments in chat reference a transfer ID and a local path. The chat UI uses the local path for
previews after the transfer completes.

## Desktop shell

The main window is created hidden. Setup shows it unless `startMinimized` is on, in which case the
app stays in the system tray. The tray menu offers Open SeekPlay and Quit; left-clicking the tray
icon shows the window. `launchOnStartup` is applied through `tauri-plugin-autostart` when settings are
saved.

## Updates

`updater.rs` builds an updater with the endpoint for the selected channel: stable reads
`releases/latest/download/latest.json`; beta reads the `beta` release tag. Packages are verified with
the configured public key before installation. The release host can be replaced without rebuilding
through `SEEKPLAY_UPDATE_ENDPOINT`, `SEEKPLAY_UPDATE_ENDPOINT_BETA`, or a shared
`SEEKPLAY_UPDATE_BASE` URL. Until a signed manifest exists, the settings screen reports that no
published update is available instead of showing a hard failure.

## Persistence

JSON files in the app-data directory:

- `identity.json`
- `settings.json`
- `library.json`
- `friends.json`
- `activity.json`
- `chat/<roomId>.json`

Writes go through a temporary file and rename to avoid partial files. Chat history is capped when
loaded and on write.

## Frontend preview mode

`src/services/bridge.ts` exposes a typed API. In a normal browser during development, when Tauri is
not present, it returns a clearly labelled preview backend with demo data. Production builds and
Tauri builds always use the native commands. There are no fake peers or statistics in production.

## Known limitations

- No QUIC, NAT traversal, hole punching or relay.
- No central signalling or account system.
- No streaming server for video; participants need the file locally or via transfer.
- mpv and VLC support require the corresponding executable; detection covers common install paths
  and `PATH`, and both adapters are unverified on physical hardware in this build.
- The local library API is loopback-only and has no authentication beyond the per-run token. It is
  not a public media server.
- The default updater repository is a placeholder; set the endpoint variables above when a release
  host exists.
- Physical LAN behaviour still needs the test plan in `docs/TESTING.md`.
