# Physical Windows test plan

These scenarios require at least two Windows 10/11 PCs on the same LAN. They have **not** been
executed in the authoring environment. Record the build version, Windows version and network type
for each run.

## Setup

1. Install the same SeekPlay build on both PCs.
2. Connect both PCs to the same router. Disable client isolation if the router enables it.
3. Allow SeekPlay through Windows Defender Firewall on private networks.
4. Optionally install `ffprobe` and `mpv` on both PCs.
5. Put the same video file in a library folder on both PCs for playback tests.

## Scenarios

| # | Scenario | Steps | Expected result |
| --- | --- | --- | --- |
| 1 | First launch and onboarding | Launch a fresh install. Complete all eight onboarding steps. | No account is requested. The chosen name, avatar and folders persist after restart. |
| 2 | Local discovery | Open Discover on both PCs. | Each PC appears as nearby within 10 seconds. Offline peers are not shown as online. |
| 3 | Manual connection | Add the other PC's `address:port` manually. | The peer connects and shows transport, RTT and quality. Invalid addresses show a clear error. |
| 4 | Friend request | Send a friend request from A to B and accept on B. | Both sides show the friend. Removing the friend updates both lists. |
| 5 | Blocking | Block B on A, then try to message or invite A from B. | A rejects the request and does not display B's content. Unblocking restores normal behaviour. |
| 6 | Public room without password | Create a public room on A, join with the room code from B. | B waits for host approval, then joins with the correct participant list. |
| 7 | Private room with invite link | Create a private room on A and open the invite link on B. | B joins without needing the room code. A link with a tampered token is rejected. |
| 8 | Password-protected room | Create a room with a password, join from B with a wrong password, then the right one. | The wrong password is rejected. The right password prompts host approval and then joins. |
| 9 | Room code alone | Join a private room using only the room code. | Access is denied or requires host approval; the code alone never grants admission. |
| 10 | Participant presence | Join with B, then close B's app without leaving. | A marks B offline after the heartbeat timeout and removes or flags the participant correctly. |
| 11 | Playback sync | Start a local file on A, then play, pause, seek and change speed. | B follows within the drift threshold. B's timeline matches A's within about one second. |
| 12 | New participant sync | Join B while A is already playing. | B loads the current media state and starts near A's position without restarting the room. |
| 13 | Drift correction | Pause B's tab/video briefly, then resume. | B corrects gently without a long freeze or a large jump loop. |
| 14 | Guest control permission | Disable guest control on A, then try to seek from B. Enable it and try again. | The first attempt is ignored or rejected. The second attempt is applied and broadcast. |
| 15 | Chat reliability | Send a burst of messages and emoji from both sides, then disconnect B's network for 15 seconds. | No duplicates, messages keep their order, and missed messages arrive after reconnect. |
| 16 | Attachments | Send an image and a 100 MB file from A to B. Reject one offer. | The image previews inline. The file transfers with progress, pause/resume, SHA-256 verification and a clear rejected state. |
| 17 | Transfer recovery | Pause a large transfer, close and reopen the app, then resume. | The transfer resumes from the last confirmed offset and the final hash matches. |
| 18 | Library and subtitles | Import a folder with a video, `.srt` sidecar and custom artwork. | The item appears with metadata, subtitles and artwork. Search, sort, favourite and resume work. |
| 19 | Diagnostics and logs | Open Diagnostics during a transfer and a playback session. | RTT, jitter, loss, throughput and peer table update. Unavailable values are labelled, not fabricated. Copy report produces readable text. |
| 20 | Installer, update and uninstall | Build/install the NSIS package, publish a higher version with `latest.json`, then update. | The installer completes, settings survive, the update verifies its signature, installs and restarts. Uninstall removes the app without deleting user media. |

## Additional checks

- **Firewall denial:** block SeekPlay in Windows Firewall and confirm the UI reports a useful error
  rather than pretending discovery works.
- **Router client isolation:** confirm the app explains that peers cannot reach each other.
- **Large room:** join four or more PCs and confirm participant and chat ordering.
- **Long session:** run a two-hour playback session and watch memory, CPU and drift.
- **Sleep/resume:** suspend one PC during playback, resume it, and confirm reconnection behaviour.
- **Clock skew:** change one PC's clock by a few minutes and confirm sync still behaves sensibly.
- **Disk full:** start a transfer to a full disk and confirm a clear failure with retry.
- **Path edge cases:** test file names with spaces, unicode, `#`, `%` and very long paths.
- **Updater offline:** check for updates with no internet and confirm a non-blocking error.
- **Privacy toggles:** disable discovery and incoming transfers and confirm both take effect.

## Reporting

For each failure, capture:

- SeekPlay version and installer hash
- Windows version on each PC
- Network topology and router model
- Steps to reproduce
- Diagnostics report text
- Relevant logs from Settings → Diagnostics
