# Changelog

All notable changes to SeekPlay are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses semantic versioning.

## [1.3.0] - 2026-12-19

### Added

- **Android app (beta).** SeekPlay now builds for Android 7.0 and newer on arm64 phones and
  tablets as a sideloadable APK. You can finish onboarding, import videos from the system picker,
  browse the library, watch with the built-in player, and use rooms, chat and settings on the
  phone. Imported videos are copied into SeekPlay's private app storage and are never uploaded.
  Desktop-only features (mpv/VLC engines, launch at startup, tray, folder watching, film downloads
  and in-app updates) are hidden on Android, and new versions are installed from the release page.
- **Adaptive launcher icon.** The Android icon uses the SeekPlay mark on the dark brand backdrop
  in every launcher mask shape.

### Changed

- **Mobile layout and system bars.** The Android app keeps content clear of the status bar,
  display cutout, navigation bar and on-screen keyboard in portrait and landscape, and onboarding,
  library, dashboard, rooms, settings and the player use touch-friendly wording and controls.
- **Signed release APK with 16 KB page alignment.** Release builds are signed with a dedicated
  keystore and native libraries are linked for 16 KB memory pages so Android 15 and 16 devices
  install them without a compatibility warning.

## [1.2.7] - 2026-12-18

### Fixed

- **Photos and shared video now arrive in relayed rooms.** The relay transport splits large
  binary streams into bounded WebSocket messages instead of one oversized frame, so attachments
  load and the host's video keeps streaming to the guest instead of stalling after the first few
  kilobytes.
- **Closed relay streams end immediately.** Text control notices on data channels (`peer_closed`,
  `error`, `closed`) now terminate the stream instead of waiting for a socket close that some
  proxies never forward.
- **Relayed data channels stay binary-only.** Text frames are reserved for relay control, so
  control notices can never be mistaken for protocol data.

### Changed

- The default public relay points at the Node relay service at
  `https://seekplay-relay.onrender.com`, kept warm by a scheduled health check instead of the
  Cloudflare Worker path that stalled large uploads on some networks. The Cloudflare Worker
  relay remains available for manual or self-hosted use.

## [1.2.6] - 2026-12-16

### Fixed

- **Relayed rooms no longer drop after one missed heartbeat reply.** Connection liveness now uses
  the most recent valid pong, so an isolated lost reply no longer causes a disconnect 15 seconds
  later while later replies are still arriving. Ping replies, timeouts and metrics are scoped to
  the active socket so an older connection cannot tear down or keep alive its replacement.
- **Queued friend requests complete after reconnecting.** Their request IDs now survive transient
  transport failures, allowing the response to be accepted instead of redelivering the request on
  every connection.
- **Relay sockets close cleanly.** The Cloudflare relay now acknowledges WebSocket close frames,
  avoiding reset-without-close errors during normal disconnects.

## [1.2.5] - 2026-12-16

### Fixed

- **Guests can rejoin after a connection drops.** SeekPlay now keeps the full private join context
  for guest rooms, including the invite token, direct address and relay. It is never exposed in
  guest room snapshots, and automatic rejoin uses it after a relay or socket failure.
- **Disconnect stays disconnected.** Automatic peer retries, friend presence and room rejoin now
  respect a manual Disconnect on both devices until either person explicitly reconnects.
- **Manual peers no longer duplicate or tear down good connections.** Adding an already-connected
  address is safe, a failed duplicate add does not remove the saved peer, and Refresh skips peers
  that are already connected or deliberately paused. Stale address placeholders are removed after
  the authenticated peer connects.
- **Removing or blocking peers cleans up reconnect state.** The other device is asked to stay
  disconnected, and stale connection statistics and private room-rejoin context are discarded.

## [1.2.4] - 2026-12-15

### Added

- **Shareable friend links.** The Friends page and add-friend dialog now copy a link such as
  `https://seekplay.nxxgfwcycvvioyn07.workers.dev/connect?peer=peer_…`. The link opens a short
  page with the ID and copy buttons, and the whole link can also be pasted directly into SeekPlay.
- **Friend requests survive being offline.** Outgoing requests are saved and retried until the
  other device answers, including after an app restart. The Friends page shows sent requests with
  a cancel action.
- **Mutual requests connect immediately.** If both people add each other before either accepts,
  SeekPlay accepts the friendship instead of showing two crossed requests.

### Fixed

- **Peer-ID connections replacing each other.** The relay now rejects a duplicate host attachment
  instead of replacing the live one, which was disconnecting the guest during approval.
- **Joining a friend's room no longer replaces the friend connection.** A room join reuses the
  authenticated friend channel, and room codes are broadcast over it so a bare code also reuses
  the connection.
- **Accepting a friend request could freeze the app.** The response handler kept a read lock on
  the peer list while updating it, which deadlocked the network tasks. The full two-device repro
  now covers this path end to end.

## [1.2.3] - 2026-12-13

### Added

- **Easier friend adding.** Improved add-friend dialog with a copy-ID button to share your own ID,
  clearer instructions for exchanging friend IDs, and better error handling with inline feedback.
- **Room creation wizard.** New step-by-step room creation dialog with QR code invites for quick
  sharing — guests can scan to join from any device without typing.

### Fixed

- **Linux fullscreen and minimized-window layouts.** A new `short:` breakpoint (max-height: 640px)
  keeps the interface usable at any window size, with proper viewport height handling via `h-dvh`.
- **Page scroll behavior.** Pages now reset scroll position on navigation, preventing stale scroll
  offsets on WebKit/Linux.
- **Dialog overflow.** Dialogs now use `88dvh` max-height with `overflow-x-hidden` to prevent
  horizontal overflow on small screens.
- **Responsive padding.** Improved padding on all pages for better mobile and small-window layouts.

### Changed

- **Version display.** The app version now reads from package.json at build time.
- **Website and documentation.** Updated to reflect v1.2.3 features and release notes.

## [1.2.2] - 2026-12-11

### Added

- **Add friends from any network by peer ID.** Every install now keeps a presence entry on the
  relay, so Add by ID on Friends and Nearby devices dials the friend directly with nothing but the
  ID that starts with `peer_`. No room code, port forwarding, VPN or shared LAN is needed.
- A copyable **friend ID** on the Friends page and in Settings → This device. Typing a device name
  also works for a device this PC has already found.
- Accepted friends are dialled automatically through the relay, so they show as online and can
  receive room invitations as soon as both apps are open. Only the device with the lower peer ID
  dials, which avoids duplicate sockets.

### Fixed

- **"That peer has no reachable address yet" is gone.** Saved addresses now fall back to the
  encrypted relay when a direct connection fails, and Connect on a relay peer reconnects instead
  of refusing to try.
- Answering a friend request or inviting a friend reconnects first if the other device is no
  longer connected, instead of failing with "offline".
- Disconnect now stays disconnected on both devices; the friend link is not re-established until
  either side connects again.
- A short internet stall no longer drops a relayed room: relayed peers now get 15 seconds of
  unanswered heartbeats before the connection is considered dead.
- Guests rejoin an open room automatically after their relay link to the host drops, using the
  invitation token they already hold, so playback and chat recover without a manual rejoin.
- The Discover list shows relay peers as "Internet relay" rather than `relay:0`.

## [1.2.1] - 2026-12-10

### Fixed

- The version shown in Settings now comes from the build's package version instead of a hardcoded
  string. A 1.2.0 install displayed "1.1.1" and, because the updater read the real package
  version, reported "Up to date" instead of offering the next release.

## [1.2.0] - 2026-12-10

### Added

- **Watch or download the host's film without your own copy.** Guests can play the selected film
  live or use **Download film** on the watch screen, and the bytes travel over the same encrypted
  peer channel as the room. It works on LAN and through the internet relay, with no extra open
  port and no port forwarding.
- Handshake version 2 feature negotiation, so guests only request remote media from hosts that
  support it. Older hosts keep working with local files and LAN streaming.
- A debug-only `SEEKPLAY_RELAY_REPRO=1 cargo run` reproduction for host/guest sessions and remote
  media reads.

### Fixed

- **Rooms no longer drop a fresh connection when an older one closes.** Each socket now has an ID
  and teardown of a replaced connection is ignored. Joining a second room, reconnecting or being
  admitted after approval could previously remove the new connection on both devices.
- Unknown protocol messages are skipped instead of closing the connection, so newer peers can talk
  to older builds without killing the session.

## [1.1.1] - 2026-12-08

### Fixed

- VLC now always starts with the file's original aspect ratio and 1:1 zoom. A previous VLC
  session could leave the player forcing a square picture after the `A` aspect-ratio hotkey was
  pressed.

### Added

- A relay integration test that completes the real Ed25519/X25519 handshake and an encrypted
  ping/pong between two independent identities through the public Cloudflare relay.

### Changed

- Website preview screenshot no longer includes the Windows taskbar, and the page gained a FAQ,
  structured FAQ data and clearer search wording. Scroll-reveal animation was removed so all
  content is visible immediately.

## [1.1.0] - 2026-12-08

### Added

- **Internet rooms through a relay.** If a room code is not advertised on the local network,
  SeekPlay now connects through a Cloudflare relay, so people on different networks can join
  without port forwarding or a VPN. The relay pairs peers and forwards the encrypted stream; it
  cannot read chats, files, room state or media.
- **Settings → Network → Internet relay** with a configurable relay URL, live status and a
  **Use default** reset. Self-hosted relays are supported.
- In-app updates remain available from **Settings → Updates**, including **Check for updates**,
  release notes, download progress and **Restart and install**.
- The relay transport is shown in room details and diagnostics.

### Changed

- Invitation links now include the host's relay URL, so guests use the same relay automatically.
- Joining a room tries the direct LAN address first, then the relay, and reports a specific
  reason when both fail.
- Version bumped to 1.1.0.

### Security

- The relay is a dumb WebSocket byte pipe. The existing Ed25519/X25519 handshake and
  ChaCha20-Poly1305 session still run end to end. Room approval, passwords and invite tokens are
  enforced by the app, not the relay.

### Notes

- The relay protocol is covered by Rust unit tests and a local Worker smoke test. Two-PC internet
  testing over a real Cloudflare deployment still needs to be performed.

## [1.0.1] - 2026-12-08

### Added

- In-app updates from GitHub Releases with signed updater artifacts.
- Optional **Custom update server** in Settings → Updates for a self-hosted update manifest.
- Dependabot, release-note categories, code ownership, and expanded repository automation.

### Changed

- GitHub Actions now use current Node 24-backed action versions.
- Normal contributor builds remain unsigned; release builds enable updater artifacts explicitly.

### Fixed

- Updated the transitive `minimatch` development dependency to resolve GHSA-3924-r96c-gp9w.

## [1.0.0] - 2026-12-07

### Added

- Local-network discovery and authenticated, encrypted peer connections.
- Private and public watch rooms with invites, QR codes, permissions, and host-authoritative playback.
- Built-in HTML5 player with resume, custom controls, subtitles, screenshots, and persistent preferences.
- Subtitle placement choice between **Bottom** and **Top**.
- Optional mpv and VLC external-player adapters.
- Room chat with replies, edits, reactions, emoji, images, file attachments, and optional GIPHY search.
- Peer-to-peer file transfers with pause/resume and SHA-256 verification.
- Media library with metadata, artwork, favourites, search, and watch progress.
- Diagnostics, local onboarding, settings, and branded Windows installer.

### Fixed

- Production startup no longer fails because of a circular frontend chunk dependency.
- Subtitle extraction preserves the source extension so FFmpeg selects the correct muxer.
- External-player detection and media-tool processes no longer flash console windows on Windows.

### Security

- Media-tool and external-player child processes use hidden console creation flags on Windows.

[1.1.1]: https://github.com/Rohampilpayeh/seekplay/releases/tag/v1.1.1
[1.1.0]: https://github.com/Rohampilpayeh/seekplay/releases/tag/v1.1.0
[1.0.1]: https://github.com/Rohampilpayeh/seekplay/releases/tag/v1.0.1
[1.0.0]: https://github.com/Rohampilpayeh/seekplay/releases/tag/v1.0.0
