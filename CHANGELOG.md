# Changelog

All notable changes to SeekPlay are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses semantic versioning.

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

[1.0.1]: https://github.com/Rohampilpayeh/seekplay/releases/tag/v1.0.1
[1.0.0]: https://github.com/Rohampilpayeh/seekplay/releases/tag/v1.0.0
