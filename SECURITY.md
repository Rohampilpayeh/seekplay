# Security policy

## Supported versions

| Version | Supported |
| --- | --- |
| 1.0.x | Yes |
| < 1.0 | No |

Security fixes are applied to the latest stable release.

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub's **Security → Report a vulnerability**
feature on this repository. If private reporting is unavailable, contact the repository maintainers
through GitHub instead of opening a public issue.

Include the affected version, reproduction steps, expected impact, and any suggested mitigation.
Please do not include real user data, private keys, invite tokens, or media files in a report.

## Scope and security model

SeekPlay is a local-first desktop application:

- Peers authenticate with Ed25519 identities and encrypted sessions (X25519, HKDF-SHA256,
  ChaCha20-Poly1305).
- Private rooms require an invite token; a room code alone does not authenticate.
- Incoming transfers require explicit approval and are SHA-256 verified.
- The media server binds to `127.0.0.1` and requires a per-run token.
- Internet rooms may use an optional relay (a Cloudflare Worker). The relay only forwards the
  already-encrypted peer stream and cannot read chats, files, room state or media. Room approval,
  passwords and invite tokens are enforced by the app, not the relay.
- There is no telemetry, analytics, or AI processing.

SeekPlay is not an anonymity tool. Do not expose its listener port directly to the public internet.
Protect your local private identity file:
- **Windows**: `%APPDATA%\app.seekplay.desktop\identity.json`
- **Linux**: `~/.local/share/app.seekplay.desktop/identity.json`
- **macOS**: `~/Library/Application Support/app.seekplay.desktop/identity.json`
