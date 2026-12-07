use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use sha2::{Digest, Sha256};

use crate::model::*;
use crate::net;
use crate::protocol::Msg;
use crate::state::{now, Inner, TransferIo};

const CHUNK_SIZE: usize = 64 * 1024;

fn transfer_kind(kind: &str) -> TransferKind {
    match kind.to_lowercase().as_str() {
        "image" => TransferKind::Image,
        "video" | "media" => TransferKind::Media,
        _ => TransferKind::File,
    }
}

fn find_transfer(inner: &Inner, transfer_id: &str) -> Option<Transfer> {
    inner
        .transfers
        .read()
        .iter()
        .find(|transfer| transfer.id == transfer_id)
        .cloned()
}

fn update_transfer(inner: &Inner, transfer_id: &str, mutate: impl FnOnce(&mut Transfer)) {
    if let Some(transfer) = inner
        .transfers
        .write()
        .iter_mut()
        .find(|transfer| transfer.id == transfer_id)
    {
        mutate(transfer);
        transfer.updated_at = now();
    }
}

fn set_attachment(
    inner: &Inner,
    transfer_id: &str,
    state: AttachmentState,
    progress: f64,
    local_path: Option<String>,
) {
    let mut changed = false;
    {
        let mut all = inner.messages.write();
        for list in all.values_mut() {
            for message in list {
                for attachment in &mut message.attachments {
                    if attachment.transfer_id.as_deref() == Some(transfer_id) {
                        attachment.state = state;
                        attachment.progress = progress;
                        if local_path.is_some() {
                            attachment.local_path = local_path.clone();
                        }
                        changed = true;
                    }
                }
            }
        }
    }
    if changed {
        let rooms: Vec<String> = inner.messages.read().keys().cloned().collect();
        for room_id in rooms {
            inner.emit_messages(&room_id);
        }
        inner.emit_state();
    }
}

pub async fn handle(inner: Arc<Inner>, peer_id: String, message: Msg) -> Result<(), String> {
    match message {
        Msg::TransferOffer {
            transfer_id,
            room_id,
            message_id,
            attachment_id,
            file_name,
            size,
            kind,
        } => {
            if inner.is_blocked(&peer_id) {
                let _ = net::send_to(
                    &inner,
                    &peer_id,
                    Msg::TransferReject {
                        transfer_id: transfer_id.clone(),
                    },
                )
                .await;
                return Ok(());
            }
            if !inner.settings.read().network.allow_incoming_transfers {
                let _ = net::send_to(
                    &inner,
                    &peer_id,
                    Msg::TransferReject {
                        transfer_id: transfer_id.clone(),
                    },
                )
                .await;
                inner.toast(
                    "File offer declined",
                    "Incoming file offers are disabled in Privacy settings",
                    "info",
                );
                return Ok(());
            }
            if let Some(existing) = find_transfer(&inner, &transfer_id) {
                if existing.state == TransferState::Failed
                    || existing.state == TransferState::Cancelled
                {
                    update_transfer(&inner, &transfer_id, |transfer| {
                        transfer.state = TransferState::AwaitingApproval;
                        transfer.transferred_bytes = 0;
                        transfer.speed_bps = 0.0;
                        transfer.error = None;
                        transfer.hash = None;
                        transfer.verified = false;
                        transfer.destination = None;
                    });
                    set_attachment(&inner, &transfer_id, AttachmentState::Pending, 0.0, None);
                    inner.emit_state();
                } else {
                    return Ok(());
                }
            }
            let peer = inner.peers.read().get(&peer_id).cloned();
            let transfer = Transfer {
                id: transfer_id.clone(),
                direction: TransferDirection::Incoming,
                peer_id: peer_id.clone(),
                peer_name: peer
                    .as_ref()
                    .map(|peer| peer.username.clone())
                    .unwrap_or_else(|| "Room".into()),
                file_name: file_name.clone(),
                size_bytes: size,
                transferred_bytes: 0,
                speed_bps: 0.0,
                state: TransferState::AwaitingApproval,
                hash: None,
                verified: false,
                destination: None,
                error: None,
                created_at: now(),
                updated_at: now(),
                kind: transfer_kind(&kind),
            };
            {
                let mut transfers = inner.transfers.write();
                if let Some(slot) = transfers.iter_mut().find(|entry| entry.id == transfer_id) {
                    *slot = transfer.clone();
                } else {
                    transfers.push(transfer.clone());
                }
            }
            {
                let mut all = inner.messages.write();
                if let Some(list) = all.get_mut(&room_id) {
                    if let Some(message) = list.iter_mut().find(|entry| entry.id == message_id) {
                        if let Some(attachment) = message
                            .attachments
                            .iter_mut()
                            .find(|entry| entry.id == attachment_id)
                        {
                            attachment.transfer_id = Some(transfer_id.clone());
                            attachment.state = AttachmentState::Pending;
                            attachment.progress = 0.0;
                        }
                    }
                }
            }
            inner.emit_messages(&room_id);
            inner.emit_state();
            inner.toast(
                "Incoming file",
                &format!("{} wants to send {file_name}", transfer.peer_name),
                "info",
            );
        }
        Msg::TransferAccept {
            transfer_id,
            offset,
        } => {
            let Some(transfer) = find_transfer(&inner, &transfer_id) else {
                return Ok(());
            };
            if transfer.direction != TransferDirection::Outgoing {
                return Ok(());
            }
            update_transfer(&inner, &transfer_id, |transfer| {
                transfer.state = TransferState::Active;
                transfer.transferred_bytes = offset.min(transfer.size_bytes);
                transfer.error = None;
            });
            inner.emit_state();
            let send_inner = inner.clone();
            tauri::async_runtime::spawn(async move {
                if let Err(error) =
                    send_file(send_inner.clone(), &transfer_id, &peer_id, offset).await
                {
                    update_transfer(&send_inner, &transfer_id, |transfer| {
                        transfer.state = TransferState::Failed;
                        transfer.error = Some(error.clone());
                    });
                    let _ = net::send_to(
                        &send_inner,
                        &peer_id,
                        Msg::TransferCancel {
                            transfer_id: transfer_id.clone(),
                        },
                    )
                    .await;
                    send_inner.log("warn", format!("Transfer failed: {error}"));
                    send_inner.emit_state();
                }
            });
        }
        Msg::TransferReject { transfer_id } => {
            let incoming = find_transfer(&inner, &transfer_id)
                .map(|transfer| transfer.direction == TransferDirection::Incoming)
                .unwrap_or(false);
            update_transfer(&inner, &transfer_id, |transfer| {
                transfer.state = TransferState::Cancelled;
                transfer.speed_bps = 0.0;
            });
            if incoming {
                inner.transfer_io.lock().remove(&transfer_id);
            }
            set_attachment(&inner, &transfer_id, AttachmentState::Cancelled, 0.0, None);
            inner.emit_state();
        }
        Msg::TransferPause {
            transfer_id,
            paused,
        } => {
            update_transfer(&inner, &transfer_id, |transfer| {
                if paused {
                    transfer.state = TransferState::Paused;
                } else if transfer.state == TransferState::Paused {
                    transfer.state = TransferState::Active;
                }
                transfer.speed_bps = 0.0;
            });
            inner.emit_state();
        }
        Msg::TransferChunk {
            transfer_id,
            offset,
            data,
        } => {
            receive_chunk(&inner, &transfer_id, offset, &data)?;
        }
        Msg::TransferDone { transfer_id, hash } => {
            finish_incoming(&inner, &transfer_id, &hash)?;
        }
        Msg::TransferVerified {
            transfer_id,
            verified,
            hash,
        } => {
            let outgoing = find_transfer(&inner, &transfer_id)
                .map(|transfer| transfer.direction == TransferDirection::Outgoing)
                .unwrap_or(false);
            if !outgoing {
                return Ok(());
            }
            update_transfer(&inner, &transfer_id, |transfer| {
                transfer.verified = verified;
                transfer.hash = Some(hash);
                transfer.speed_bps = 0.0;
                if verified {
                    transfer.state = TransferState::Completed;
                    transfer.error = None;
                } else {
                    transfer.state = TransferState::Failed;
                    transfer.error = Some("The receiver reported a hash mismatch".into());
                }
            });
            set_attachment(
                &inner,
                &transfer_id,
                if verified {
                    AttachmentState::Ready
                } else {
                    AttachmentState::Failed
                },
                if verified { 100.0 } else { 0.0 },
                None,
            );
            inner.emit_state();
        }
        Msg::TransferCancel { transfer_id } => {
            let incoming = find_transfer(&inner, &transfer_id)
                .map(|transfer| transfer.direction == TransferDirection::Incoming)
                .unwrap_or(false);
            update_transfer(&inner, &transfer_id, |transfer| {
                transfer.state = TransferState::Cancelled;
                transfer.speed_bps = 0.0;
            });
            if incoming {
                inner.transfer_io.lock().remove(&transfer_id);
            }
            set_attachment(&inner, &transfer_id, AttachmentState::Cancelled, 0.0, None);
            inner.emit_state();
        }
        _ => {}
    }
    Ok(())
}

async fn send_file(
    inner: Arc<Inner>,
    transfer_id: &str,
    peer_id: &str,
    offset: u64,
) -> Result<(), String> {
    let path = match inner.transfer_io.lock().get(transfer_id) {
        Some(TransferIo::Outgoing { path, .. }) => path.clone(),
        _ => return Err("The source file is no longer available".into()),
    };
    let hash = tokio::task::spawn_blocking({
        let path = path.clone();
        move || crate::crypto::sha256_file(&path)
    })
    .await
    .map_err(|_| "Could not hash the file".to_string())??;

    let mut file =
        std::fs::File::open(&path).map_err(|error| format!("Could not open file: {error}"))?;
    if offset > 0 {
        file.seek(SeekFrom::Start(offset))
            .map_err(|error| format!("Could not resume file: {error}"))?;
    }
    let mut position = offset;
    let mut last_emit = Instant::now();
    let mut last_bytes = offset;
    let mut last_tick = Instant::now();
    let mut buffer = vec![0u8; CHUNK_SIZE];

    loop {
        let state = find_transfer(&inner, transfer_id)
            .map(|transfer| transfer.state)
            .unwrap_or(TransferState::Cancelled);
        if state == TransferState::Cancelled || state == TransferState::Failed {
            return Ok(());
        }
        if state == TransferState::Paused {
            tokio::time::sleep(Duration::from_millis(200)).await;
            continue;
        }
        let read = file
            .read(&mut buffer)
            .map_err(|error| format!("Could not read file: {error}"))?;
        if read == 0 {
            break;
        }
        let chunk = STANDARD.encode(&buffer[..read]);
        let sent = net::send_to(
            &inner,
            peer_id,
            Msg::TransferChunk {
                transfer_id: transfer_id.to_string(),
                offset: position,
                data: chunk,
            },
        )
        .await;
        if !sent {
            return Err("The peer disconnected during the transfer".into());
        }
        position += read as u64;
        let elapsed = last_tick.elapsed().as_secs_f64();
        let speed = if elapsed > 0.0 {
            (position.saturating_sub(last_bytes)) as f64 / elapsed
        } else {
            0.0
        };
        if last_emit.elapsed() >= Duration::from_millis(250) {
            last_emit = Instant::now();
            last_tick = Instant::now();
            last_bytes = position;
            update_transfer(&inner, transfer_id, |transfer| {
                transfer.transferred_bytes = position;
                transfer.speed_bps = speed;
            });
            set_attachment(
                &inner,
                transfer_id,
                AttachmentState::Uploading,
                if find_transfer(&inner, transfer_id)
                    .map(|transfer| transfer.size_bytes)
                    .unwrap_or(0)
                    > 0
                {
                    (position as f64
                        / find_transfer(&inner, transfer_id)
                            .map(|transfer| transfer.size_bytes)
                            .unwrap_or(1) as f64)
                        * 100.0
                } else {
                    0.0
                },
                None,
            );
            inner.emit_state();
        }
        tokio::time::sleep(Duration::from_millis(4)).await;
    }

    net::send_to(
        &inner,
        peer_id,
        Msg::TransferDone {
            transfer_id: transfer_id.to_string(),
            hash: hash.clone(),
        },
    )
    .await;
    update_transfer(&inner, transfer_id, |transfer| {
        transfer.transferred_bytes = transfer.size_bytes;
        transfer.speed_bps = 0.0;
        transfer.state = TransferState::Completed;
        transfer.verified = false;
        transfer.hash = Some(hash);
    });
    set_attachment(&inner, transfer_id, AttachmentState::Ready, 100.0, None);
    inner.emit_state();
    Ok(())
}

fn receive_chunk(
    inner: &Arc<Inner>,
    transfer_id: &str,
    _offset: u64,
    data: &str,
) -> Result<(), String> {
    let bytes = STANDARD
        .decode(data)
        .map_err(|_| "The sender sent an invalid chunk".to_string())?;
    let previous =
        find_transfer(inner, transfer_id).ok_or_else(|| "Unknown transfer".to_string())?;
    if previous.state == TransferState::Cancelled || previous.state == TransferState::Failed {
        return Ok(());
    }
    let (speed, should_emit) = {
        let mut timing = inner.transfer_timing.lock();
        let entry = timing
            .entry(transfer_id.to_string())
            .or_insert((Instant::now(), previous.transferred_bytes));
        let elapsed = entry.0.elapsed().as_secs_f64();
        let total = previous.transferred_bytes + bytes.len() as u64;
        if elapsed >= 0.25 {
            let speed = total.saturating_sub(entry.1) as f64 / elapsed;
            entry.0 = Instant::now();
            entry.1 = total;
            (speed, true)
        } else {
            (previous.speed_bps, false)
        }
    };
    let mut io = inner.transfer_io.lock();
    let Some(TransferIo::Incoming {
        file, hasher, path, ..
    }) = io.get_mut(transfer_id)
    else {
        return Err("The transfer destination is not ready".into());
    };
    file.write_all(&bytes)
        .map_err(|error| format!("Could not write file: {error}"))?;
    hasher.update(&bytes);
    let destination = path.to_string_lossy().to_string();
    drop(io);

    update_transfer(inner, transfer_id, |transfer| {
        transfer.transferred_bytes = transfer
            .transferred_bytes
            .saturating_add(bytes.len() as u64);
        transfer.speed_bps = speed;
        transfer.state = TransferState::Active;
        transfer.destination = Some(destination.clone());
    });
    if should_emit {
        let transfer = find_transfer(inner, transfer_id);
        if let Some(transfer) = transfer {
            let progress = if transfer.size_bytes > 0 {
                (transfer.transferred_bytes as f64 / transfer.size_bytes as f64) * 100.0
            } else {
                0.0
            };
            set_attachment(
                inner,
                transfer_id,
                AttachmentState::Uploading,
                progress,
                Some(destination),
            );
            inner.emit_state();
        }
    }
    Ok(())
}

fn finish_incoming(inner: &Arc<Inner>, transfer_id: &str, hash: &str) -> Result<(), String> {
    let transfer =
        find_transfer(inner, transfer_id).ok_or_else(|| "Unknown transfer".to_string())?;
    let io = inner.transfer_io.lock().remove(transfer_id);
    let (path, actual, expected) = match io {
        Some(TransferIo::Incoming {
            path,
            hasher,
            expected,
            ..
        }) => (
            path,
            format!("sha256:{}", hex::encode(hasher.finalize())),
            expected,
        ),
        _ => {
            update_transfer(inner, transfer_id, |transfer| {
                transfer.state = TransferState::Failed;
                transfer.error = Some("The download was interrupted".into());
            });
            inner.emit_state();
            return Ok(());
        }
    };
    let size_ok = std::fs::metadata(&path)
        .map(|meta| meta.len() == expected)
        .unwrap_or(false);
    let verified = actual == hash && size_ok;
    let destination = path.to_string_lossy().to_string();
    update_transfer(inner, transfer_id, |transfer| {
        transfer.transferred_bytes = transfer.size_bytes;
        transfer.speed_bps = 0.0;
        transfer.verified = verified;
        transfer.hash = Some(actual.clone());
        transfer.destination = Some(destination.clone());
        if verified {
            transfer.state = TransferState::Completed;
            transfer.error = None;
        } else {
            transfer.state = TransferState::Failed;
            transfer.error = Some(if !size_ok {
                "The file size did not match".into()
            } else {
                "The file hash did not match".into()
            });
        }
    });
    if verified {
        set_attachment(
            inner,
            transfer_id,
            AttachmentState::Ready,
            100.0,
            Some(destination),
        );
        inner.toast(
            "Transfer complete",
            &format!("{} was verified", transfer.file_name),
            "success",
        );
        inner.add_activity(
            "transfer",
            &format!("Received {}", transfer.file_name),
            Some(format!("{} verified", format_bytes(transfer.size_bytes))),
            Some(transfer.peer_name.clone()),
        );
    } else {
        set_attachment(inner, transfer_id, AttachmentState::Failed, 100.0, None);
        inner.toast(
            "Transfer failed",
            "The received file did not match its hash",
            "danger",
        );
    }
    let _ = net::send_to_sync(
        inner,
        &transfer.peer_id,
        Msg::TransferVerified {
            transfer_id: transfer_id.to_string(),
            verified,
            hash: actual.clone(),
        },
    );
    inner.emit_state();
    Ok(())
}

fn format_bytes(bytes: u64) -> String {
    const UNITS: [&str; 4] = ["B", "KB", "MB", "GB"];
    let mut value = bytes as f64;
    let mut unit = 0;
    while value >= 1024.0 && unit < UNITS.len() - 1 {
        value /= 1024.0;
        unit += 1;
    }
    format!("{value:.1} {}", UNITS[unit])
}

pub fn respond(
    inner: &Arc<Inner>,
    transfer_id: &str,
    accept: bool,
    destination: Option<String>,
) -> Result<(), String> {
    let transfer = find_transfer(inner, transfer_id)
        .ok_or_else(|| "That transfer is no longer available".to_string())?;
    if transfer.direction == TransferDirection::Outgoing {
        if !accept {
            update_transfer(inner, transfer_id, |transfer| {
                transfer.state = TransferState::Cancelled;
            });
            inner.emit_state();
        }
        return Ok(());
    }
    if !accept {
        update_transfer(inner, transfer_id, |transfer| {
            transfer.state = TransferState::Cancelled;
            transfer.speed_bps = 0.0;
        });
        inner.transfer_io.lock().remove(transfer_id);
        set_attachment(inner, transfer_id, AttachmentState::Cancelled, 0.0, None);
        let _ = net::send_to_sync(
            inner,
            &transfer.peer_id,
            Msg::TransferReject {
                transfer_id: transfer_id.to_string(),
            },
        );
        inner.emit_state();
        return Ok(());
    }

    let path = destination_path(inner, &transfer, destination)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|error| format!("Could not create the destination folder: {error}"))?;
    }
    let existing = std::fs::metadata(&path).map(|meta| meta.len()).unwrap_or(0);
    let offset = existing.min(transfer.size_bytes);
    let mut hasher = Sha256::new();
    let mut file = if offset > 0 {
        let mut source = std::fs::File::open(&path)
            .map_err(|error| format!("Could not resume the file: {error}"))?;
        let mut buffer = vec![0u8; CHUNK_SIZE];
        let mut read_total = 0u64;
        while read_total < offset {
            let read = source
                .read(&mut buffer)
                .map_err(|error| format!("Could not read the partial file: {error}"))?;
            if read == 0 {
                break;
            }
            hasher.update(&buffer[..read]);
            read_total += read as u64;
        }
        std::fs::OpenOptions::new()
            .append(true)
            .open(&path)
            .map_err(|error| format!("Could not open the destination: {error}"))?
    } else {
        std::fs::File::create(&path)
            .map_err(|error| format!("Could not create the destination: {error}"))?
    };
    file.flush().ok();

    inner.transfer_io.lock().insert(
        transfer_id.to_string(),
        TransferIo::Incoming {
            file,
            path: path.clone(),
            hasher,
            expected: transfer.size_bytes,
        },
    );
    update_transfer(inner, transfer_id, |transfer| {
        transfer.state = TransferState::Active;
        transfer.transferred_bytes = offset;
        transfer.destination = Some(path.to_string_lossy().to_string());
        transfer.error = None;
        transfer.speed_bps = 0.0;
    });
    net::send_to_sync(
        inner,
        &transfer.peer_id,
        Msg::TransferAccept {
            transfer_id: transfer_id.to_string(),
            offset,
        },
    );
    set_attachment(
        inner,
        transfer_id,
        AttachmentState::Uploading,
        if transfer.size_bytes > 0 {
            (offset as f64 / transfer.size_bytes as f64) * 100.0
        } else {
            0.0
        },
        Some(path.to_string_lossy().to_string()),
    );
    inner.emit_state();
    Ok(())
}

fn destination_path(
    inner: &Inner,
    transfer: &Transfer,
    requested: Option<String>,
) -> Result<PathBuf, String> {
    let requested = requested
        .filter(|value| !value.trim().is_empty())
        .map(PathBuf::from);
    let mut path = match requested {
        Some(path) if path.is_dir() => {
            path.join(crate::media::sanitize_file_name(&transfer.file_name))
        }
        Some(path) => path,
        None => inner
            .download_dir()
            .join(crate::media::sanitize_file_name(&transfer.file_name)),
    };
    if path.extension().is_none() {
        if let Some(original) = Path::new(&transfer.file_name).extension() {
            path.set_extension(original);
        }
    }
    Ok(path)
}

pub fn pause(inner: &Arc<Inner>, transfer_id: &str, paused: bool) -> Result<(), String> {
    let transfer = find_transfer(inner, transfer_id)
        .ok_or_else(|| "That transfer is no longer available".to_string())?;
    update_transfer(inner, transfer_id, |transfer| {
        transfer.state = if paused {
            TransferState::Paused
        } else {
            TransferState::Active
        };
        transfer.speed_bps = 0.0;
    });
    if transfer.direction == TransferDirection::Incoming {
        net::send_to_sync(
            inner,
            &transfer.peer_id,
            Msg::TransferPause {
                transfer_id: transfer_id.to_string(),
                paused,
            },
        );
    }
    inner.emit_state();
    Ok(())
}

pub fn cancel(inner: &Arc<Inner>, transfer_id: &str) -> Result<(), String> {
    let transfer = find_transfer(inner, transfer_id)
        .ok_or_else(|| "That transfer is no longer available".to_string())?;
    update_transfer(inner, transfer_id, |transfer| {
        transfer.state = TransferState::Cancelled;
        transfer.speed_bps = 0.0;
    });
    if transfer.direction == TransferDirection::Incoming {
        inner.transfer_io.lock().remove(transfer_id);
    }
    net::send_to_sync(
        inner,
        &transfer.peer_id,
        Msg::TransferCancel {
            transfer_id: transfer_id.to_string(),
        },
    );
    set_attachment(inner, transfer_id, AttachmentState::Cancelled, 0.0, None);
    inner.emit_state();
    Ok(())
}

pub fn retry(inner: &Arc<Inner>, transfer_id: &str) -> Result<(), String> {
    let transfer = find_transfer(inner, transfer_id)
        .ok_or_else(|| "That transfer is no longer available".to_string())?;
    if transfer.direction == TransferDirection::Incoming {
        let destination = transfer.destination.clone();
        update_transfer(inner, transfer_id, |transfer| {
            transfer.state = TransferState::AwaitingApproval;
            transfer.error = None;
            transfer.speed_bps = 0.0;
        });
        respond(inner, transfer_id, true, destination)?;
    } else {
        let kind = match transfer.kind {
            TransferKind::Image => "image",
            TransferKind::Media => "media",
            TransferKind::File => "file",
        };
        update_transfer(inner, transfer_id, |transfer| {
            transfer.state = TransferState::Offered;
            transfer.transferred_bytes = 0;
            transfer.error = None;
            transfer.speed_bps = 0.0;
            transfer.verified = false;
            transfer.hash = None;
        });
        let sent = net::send_to_sync(
            inner,
            &transfer.peer_id,
            Msg::TransferOffer {
                transfer_id: transfer_id.to_string(),
                room_id: String::new(),
                message_id: String::new(),
                attachment_id: String::new(),
                file_name: transfer.file_name.clone(),
                size: transfer.size_bytes,
                kind: kind.to_string(),
            },
        );
        if !sent {
            update_transfer(inner, transfer_id, |transfer| {
                transfer.state = TransferState::Failed;
                transfer.error = Some("That peer is offline right now".into());
            });
            inner.emit_state();
            return Err("That peer is offline right now".into());
        }
    }
    inner.emit_state();
    Ok(())
}
