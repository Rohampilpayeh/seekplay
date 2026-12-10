use std::collections::{HashMap, VecDeque};
use std::net::{IpAddr, SocketAddr};
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::{Duration, Instant};

use mdns_sd::{ServiceDaemon, ServiceEvent, ServiceInfo};
use rand::RngCore;
use sha2::{Digest, Sha256};
use tokio::io::{AsyncRead, AsyncWrite, AsyncWriteExt, DuplexStream};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::mpsc;
use tokio::time::timeout;

use crate::crypto::{self, Cipher};
use crate::model::*;
use crate::protocol::{self, Msg};
use crate::state::{now, Connection, Inner};

const SERVICE_TYPE: &str = "_seekplay._tcp.local.";

#[derive(Debug, Default)]
pub struct PeerStats {
    pub sent: VecDeque<(u64, Instant)>,
    pub received: std::collections::HashSet<u64>,
    pub rtts: VecDeque<f64>,
    pub last_rtt: Option<f64>,
    pub jitter: Option<f64>,
    pub loss_percent: Option<f64>,
}

impl PeerStats {
    pub fn record_ping(&mut self, nonce: u64) {
        self.sent.push_back((nonce, Instant::now()));
        while let Some((_, at)) = self.sent.front() {
            if at.elapsed() > Duration::from_secs(20) {
                self.sent.pop_front();
            } else {
                break;
            }
        }
        if self.sent.len() >= 2 {
            let missing = self
                .sent
                .iter()
                .filter(|(nonce, _)| !self.received.contains(nonce))
                .count();
            self.loss_percent = Some((missing as f64 / self.sent.len() as f64) * 100.0);
        }
        if self.received.len() > 256 {
            self.received.clear();
        }
    }

    pub fn is_unresponsive(&self, max_age: Duration) -> bool {
        self.sent
            .iter()
            .any(|(nonce, sent_at)| !self.received.contains(nonce) && sent_at.elapsed() > max_age)
    }

    pub fn record_pong(&mut self, nonce: u64) {
        let Some((_, sent_at)) = self.sent.iter().find(|(value, _)| *value == nonce) else {
            return;
        };
        let rtt = sent_at.elapsed().as_secs_f64() * 1000.0;
        self.received.insert(nonce);
        if let Some(previous) = self.last_rtt {
            let delta = (rtt - previous).abs();
            self.jitter = Some(match self.jitter {
                Some(current) => current * 0.7 + delta * 0.3,
                None => delta,
            });
        }
        self.last_rtt = Some(rtt);
        self.rtts.push_back(rtt);
        while self.rtts.len() > 30 {
            self.rtts.pop_front();
        }
        let missing = self
            .sent
            .iter()
            .filter(|(nonce, _)| !self.received.contains(nonce))
            .count();
        if !self.sent.is_empty() {
            self.loss_percent = Some((missing as f64 / self.sent.len() as f64) * 100.0);
        }
    }
}

pub fn local_addresses() -> Vec<String> {
    let mut addresses = Vec::new();
    if let Ok(interfaces) = if_addrs::get_if_addrs() {
        for interface in interfaces {
            let ip = interface.addr.ip();
            if ip.is_loopback() || ip.is_unspecified() {
                continue;
            }
            addresses.push(ip.to_string());
        }
    }
    addresses.sort();
    addresses.dedup();
    addresses
}

pub fn primary_address() -> String {
    let addresses = local_addresses();
    addresses
        .iter()
        .find(|address| !address.contains(':'))
        .cloned()
        .or_else(|| addresses.first().cloned())
        .unwrap_or_else(|| "127.0.0.1".into())
}

pub fn reset_peer_presence(peer: &mut Peer) {
    peer.online = false;
    peer.transport = TransportKind::None;
    peer.rtt_ms = None;
    peer.jitter_ms = None;
    peer.loss_percent = None;
    peer.quality = Quality::Unknown;
    peer.last_seen = now();
}

pub fn device_name() -> String {
    std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_else(|_| "Windows PC".into())
}

fn instance_name(inner: &Inner) -> String {
    let settings = inner.settings.read();
    let user = if settings.username.trim().is_empty() {
        "SeekPlay"
    } else {
        settings.username.trim()
    };
    format!("{user}@{}", device_name())
}

pub async fn start(inner: Arc<Inner>) -> Result<(), String> {
    stop(inner.clone()).await;

    let listener = match TcpListener::bind(("0.0.0.0", 47830)).await {
        Ok(listener) => listener,
        Err(_) => TcpListener::bind(("0.0.0.0", 0))
            .await
            .map_err(|error| format!("Could not open the local listener: {error}"))?,
    };
    let port = listener
        .local_addr()
        .map_err(|error| error.to_string())?
        .port();

    {
        let settings = inner.settings.read();
        let mut runtime = inner.network.write();
        runtime.listen_port = port;
        runtime.lan_active = true;
        runtime.discovery_enabled = settings.network.discovery_enabled;
        runtime.heartbeat_ms = settings.network.heartbeat_ms.clamp(500, 30_000);
        runtime.preferred_transport = TransportKind::Tcp;
        runtime.relay_configured = crate::relay::is_configured(&inner);
        runtime.started_at = Some(now());
        runtime.last_error = None;
    }

    inner.log("info", format!("Listening for peers on port {port}"));

    let accept_inner = inner.clone();
    let accept_task = tauri::async_runtime::spawn(async move {
        loop {
            match listener.accept().await {
                Ok((stream, address)) => {
                    let inner = accept_inner.clone();
                    tauri::async_runtime::spawn(async move {
                        if let Err(error) = accept_connection(inner.clone(), stream, address).await
                        {
                            inner.log(
                                "warn",
                                format!("Incoming connection from {address} failed: {error}"),
                            );
                        }
                    });
                }
                Err(error) => {
                    accept_inner.log("error", format!("Listener stopped: {error}"));
                    break;
                }
            }
        }
    });
    *inner.listener_task.lock() = Some(accept_task);

    if inner.settings.read().network.discovery_enabled {
        if let Err(error) = start_discovery(inner.clone(), port).await {
            inner.log("warn", format!("Discovery could not start: {error}"));
            let mut runtime = inner.network.write();
            runtime.discovery_enabled = false;
            runtime.last_error = Some(error);
        }
    }

    let heartbeat_inner = inner.clone();
    let heartbeat_task = tauri::async_runtime::spawn(async move {
        heartbeat_loop(heartbeat_inner).await;
    });
    *inner.heartbeat_task.lock() = Some(heartbeat_task);

    inner.emit_state();
    Ok(())
}

pub async fn stop(inner: Arc<Inner>) {
    if let Some(task) = inner.listener_task.lock().take() {
        task.abort();
    }
    if let Some(task) = inner.heartbeat_task.lock().take() {
        task.abort();
    }
    if let Some(task) = inner.discovery_task.lock().take() {
        task.abort();
    }
    if let Some(daemon) = inner.mdns.lock().take() {
        let _ = daemon.shutdown();
    }
    inner.connections.write().clear();
    inner.outgoing_requests.write().clear();
    for peer in inner.peers.write().values_mut() {
        peer.request_pending = false;
        reset_peer_presence(peer);
    }
    {
        let mut runtime = inner.network.write();
        runtime.lan_active = false;
        runtime.listen_port = 0;
        runtime.started_at = None;
    }
}

pub async fn start_discovery(inner: Arc<Inner>, port: u16) -> Result<(), String> {
    if inner.mdns.lock().is_some() {
        return Ok(());
    }
    let daemon = ServiceDaemon::new().map_err(|error| format!("mDNS failed: {error}"))?;
    let addresses = local_addresses();
    let Some(ip) = addresses
        .iter()
        .find_map(|address| address.parse::<IpAddr>().ok())
    else {
        return Err("No local network address found".into());
    };
    let settings = inner.settings.read().clone();
    let room_code = inner
        .rooms
        .read()
        .values()
        .find(|room| room.host_id == inner.identity.read().model.peer_id && room.discoverable)
        .map(|room| room.code.clone())
        .unwrap_or_default();

    let mut properties = HashMap::new();
    properties.insert(
        "peer".to_string(),
        inner.identity.read().model.peer_id.clone(),
    );
    properties.insert("name".to_string(), settings.username.clone());
    properties.insert("device".to_string(), device_name());
    properties.insert("color".to_string(), settings.avatar.color.clone());
    properties.insert("room".to_string(), room_code);
    properties.insert("v".to_string(), "1".to_string());

    let info = ServiceInfo::new(
        SERVICE_TYPE,
        &instance_name(&inner),
        &format!("{}.local.", sanitize_host(&device_name())),
        ip,
        port,
        properties,
    )
    .map_err(|error| format!("mDNS service could not be created: {error}"))?;
    let fullname = info.get_fullname().to_string();
    daemon
        .register(info)
        .map_err(|error| format!("mDNS registration failed: {error}"))?;
    *inner.mdns_fullname.lock() = Some(fullname);
    *inner.mdns.lock() = Some(daemon.clone());

    let receiver = daemon
        .browse(SERVICE_TYPE)
        .map_err(|error| format!("mDNS browse failed: {error}"))?;
    let browse_inner = inner.clone();
    let task = tauri::async_runtime::spawn(async move {
        while let Ok(event) = receiver.recv_async().await {
            match event {
                ServiceEvent::ServiceResolved(info) => {
                    let Some(peer_id) = info.get_property_val_str("peer").map(str::to_string)
                    else {
                        continue;
                    };
                    if peer_id == browse_inner.identity.read().model.peer_id {
                        continue;
                    }
                    let address = info
                        .get_addresses()
                        .iter()
                        .find(|address| address.is_ipv4())
                        .or_else(|| info.get_addresses().iter().next())
                        .map(|address| address.to_string())
                        .unwrap_or_default();
                    if address.is_empty() {
                        continue;
                    }
                    let port = info.get_port();
                    let username = info
                        .get_property_val_str("name")
                        .filter(|value| !value.is_empty())
                        .unwrap_or("Nearby device")
                        .to_string();
                    let device = info
                        .get_property_val_str("device")
                        .unwrap_or("SeekPlay device")
                        .to_string();
                    let color = info
                        .get_property_val_str("color")
                        .unwrap_or("#9685FF")
                        .to_string();
                    let room_code = info
                        .get_property_val_str("room")
                        .filter(|value| !value.is_empty())
                        .map(str::to_string);
                    let fullname = info.get_fullname().to_string();
                    browse_inner
                        .mdns_peers
                        .lock()
                        .insert(fullname, peer_id.clone());

                    let is_friend = browse_inner
                        .friends
                        .read()
                        .iter()
                        .any(|friend| friend.peer_id == peer_id);
                    let mut peers = browse_inner.peers.write();
                    let entry = peers.entry(peer_id.clone()).or_insert_with(|| {
                        let mut peer = Peer::placeholder(&peer_id, &address, port, PeerSource::Lan);
                        peer.friend = is_friend;
                        peer
                    });
                    entry.username = username;
                    entry.device_name = device;
                    entry.avatar_color = color;
                    entry.address = address;
                    entry.port = port;
                    entry.room_code = room_code;
                    entry.source = PeerSource::Lan;
                    entry.last_seen = now();
                    drop(peers);
                    browse_inner.emit_state();
                }
                ServiceEvent::ServiceRemoved(_, fullname) => {
                    let peer_id = browse_inner.mdns_peers.lock().remove(&fullname);
                    if let Some(peer_id) = peer_id {
                        let connected = browse_inner.connections.read().contains_key(&peer_id);
                        if !connected {
                            if let Some(peer) = browse_inner.peers.write().get_mut(&peer_id) {
                                peer.online = false;
                                peer.transport = TransportKind::None;
                                peer.last_seen = now();
                            }
                            browse_inner.emit_state();
                        }
                    }
                }
                _ => {}
            }
        }
    });
    *inner.discovery_task.lock() = Some(task);
    inner.log("info", "Local discovery is advertising this device");
    Ok(())
}

pub async fn refresh_discovery(inner: Arc<Inner>) -> Result<(), String> {
    if let Some(task) = inner.discovery_task.lock().take() {
        task.abort();
    }
    if let Some(daemon) = inner.mdns.lock().take() {
        if let Some(fullname) = inner.mdns_fullname.lock().clone() {
            let _ = daemon.unregister(&fullname);
        }
        let _ = daemon.shutdown();
    }
    *inner.mdns_fullname.lock() = None;
    inner.network.write().discovery_enabled = false;

    let port = inner.network.read().listen_port;
    if port == 0 || !inner.settings.read().network.discovery_enabled {
        return Ok(());
    }
    if let Err(error) = start_discovery(inner.clone(), port).await {
        inner.log("warn", format!("Discovery could not restart: {error}"));
        inner.network.write().last_error = Some(error.clone());
        return Err(error);
    }
    let mut runtime = inner.network.write();
    runtime.discovery_enabled = true;
    runtime.last_error = None;
    Ok(())
}

fn sanitize_host(value: &str) -> String {
    value
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() || character == '-' {
                character.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect()
}

pub fn profile_message(inner: &Inner) -> Msg {
    let settings = inner.settings.read().clone();
    let room_code = inner
        .rooms
        .read()
        .values()
        .find(|room| room.host_id == inner.identity.read().model.peer_id && room.discoverable)
        .map(|room| room.code.clone());
    Msg::Profile {
        username: settings.username.clone(),
        device_name: device_name(),
        avatar_color: settings.avatar.color.clone(),
        avatar_data: crate::avatar::local_data(&settings),
        room_code,
    }
}

pub fn broadcast_profile(inner: &Arc<Inner>) {
    let profile = profile_message(inner);
    let targets: Vec<String> = inner.connections.read().keys().cloned().collect();
    for peer_id in targets {
        send_to_sync(inner, &peer_id, profile.clone());
    }
}

pub async fn accept_connection(
    inner: Arc<Inner>,
    stream: TcpStream,
    address: SocketAddr,
) -> Result<(), String> {
    stream.set_nodelay(true).ok();
    accept_stream(
        inner,
        stream,
        address.ip().to_string(),
        address.port(),
        TransportKind::Tcp,
    )
    .await
}

pub async fn accept_relay_stream(inner: Arc<Inner>, stream: DuplexStream) -> Result<(), String> {
    accept_stream(inner, stream, "relay".into(), 0, TransportKind::Relay).await
}

async fn accept_stream<S>(
    inner: Arc<Inner>,
    mut stream: S,
    label: String,
    fallback_port: u16,
    transport: TransportKind,
) -> Result<(), String>
where
    S: AsyncRead + AsyncWrite + Unpin + Send + 'static,
{
    let client = timeout(
        Duration::from_secs(10),
        protocol::read_handshake(&mut stream),
    )
    .await
    .map_err(|_| "Handshake timed out".to_string())??;
    if client.role != "client" {
        return Err("Peer used an unexpected handshake role".into());
    }
    let settings = inner.settings.read().clone();
    let (server, secret) = crypto::new_hello(
        &inner.identity.read(),
        "server",
        &settings.username,
        &device_name(),
        &settings.avatar.color,
        None,
        inner.network.read().listen_port,
    )?;
    protocol::write_handshake(&mut stream, &server).await?;

    let (client_cipher, server_cipher) =
        crypto::complete_handshake(&client, secret, &client.nonce, &server.nonce)?;

    register_connection(
        inner.clone(),
        client.peer_id.clone(),
        client.username.clone(),
        client.device_name.clone(),
        client.avatar_color.clone(),
        client.room_code.clone(),
        label.clone(),
        if client.listen_port > 0 {
            client.listen_port
        } else {
            inner
                .peers
                .read()
                .get(&client.peer_id)
                .map(|peer| peer.port)
                .unwrap_or(fallback_port)
        },
        transport,
        client.version,
        stream,
        server_cipher,
        client_cipher,
    )
    .await?;

    inner.log("info", format!("{} connected via {label}", client.username));
    Ok(())
}

#[allow(clippy::too_many_arguments)]
async fn register_connection<S>(
    inner: Arc<Inner>,
    peer_id: String,
    username: String,
    device: String,
    color: String,
    room_code: Option<String>,
    address: String,
    port: u16,
    transport: TransportKind,
    protocol: u32,
    stream: S,
    send_cipher: Cipher,
    recv_cipher: Cipher,
) -> Result<(), String>
where
    S: AsyncRead + AsyncWrite + Unpin + Send + 'static,
{
    if inner.is_blocked(&peer_id) {
        return Err("This peer is blocked".into());
    }
    let is_friend = inner
        .friends
        .read()
        .iter()
        .any(|friend| friend.peer_id == peer_id);
    let (reader, writer) = tokio::io::split(stream);
    let (tx, rx) = mpsc::unbounded_channel::<Msg>();

    {
        let mut peers = inner.peers.write();
        let entry = peers.entry(peer_id.clone()).or_insert_with(|| {
            let mut peer = Peer::placeholder(&peer_id, &address, port, PeerSource::Manual);
            peer.friend = is_friend;
            peer
        });
        entry.username = if username.trim().is_empty() {
            "Nearby device".into()
        } else {
            username
        };
        entry.device_name = device;
        entry.avatar_color = color;
        entry.address = address.clone();
        entry.port = port;
        entry.online = true;
        entry.transport = transport;
        entry.last_seen = now();
        if room_code.is_some() {
            entry.room_code = room_code;
        }
        entry.quality = Quality::Good;
    }

    let connection_id = format!("cxn_{}", uuid::Uuid::new_v4().simple());
    inner.log(
        "debug",
        format!("Registered {connection_id} for {peer_id} ({transport:?})"),
    );
    inner.connections.write().insert(
        peer_id.clone(),
        Connection {
            id: connection_id.clone(),
            tx,
            transport,
            address,
            port,
            protocol,
        },
    );

    send_to_sync(&inner, &peer_id, profile_message(&inner));

    resend_pending_chat(&inner);

    let writer_inner = inner.clone();
    let writer_peer = peer_id.clone();
    let writer_connection = connection_id.clone();
    tauri::async_runtime::spawn(async move {
        let mut writer = writer;
        let mut cipher = send_cipher;
        let mut rx = rx;
        while let Some(message) = rx.recv().await {
            if protocol::write_msg(&mut writer, &mut cipher, &message)
                .await
                .is_err()
            {
                break;
            }
        }
        let _ = writer.shutdown().await;
        writer_inner.log(
            "debug",
            format!("Writer for {writer_peer} ({writer_connection}) stopped"),
        );
    });

    let reader_inner = inner.clone();
    tauri::async_runtime::spawn(async move {
        let mut reader = reader;
        let mut cipher = recv_cipher;
        let connection_id = connection_id;
        loop {
            match protocol::read_msg(&mut reader, &mut cipher).await {
                Ok(message) => {
                    if let Err(error) =
                        handle_message(reader_inner.clone(), peer_id.clone(), message).await
                    {
                        reader_inner.log(
                            "warn",
                            format!("Could not handle message from {peer_id}: {error}"),
                        );
                    }
                }
                Err(error) => {
                    if error.starts_with("invalid message") {
                        // A newer peer sent a message this build does not know.
                        // Skip the frame instead of dropping a working connection.
                        reader_inner.log(
                            "debug",
                            format!("Skipped an unsupported message from {peer_id}"),
                        );
                        continue;
                    }
                    reader_inner.log(
                        "debug",
                        format!("Connection to {peer_id} ({connection_id}) ended: {error}"),
                    );
                    break;
                }
            }
        }
        disconnect_connection(reader_inner, &peer_id, &connection_id);
    });

    inner.emit_state();
    Ok(())
}

pub async fn connect_peer(inner: Arc<Inner>, peer_id: &str) -> Result<(), String> {
    if inner.connections.read().contains_key(peer_id) {
        return Ok(());
    }
    let peer = inner
        .peers
        .read()
        .get(peer_id)
        .cloned()
        .ok_or_else(|| "That peer is not known on this network".to_string())?;
    if peer.address.is_empty() || peer.port == 0 {
        return Err("That peer has no reachable address yet".into());
    }
    connect_addr(inner, &peer.address, peer.port, Some(peer_id))
        .await
        .map(|_| ())
}

pub async fn connect_addr(
    inner: Arc<Inner>,
    address: &str,
    port: u16,
    expected: Option<&str>,
) -> Result<String, String> {
    let timeout_ms = inner
        .settings
        .read()
        .network
        .connect_timeout_ms
        .clamp(2000, 60_000);
    let target = format!("{address}:{port}");
    let stream = timeout(
        Duration::from_millis(timeout_ms),
        TcpStream::connect((address, port)),
    )
    .await
    .map_err(|_| format!("Timed out connecting to {target}"))?
    .map_err(|error| format!("Could not connect to {target}: {error}"))?;
    stream.set_nodelay(true).ok();
    connect_stream(
        inner,
        stream,
        expected,
        address.to_string(),
        port,
        TransportKind::Tcp,
    )
    .await
}

pub async fn connect_relay_stream(
    inner: Arc<Inner>,
    stream: DuplexStream,
) -> Result<String, String> {
    connect_stream(inner, stream, None, "relay".into(), 0, TransportKind::Relay).await
}

async fn connect_stream<S>(
    inner: Arc<Inner>,
    mut stream: S,
    expected: Option<&str>,
    label: String,
    fallback_port: u16,
    transport: TransportKind,
) -> Result<String, String>
where
    S: AsyncRead + AsyncWrite + Unpin + Send + 'static,
{
    let settings = inner.settings.read().clone();
    let (client, secret) = crypto::new_hello(
        &inner.identity.read(),
        "client",
        &settings.username,
        &device_name(),
        &settings.avatar.color,
        None,
        inner.network.read().listen_port,
    )?;
    protocol::write_handshake(&mut stream, &client).await?;
    let server = timeout(
        Duration::from_secs(10),
        protocol::read_handshake(&mut stream),
    )
    .await
    .map_err(|_| "Handshake timed out".to_string())??;
    if server.role != "server" {
        return Err("That address did not answer like a SeekPlay host".into());
    }
    if let Some(expected) = expected {
        if expected != server.peer_id && !expected.starts_with("manual_") {
            return Err("The peer identity did not match the address".into());
        }
    }

    let (client_cipher, server_cipher) =
        crypto::complete_handshake(&server, secret, &client.nonce, &server.nonce)?;

    register_connection(
        inner.clone(),
        server.peer_id.clone(),
        server.username.clone(),
        server.device_name.clone(),
        server.avatar_color.clone(),
        server.room_code.clone(),
        label,
        fallback_port,
        transport,
        server.version,
        stream,
        client_cipher,
        server_cipher,
    )
    .await?;

    if let Some(placeholder) = expected.filter(|id| id.starts_with("manual_")) {
        if placeholder != server.peer_id {
            inner.peers.write().remove(placeholder);
        }
    }
    inner.log("info", format!("Connected to {}", server.username));
    Ok(server.peer_id)
}

pub fn handle_disconnect(inner: Arc<Inner>, peer_id: String) {
    let connection_id = inner
        .connections
        .read()
        .get(&peer_id)
        .map(|connection| connection.id.clone());
    if let Some(connection_id) = connection_id {
        disconnect_connection(inner, &peer_id, &connection_id);
    }
}

/// Tear down one socket only if it is still the peer's active connection.
/// A newer connection to the same peer always wins over an old socket closing.
fn disconnect_connection(inner: Arc<Inner>, peer_id: &str, connection_id: &str) {
    let removed = {
        let mut connections = inner.connections.write();
        if connections.get(peer_id).map(|entry| entry.id.as_str()) != Some(connection_id) {
            false
        } else {
            connections.remove(peer_id).is_some()
        }
    };
    if !removed {
        inner.log(
            "debug",
            format!("Ignored teardown of an older connection to {peer_id} ({connection_id})"),
        );
        return;
    }
    inner.outgoing_requests.write().remove(peer_id);
    {
        let mut peers = inner.peers.write();
        if let Some(peer) = peers.get_mut(peer_id) {
            peer.request_pending = false;
            reset_peer_presence(peer);
        }
    }
    {
        let mut runtime = inner.network.write();
        runtime.reconnects = runtime.reconnects.saturating_add(1);
    }
    inner.log(
        "info",
        format!("Disconnected from {peer_id} ({connection_id})"),
    );
    inner.emit_state();

    let should_retry = {
        let peers = inner.peers.read();
        peers
            .get(peer_id)
            .map(|peer| {
                peer.transport != TransportKind::Relay
                    && (peer.friend || peer.source == PeerSource::Manual)
            })
            .unwrap_or(false)
    };
    if should_retry && !inner.shutting_down.load(Ordering::Relaxed) {
        let retry_inner = inner.clone();
        let retry_peer = peer_id.to_string();
        tauri::async_runtime::spawn(async move {
            for attempt in 0..4u64 {
                tokio::time::sleep(Duration::from_secs(1 << attempt)).await;
                if retry_inner.connections.read().contains_key(&retry_peer) {
                    return;
                }
                if connect_peer(retry_inner.clone(), &retry_peer).await.is_ok() {
                    retry_inner.log("info", format!("Reconnected to {retry_peer}"));
                    return;
                }
            }
        });
    }
}

pub async fn send_to(inner: &Arc<Inner>, peer_id: &str, message: Msg) -> bool {
    let sender = inner
        .connections
        .read()
        .get(peer_id)
        .map(|connection| connection.tx.clone());
    if let Some(sender) = sender {
        sender.send(message).is_ok()
    } else {
        false
    }
}

pub fn send_to_sync(inner: &Arc<Inner>, peer_id: &str, message: Msg) -> bool {
    let sender = inner
        .connections
        .read()
        .get(peer_id)
        .map(|connection| connection.tx.clone());
    if let Some(sender) = sender {
        sender.send(message).is_ok()
    } else {
        false
    }
}

fn resend_pending_chat(inner: &Arc<Inner>) {
    let me = inner.identity.read().model.peer_id.clone();
    let rooms: Vec<Room> = inner
        .rooms
        .read()
        .values()
        .filter(|room| room.host_id != me)
        .cloned()
        .collect();
    let messages = inner.messages.read();
    for room in &rooms {
        let pending: Vec<ChatMessage> = messages
            .get(&room.id)
            .map(|list| {
                list.iter()
                    .filter(|message| message.pending)
                    .cloned()
                    .collect()
            })
            .unwrap_or_default();
        for message in pending {
            send_to_sync(inner, &room.host_id, Msg::Chat { message });
        }
        send_to_sync(
            inner,
            &room.host_id,
            Msg::RoomSync {
                room_id: room.id.clone(),
            },
        );
    }
}

pub fn broadcast_room(inner: &Arc<Inner>, room_id: &str, message: Msg) {
    let me = inner.identity.read().model.peer_id.clone();
    let targets: Vec<String> = inner
        .rooms
        .read()
        .get(room_id)
        .map(|room| {
            room.participants
                .iter()
                .map(|participant| participant.peer_id.clone())
                .filter(|peer_id| peer_id != &me)
                .collect()
        })
        .unwrap_or_default();
    for peer_id in targets {
        send_to_sync(inner, &peer_id, message.clone());
    }
}

async fn handle_message(inner: Arc<Inner>, peer_id: String, message: Msg) -> Result<(), String> {
    let original = message.clone();
    match message {
        Msg::Ping { nonce, at } => {
            send_to(&inner, &peer_id, Msg::Pong { nonce, at }).await;
        }
        Msg::Pong { nonce, .. } => {
            let mut stats = inner.peer_stats.lock();
            let entry = stats.entry(peer_id.clone()).or_default();
            entry.record_pong(nonce);
            let rtt = entry.last_rtt;
            let jitter = entry.jitter;
            let loss = entry.loss_percent;
            drop(stats);
            if let Some(peer) = inner.peers.write().get_mut(&peer_id) {
                peer.rtt_ms = rtt;
                peer.jitter_ms = jitter;
                peer.loss_percent = loss;
                peer.quality = quality_for(rtt, loss);
                peer.last_seen = now();
            }
        }
        Msg::Profile {
            username,
            device_name,
            avatar_color,
            avatar_data,
            room_code,
        } => {
            let avatar_data = crate::avatar::validated_peer_data(avatar_data);
            if let Some(peer) = inner.peers.write().get_mut(&peer_id) {
                if !username.trim().is_empty() {
                    peer.username = username.clone();
                }
                peer.device_name = device_name;
                peer.avatar_color = avatar_color.clone();
                peer.avatar_data = avatar_data.clone();
                peer.room_code = room_code;
            }
            let friend_updated = {
                let mut friends = inner.friends.write();
                let mut updated = false;
                if let Some(friend) = friends.iter_mut().find(|friend| friend.peer_id == peer_id) {
                    friend.username = username.clone();
                    friend.avatar_color = avatar_color.clone();
                    friend.avatar_data = avatar_data.clone();
                    friend.last_seen = now();
                    updated = true;
                }
                updated
            };
            if friend_updated {
                inner.persist_friends();
            }
            let me = inner.identity.read().model.peer_id.clone();
            let hosted: Vec<String> = {
                let mut rooms = inner.rooms.write();
                let mut hosted = Vec::new();
                for room in rooms.values_mut() {
                    if let Some(participant) = room
                        .participants
                        .iter_mut()
                        .find(|participant| participant.peer_id == peer_id)
                    {
                        participant.username = username.clone();
                        participant.avatar_color = avatar_color.clone();
                        participant.avatar_data = avatar_data.clone();
                        if room.host_id == me {
                            hosted.push(room.id.clone());
                        }
                    }
                }
                hosted
            };
            for room_id in hosted {
                crate::room::broadcast_state(&inner, &room_id);
            }
            inner.emit_state();
        }
        Msg::RoomJoin {
            request_id,
            code,
            token,
            password,
            username,
            device_name,
            avatar_color,
            avatar_data,
        } => {
            crate::room::handle_join_request(
                inner,
                peer_id,
                request_id,
                code,
                token,
                password,
                username,
                device_name,
                avatar_color,
                avatar_data,
            )
            .await?;
        }
        Msg::RoomJoinPending {
            request_id,
            room_name,
        } => {
            inner.toast(
                "Waiting for approval",
                &format!("The host of {room_name} has your request"),
                "info",
            );
            if let Some(waiter) = inner.join_waiters.lock().remove(&request_id) {
                let _ = waiter.send(original);
            }
        }
        Msg::RoomJoinResult {
            request_id,
            accepted,
            reason,
            room,
            messages,
        } => {
            if accepted {
                if let Some(room) = room {
                    let room_id = room.id.clone();
                    inner.rooms.write().insert(room_id.clone(), room);
                    *inner.active_room.write() = Some(room_id.clone());
                    if !messages.is_empty() {
                        inner.messages.write().insert(room_id.clone(), messages);
                    }
                    inner.add_activity("room", "Joined a watch room", None, None);
                    inner.emit_state();
                    inner.emit_messages(&room_id);
                }
            } else {
                inner.toast(
                    "Could not join the room",
                    reason.as_deref().unwrap_or("The host declined the request"),
                    "danger",
                );
            }
            if let Some(waiter) = inner.join_waiters.lock().remove(&request_id) {
                let _ = waiter.send(original);
            }
        }
        Msg::RoomState { room, messages } => {
            let room_id = room.id.clone();
            let host = room.host_id.clone();
            let me = inner.identity.read().model.peer_id.clone();
            if host == me {
                return Ok(());
            }
            let was_new = !inner.rooms.read().contains_key(&room_id);
            inner.rooms.write().insert(room_id.clone(), room);
            *inner.active_room.write() = Some(room_id.clone());
            if !messages.is_empty() {
                inner.messages.write().insert(room_id.clone(), messages);
                inner.emit_messages(&room_id);
            }
            if was_new {
                inner.add_activity("room", "Joined a watch room", None, None);
            }
            inner.emit_state();
        }
        Msg::RoomSync { room_id } => {
            crate::room::handle_sync_request(inner, &room_id, &peer_id);
        }
        Msg::Ready { room_id, ready } => {
            crate::room::handle_ready(inner, &room_id, &peer_id, ready);
        }
        Msg::RoomLeave { room_id } => {
            crate::room::handle_leave(inner, &room_id, &peer_id);
        }
        Msg::RoomClosed { room_id } => {
            crate::room::handle_closed(inner, &room_id);
        }
        Msg::Chat { message } => {
            crate::room::handle_chat(inner, message);
        }
        Msg::ChatAck {
            room_id,
            seq,
            message_id,
        } => {
            let mut messages = inner.messages.write();
            if let Some(list) = messages.get_mut(&room_id) {
                if let Some(entry) = list.iter_mut().find(|entry| entry.id == message_id) {
                    entry.seq = seq;
                    entry.pending = false;
                }
                crate::room::sort_messages(list);
            }
            drop(messages);
            inner.emit_messages(&room_id);
        }
        Msg::ChatEdit {
            room_id,
            message_id,
            text,
            edited_at,
        } => {
            crate::room::apply_edit(&inner, &room_id, &message_id, &text, &edited_at);
        }
        Msg::ChatDelete {
            room_id,
            message_id,
        } => {
            crate::room::apply_delete(&inner, &room_id, &message_id);
        }
        Msg::ChatReaction {
            room_id,
            message_id,
            emoji,
            peer_id,
            active,
        } => {
            crate::room::apply_reaction(&inner, &room_id, &message_id, &emoji, &peer_id, active);
        }
        Msg::Typing { .. } => {}
        Msg::Playback {
            room_id,
            action,
            position_ms,
            rate,
            seq,
            control_peer_id,
            at,
        } => {
            crate::room::handle_playback(
                inner,
                &room_id,
                &peer_id,
                &action,
                position_ms,
                rate,
                seq,
                &control_peer_id,
                &at,
            );
        }
        Msg::Position {
            room_id,
            position_ms,
        } => {
            crate::room::handle_position(inner, &room_id, &peer_id, position_ms);
        }
        Msg::FriendRequest { mut request } => {
            request.avatar_data = crate::avatar::validated_peer_data(request.avatar_data);
            if request.peer_id != peer_id {
                inner.log(
                    "warn",
                    "Ignored a friend request whose identity did not match its connection",
                );
                return Ok(());
            }
            let blocked = inner
                .peers
                .read()
                .get(&peer_id)
                .map(|peer| peer.blocked)
                .unwrap_or(false);
            if blocked {
                return Ok(());
            }
            if let Some(peer) = inner.peers.write().get_mut(&peer_id) {
                peer.username = request.username.clone();
                peer.device_name = request.device_name.clone();
                peer.avatar_color = request.avatar_color.clone();
                peer.avatar_data = request.avatar_data.clone();
            }
            let already_friend = inner
                .friends
                .read()
                .iter()
                .any(|friend| friend.peer_id == peer_id && !friend.blocked);
            if already_friend {
                send_to_sync(
                    &inner,
                    &peer_id,
                    Msg::FriendResponse {
                        request_id: request.id,
                        accept: true,
                    },
                );
                return Ok(());
            }
            inner.log("info", format!("Friend request from {}", request.username));
            {
                let mut pending = inner.pending_invites.write();
                if let Some(existing) = pending
                    .iter_mut()
                    .find(|entry| entry.peer_id == request.peer_id)
                {
                    *existing = request.clone();
                } else {
                    pending.push(request.clone());
                }
            }
            inner.add_activity(
                "friend",
                &format!("Friend request from {}", request.username),
                Some(request.device_name.clone()),
                Some(request.username.clone()),
            );
            inner.toast(
                "Friend request",
                &format!("{} wants to connect with you", request.username),
                "info",
            );
            inner.emit_state();
        }
        Msg::FriendResponse { request_id, accept } => {
            let expected = inner.outgoing_requests.read().get(&peer_id).cloned();
            if expected.as_deref() != Some(request_id.as_str()) {
                inner.log("warn", "Ignored an unsolicited friend response");
                return Ok(());
            }
            inner.outgoing_requests.write().remove(&peer_id);
            if let Some(peer) = inner.peers.write().get_mut(&peer_id) {
                peer.request_pending = false;
            }
            if accept {
                if let Some(peer) = inner.peers.read().get(&peer_id).cloned() {
                    crate::commands::ensure_friend(&inner, &peer);
                }
                inner.toast(
                    "Friend request accepted",
                    "You can now invite each other",
                    "success",
                );
            } else {
                inner.toast(
                    "Friend request declined",
                    "The request was not accepted",
                    "info",
                );
            }
            inner.emit_state();
        }
        Msg::Invite {
            room_id,
            room_name,
            code,
            token,
            address,
            port,
            host_name,
        } => {
            inner.add_activity(
                "room",
                &format!("Invitation to {room_name}"),
                Some(format!("Room code {code}")),
                Some(host_name.clone()),
            );
            inner.toast(
                &format!("{host_name} invited you to {room_name}"),
                &format!("Join with code {code} or open the invitation link"),
                "info",
            );
            inner.log(
                "info",
                format!(
                    "Invitation to room {room_id} at {address}:{port} (token length {})",
                    token.len()
                ),
            );
            inner.emit_state();
        }
        Msg::TransferOffer { .. }
        | Msg::TransferAccept { .. }
        | Msg::TransferReject { .. }
        | Msg::TransferPause { .. }
        | Msg::TransferChunk { .. }
        | Msg::TransferDone { .. }
        | Msg::TransferVerified { .. }
        | Msg::TransferCancel { .. } => {
            crate::transfer::handle(inner, peer_id, message).await?;
        }
        Msg::MediaRead { .. } | Msg::MediaChunk { .. } | Msg::MediaError { .. } => {
            crate::remote_media::handle(inner, peer_id, message).await?;
        }
    }
    Ok(())
}

async fn heartbeat_loop(inner: Arc<Inner>) {
    let mut nonce = rand::thread_rng().next_u64();
    let mut metrics_tick = 0u8;
    loop {
        let interval = inner
            .settings
            .read()
            .network
            .heartbeat_ms
            .clamp(500, 30_000);
        tokio::time::sleep(Duration::from_millis(interval)).await;
        if inner.shutting_down.load(Ordering::Relaxed) {
            return;
        }
        let peers: Vec<String> = inner.connections.read().keys().cloned().collect();
        if peers.is_empty() {
            continue;
        }
        for peer_id in peers {
            nonce = nonce.wrapping_add(1);
            let unresponsive = {
                let mut stats = inner.peer_stats.lock();
                let entry = stats.entry(peer_id.clone()).or_default();
                entry.record_ping(nonce);
                entry.is_unresponsive(Duration::from_millis(interval.saturating_mul(4)))
            };
            if unresponsive {
                inner.log("warn", format!("Connection to {peer_id} timed out"));
                handle_disconnect(inner.clone(), peer_id);
                continue;
            }
            let sent = send_to(
                &inner,
                &peer_id,
                Msg::Ping {
                    nonce,
                    at: chrono::Utc::now().timestamp_millis(),
                },
            )
            .await;
            if !sent {
                handle_disconnect(inner.clone(), peer_id);
                continue;
            }
            let loss = inner
                .peer_stats
                .lock()
                .get(&peer_id)
                .and_then(|stats| stats.loss_percent);
            if let Some(peer) = inner.peers.write().get_mut(&peer_id) {
                peer.loss_percent = loss;
                peer.quality = quality_for(peer.rtt_ms, loss);
            }
        }
        metrics_tick = metrics_tick.wrapping_add(1);
        if metrics_tick % 5 == 0 {
            inner.emit_state();
        }
    }
}

pub fn add_manual(inner: &Arc<Inner>, address: &str) -> Result<(), String> {
    let (host, port) = parse_address(address)?;
    let key = format!("{host}:{port}");
    let peer_id = format!(
        "manual_{}",
        hex::encode(&Sha256::digest(key.as_bytes())[..8])
    );
    {
        let mut peers = inner.peers.write();
        let entry = peers
            .entry(peer_id.clone())
            .or_insert_with(|| Peer::placeholder(&peer_id, &host, port, PeerSource::Manual));
        entry.address = host;
        entry.port = port;
        entry.source = PeerSource::Manual;
    }

    {
        let mut settings = inner.settings.write();
        if !settings
            .network
            .manual_peers
            .iter()
            .any(|entry| entry == address)
        {
            settings.network.manual_peers.push(address.to_string());
        }
    }
    inner.persist_settings();
    inner.emit_state();
    Ok(())
}

pub fn remove_manual(inner: &Arc<Inner>, address: &str) {
    let Ok((host, port)) = parse_address(address) else {
        return;
    };
    let key = format!("{host}:{port}");
    inner.settings.write().network.manual_peers.retain(|entry| {
        parse_address(entry)
            .map(|(saved_host, saved_port)| format!("{saved_host}:{saved_port}") != key)
            .unwrap_or(true)
    });
    inner.persist_settings();
    let placeholder = format!(
        "manual_{}",
        hex::encode(&Sha256::digest(key.as_bytes())[..8])
    );
    let targets: Vec<String> = inner
        .peers
        .read()
        .values()
        .filter(|peer| {
            !peer.friend
                && (peer.id == placeholder
                    || (peer.source == PeerSource::Manual
                        && peer.address == host
                        && peer.port == port))
        })
        .map(|peer| peer.id.clone())
        .collect();
    for peer_id in targets {
        inner.connections.write().remove(&peer_id);
        inner.outgoing_requests.write().remove(&peer_id);
        inner.peers.write().remove(&peer_id);
    }
    inner.emit_state();
}

pub fn parse_address(value: &str) -> Result<(String, u16), String> {
    let value = value.trim();
    if value.is_empty() {
        return Err("Enter an address".into());
    }
    if let Ok(socket) = value.parse::<SocketAddr>() {
        return Ok((socket.ip().to_string(), socket.port()));
    }
    if let Some((host, port)) = value.rsplit_once(':') {
        let host = host.trim_matches(['[', ']']);
        let port: u16 = port
            .parse()
            .map_err(|_| "That port is not valid".to_string())?;
        if host.is_empty() {
            return Err("That address is not valid".into());
        }
        return Ok((host.to_string(), port));
    }
    Ok((value.to_string(), 47830))
}
