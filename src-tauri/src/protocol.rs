use std::io;

use serde::{Deserialize, Serialize};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};

use crate::crypto::Cipher;
use crate::model::{ChatMessage, FriendRequest, Room};

const MAX_FRAME: usize = 48 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "t", rename_all = "snake_case")]
pub enum Msg {
    Profile {
        username: String,
        device_name: String,
        avatar_color: String,
        #[serde(default)]
        avatar_data: Option<String>,
        #[serde(default)]
        room_code: Option<String>,
    },
    Ping {
        nonce: u64,
        at: i64,
    },
    Pong {
        nonce: u64,
        at: i64,
    },
    RoomJoin {
        request_id: String,
        code: String,
        #[serde(default)]
        token: Option<String>,
        #[serde(default)]
        password: Option<String>,
        username: String,
        device_name: String,
        avatar_color: String,
        #[serde(default)]
        avatar_data: Option<String>,
    },
    RoomJoinPending {
        request_id: String,
        room_name: String,
    },
    RoomJoinResult {
        request_id: String,
        accepted: bool,
        #[serde(default)]
        reason: Option<String>,
        #[serde(default)]
        room: Option<Room>,
        #[serde(default)]
        messages: Vec<ChatMessage>,
    },
    RoomState {
        room: Room,
        #[serde(default)]
        messages: Vec<ChatMessage>,
    },
    RoomSync {
        room_id: String,
    },
    Ready {
        room_id: String,
        ready: bool,
    },
    RoomLeave {
        room_id: String,
    },
    RoomClosed {
        room_id: String,
    },
    Chat {
        message: ChatMessage,
    },
    ChatAck {
        room_id: String,
        seq: u64,
        message_id: String,
    },
    ChatEdit {
        room_id: String,
        message_id: String,
        text: String,
        edited_at: String,
    },
    ChatDelete {
        room_id: String,
        message_id: String,
    },
    ChatReaction {
        room_id: String,
        message_id: String,
        emoji: String,
        peer_id: String,
        active: bool,
    },
    Typing {
        room_id: String,
        typing: bool,
    },
    Playback {
        room_id: String,
        action: String,
        #[serde(default)]
        position_ms: Option<i64>,
        #[serde(default)]
        rate: Option<f64>,
        seq: u64,
        control_peer_id: String,
        at: String,
    },
    Position {
        room_id: String,
        position_ms: i64,
    },
    FriendRequest {
        request: FriendRequest,
    },
    FriendResponse {
        request_id: String,
        accept: bool,
    },
    /// The other device asked not to be reconnected automatically. Older builds
    /// skip this message instead of dropping the connection.
    PresencePaused,
    Invite {
        room_id: String,
        room_name: String,
        code: String,
        token: String,
        address: String,
        port: u16,
        host_name: String,
    },
    TransferOffer {
        transfer_id: String,
        room_id: String,
        message_id: String,
        attachment_id: String,
        file_name: String,
        size: u64,
        kind: String,
    },
    TransferAccept {
        transfer_id: String,
        #[serde(default)]
        offset: u64,
    },
    TransferReject {
        transfer_id: String,
    },
    TransferPause {
        transfer_id: String,
        paused: bool,
    },
    TransferChunk {
        transfer_id: String,
        offset: u64,
        data: String,
    },
    TransferDone {
        transfer_id: String,
        hash: String,
    },
    TransferVerified {
        transfer_id: String,
        verified: bool,
        hash: String,
    },
    TransferCancel {
        transfer_id: String,
    },
    /// Random-access read of the room's current film on the host, for guests who
    /// do not have a local copy. The bytes stay inside the encrypted channel.
    MediaRead {
        request_id: String,
        room_id: String,
        offset: u64,
        length: u32,
    },
    MediaChunk {
        request_id: String,
        offset: u64,
        data: String,
        eof: bool,
    },
    MediaError {
        request_id: String,
        reason: String,
    },
}

pub async fn read_plain<R: AsyncRead + Unpin>(reader: &mut R, max: usize) -> io::Result<Vec<u8>> {
    let mut length = [0u8; 4];
    reader.read_exact(&mut length).await?;
    let length = u32::from_be_bytes(length) as usize;
    if length == 0 || length > max {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "frame too large",
        ));
    }
    let mut buffer = vec![0u8; length];
    reader.read_exact(&mut buffer).await?;
    Ok(buffer)
}

pub async fn write_plain<W: AsyncWrite + Unpin>(writer: &mut W, data: &[u8]) -> io::Result<()> {
    let length = (data.len() as u32).to_be_bytes();
    writer.write_all(&length).await?;
    writer.write_all(data).await?;
    writer.flush().await
}

pub async fn read_encrypted<R: AsyncRead + Unpin>(
    reader: &mut R,
    cipher: &mut Cipher,
) -> Result<Vec<u8>, String> {
    let bytes = read_plain(reader, MAX_FRAME)
        .await
        .map_err(|error| format!("connection closed: {error}"))?;
    cipher.open(&bytes)
}

pub async fn read_msg<R: AsyncRead + Unpin>(
    reader: &mut R,
    cipher: &mut Cipher,
) -> Result<Msg, String> {
    let bytes = read_encrypted(reader, cipher).await?;
    serde_json::from_slice(&bytes).map_err(|error| format!("invalid message: {error}"))
}

pub async fn write_msg<W: AsyncWrite + Unpin>(
    writer: &mut W,
    cipher: &mut Cipher,
    message: &Msg,
) -> Result<(), String> {
    let bytes = serde_json::to_vec(message).map_err(|error| error.to_string())?;
    let sealed = cipher.seal(&bytes)?;
    write_plain(writer, &sealed)
        .await
        .map_err(|error| format!("could not write frame: {error}"))
}

pub async fn read_handshake<R: AsyncRead + Unpin>(
    reader: &mut R,
) -> Result<crate::crypto::Hello, String> {
    let bytes = read_plain(reader, 64 * 1024)
        .await
        .map_err(|error| format!("handshake failed: {error}"))?;
    serde_json::from_slice(&bytes).map_err(|error| format!("invalid handshake: {error}"))
}

pub async fn write_handshake<W: AsyncWrite + Unpin>(
    writer: &mut W,
    hello: &crate::crypto::Hello,
) -> Result<(), String> {
    let bytes = serde_json::to_vec(hello).map_err(|error| error.to_string())?;
    write_plain(writer, &bytes)
        .await
        .map_err(|error| format!("handshake failed: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn messages_roundtrip_through_json() {
        let message = Msg::Ping {
            nonce: 42,
            at: 1_700_000_000,
        };
        let json = serde_json::to_string(&message).expect("serialize");
        assert!(json.contains("\"t\":\"ping\""));
        let back: Msg = serde_json::from_str(&json).expect("deserialize");
        match back {
            Msg::Ping { nonce, at } => {
                assert_eq!(nonce, 42);
                assert_eq!(at, 1_700_000_000);
            }
            other => panic!("unexpected message: {other:?}"),
        }
    }

    #[tokio::test]
    async fn encrypted_frames_roundtrip_between_matching_ciphers() {
        let key = [9u8; 32];
        let mut writer_cipher = Cipher::new(&key);
        let mut reader_cipher = Cipher::new(&key);
        let (mut client, mut server) = tokio::io::duplex(64 * 1024);
        let message = Msg::Pong { nonce: 7, at: 99 };
        write_msg(&mut client, &mut writer_cipher, &message)
            .await
            .expect("write");
        let received = read_msg(&mut server, &mut reader_cipher)
            .await
            .expect("read");
        match received {
            Msg::Pong { nonce, at } => {
                assert_eq!(nonce, 7);
                assert_eq!(at, 99);
            }
            other => panic!("unexpected message: {other:?}"),
        }
    }
}
