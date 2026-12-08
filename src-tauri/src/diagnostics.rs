use std::fmt::Write as _;

use crate::state::Inner;

fn opt(value: Option<f64>, suffix: &str) -> String {
    match value {
        Some(value) => format!("{value:.1}{suffix}"),
        None => "unavailable".into(),
    }
}

fn opt_text(value: Option<&str>) -> String {
    value
        .filter(|value| !value.is_empty())
        .unwrap_or("unavailable")
        .to_string()
}

pub fn report(inner: &Inner) -> String {
    let snapshot = inner.snapshot();
    let mut out = String::new();

    let _ = writeln!(out, "SeekPlay diagnostics");
    let _ = writeln!(out, "===================");
    let _ = writeln!(out, "Generated: {}", chrono::Utc::now().to_rfc3339());
    let _ = writeln!(out, "Version: {}", snapshot.version);
    let _ = writeln!(
        out,
        "Platform: {} / {}",
        std::env::consts::OS,
        std::env::consts::ARCH
    );
    let _ = writeln!(
        out,
        "Uptime: {}",
        format_duration(snapshot.diagnostics.uptime_sec)
    );
    let _ = writeln!(out);
    let _ = writeln!(out, "Identity");
    let _ = writeln!(out, "  Peer ID: {}", snapshot.identity.peer_id);
    let _ = writeln!(out, "  Public key: {}", snapshot.identity.public_key);
    let _ = writeln!(out, "  Created: {}", snapshot.identity.created_at);
    let _ = writeln!(out);

    let network = &snapshot.network;
    let _ = writeln!(out, "Network");
    let _ = writeln!(out, "  Discovery enabled: {}", network.discovery_enabled);
    let _ = writeln!(out, "  Listener active: {}", network.lan_active);
    let _ = writeln!(out, "  Listen port: {}", network.listen_port);
    let _ = writeln!(
        out,
        "  Local addresses: {}",
        if network.local_addresses.is_empty() {
            "none detected".into()
        } else {
            network.local_addresses.join(", ")
        }
    );
    let _ = writeln!(out, "  Transport: {}", network.transport.as_str());
    let _ = writeln!(out, "  Online peers: {}", network.online_peers);
    let _ = writeln!(out, "  Quality: {:?}", network.quality);
    let _ = writeln!(out, "  Heartbeat: {} ms", network.heartbeat_ms);
    let _ = writeln!(out, "  Reconnects: {}", network.reconnects);
    let relay_state = if network.relay_active {
        "connected"
    } else if network.relay_configured {
        "configured, idle"
    } else {
        "not configured"
    };
    let _ = writeln!(out, "  Relay: {relay_state}");
    let _ = writeln!(
        out,
        "  Last error: {}",
        opt_text(network.last_error.as_deref())
    );
    let _ = writeln!(
        out,
        "  Started: {}",
        opt_text(network.started_at.as_deref())
    );
    let _ = writeln!(out);

    let diagnostics = &snapshot.diagnostics;
    let _ = writeln!(out, "Measurements");
    let _ = writeln!(out, "  RTT average: {}", opt(diagnostics.rtt, " ms"));
    let _ = writeln!(out, "  RTT minimum: {}", opt(diagnostics.rtt_min, " ms"));
    let _ = writeln!(out, "  RTT maximum: {}", opt(diagnostics.rtt_max, " ms"));
    let _ = writeln!(out, "  Jitter: {}", opt(diagnostics.jitter, " ms"));
    let _ = writeln!(
        out,
        "  Packet loss: {}",
        opt(diagnostics.loss_percent, " %")
    );
    let _ = writeln!(out, "  Upload: {}", opt(diagnostics.up_bps, " B/s"));
    let _ = writeln!(out, "  Download: {}", opt(diagnostics.down_bps, " B/s"));
    let _ = writeln!(out, "  Connection type: {}", diagnostics.connection_type);
    let _ = writeln!(out);

    let _ = writeln!(out, "Peers ({})", snapshot.peers.len());
    if snapshot.peers.is_empty() {
        let _ = writeln!(out, "  No peers discovered.");
    }
    for peer in &snapshot.peers {
        let _ = writeln!(
            out,
            "  {} ({})",
            peer.username,
            if peer.online { "online" } else { "offline" }
        );
        let _ = writeln!(
            out,
            "    id={} address={}:{} transport={} source={:?}",
            peer.id,
            peer.address,
            peer.port,
            peer.transport.as_str(),
            peer.source
        );
        let _ = writeln!(
            out,
            "    rtt={} jitter={} loss={} quality={:?} room={}",
            opt(peer.rtt_ms, " ms"),
            opt(peer.jitter_ms, " ms"),
            opt(peer.loss_percent, " %"),
            peer.quality,
            peer.room_code.as_deref().unwrap_or("none")
        );
        let _ = writeln!(
            out,
            "    friend={} blocked={} last_seen={}",
            peer.friend, peer.blocked, peer.last_seen
        );
    }
    let _ = writeln!(out);

    {
        let connections = inner.connections.read();
        let _ = writeln!(out, "Connections ({})", connections.len());
        for (peer_id, connection) in connections.iter() {
            let _ = writeln!(
                out,
                "  {} {}:{} transport={}",
                peer_id,
                connection.address,
                connection.port,
                connection.transport.as_str()
            );
        }
    }
    let _ = writeln!(out);

    let _ = writeln!(out, "Rooms ({})", snapshot.rooms.len());
    if snapshot.rooms.is_empty() {
        let _ = writeln!(out, "  No open rooms.");
    }
    for room in &snapshot.rooms {
        let _ = writeln!(
            out,
            "  {} [{}] host={} participants={}/{}",
            room.name,
            room.code,
            room.host_name,
            room.participants.len(),
            room.max_participants
        );
        let _ = writeln!(
            out,
            "    id={} media={} playback={} position={}ms rate={} seq={}",
            room.id,
            room.media
                .as_ref()
                .map(|media| media.title.as_str())
                .unwrap_or("none"),
            if room.playback.playing {
                "playing"
            } else {
                "paused"
            },
            room.playback.position_ms,
            room.playback.rate,
            room.playback.seq
        );
    }
    let _ = writeln!(out);

    let _ = writeln!(out, "Transfers ({})", snapshot.transfers.len());
    if snapshot.transfers.is_empty() {
        let _ = writeln!(out, "  No transfers.");
    }
    for transfer in &snapshot.transfers {
        let _ = writeln!(
            out,
            "  {} ({:?}, {:?}) {}/{} bytes speed={} verified={}",
            transfer.file_name,
            transfer.direction,
            transfer.state,
            transfer.transferred_bytes,
            transfer.size_bytes,
            opt(Some(transfer.speed_bps), " B/s"),
            transfer.verified
        );
        if let Some(error) = &transfer.error {
            let _ = writeln!(out, "    error={error}");
        }
    }
    let _ = writeln!(out);

    let _ = writeln!(out, "Library");
    let _ = writeln!(out, "  Items: {}", snapshot.library.len());
    let _ = writeln!(
        out,
        "  Folders: {}",
        if snapshot.settings.media_folders.is_empty() {
            "none".into()
        } else {
            snapshot.settings.media_folders.join(", ")
        }
    );
    let _ = writeln!(out);

    let _ = writeln!(out, "Settings summary");
    let _ = writeln!(out, "  Player engine: {}", snapshot.settings.player.engine);
    let _ = writeln!(
        out,
        "  Update channel: {}",
        snapshot.settings.updates.channel
    );
    let _ = writeln!(out);

    let _ = writeln!(out, "Recent logs ({})", diagnostics.logs.len());
    for entry in diagnostics.logs.iter().rev().take(200).rev() {
        let _ = writeln!(out, "  [{}] {} {}", entry.level, entry.at, entry.message);
    }

    out
}

fn format_duration(seconds: u64) -> String {
    let hours = seconds / 3600;
    let minutes = (seconds % 3600) / 60;
    let seconds = seconds % 60;
    if hours > 0 {
        format!("{hours}h {minutes}m {seconds}s")
    } else if minutes > 0 {
        format!("{minutes}m {seconds}s")
    } else {
        format!("{seconds}s")
    }
}
