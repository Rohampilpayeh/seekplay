use std::path::Path;

use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use base64::Engine;
use chacha20poly1305::aead::{Aead, KeyInit};
use chacha20poly1305::{ChaCha20Poly1305, Nonce};
use ed25519_dalek::{Signature, Signer, SigningKey, Verifier, VerifyingKey};
use hkdf::Hkdf;
use rand::rngs::OsRng;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use x25519_dalek::{EphemeralSecret, PublicKey as XPublicKey};

use crate::model::Identity;

/// Version 2 peers understand MediaRead/MediaChunk for remote room playback.
pub const HANDSHAKE_VERSION: u32 = 2;
const TRANSCRIPT_LABEL: &[u8] = b"seekplay-handshake-v1";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredIdentity {
    #[serde(flatten)]
    pub model: Identity,
    /// Base64 Ed25519 secret key. Never leaves this device.
    pub secret_key: String,
}

impl StoredIdentity {
    pub fn signing_key(&self) -> Result<SigningKey, String> {
        let bytes = STANDARD
            .decode(&self.secret_key)
            .map_err(|_| "Stored identity is corrupt".to_string())?;
        let arr: [u8; 32] = bytes
            .try_into()
            .map_err(|_| "Stored identity has an invalid key length".to_string())?;
        Ok(SigningKey::from_bytes(&arr))
    }
}

pub fn load_or_create_identity(data_dir: &Path) -> Result<StoredIdentity, String> {
    let path = data_dir.join("identity.json");
    if let Ok(text) = std::fs::read_to_string(&path) {
        if let Ok(identity) = serde_json::from_str::<StoredIdentity>(&text) {
            if identity.signing_key().is_ok() {
                return Ok(identity);
            }
        }
    }

    let signing_key = SigningKey::generate(&mut OsRng);
    let public = signing_key.verifying_key().to_bytes();
    let secret = signing_key.to_bytes();
    let peer_id = format!("peer_{}", hex::encode(&Sha256::digest(public)[..8]));
    let identity = StoredIdentity {
        model: Identity {
            peer_id,
            public_key: STANDARD.encode(public),
            created_at: chrono::Utc::now().to_rfc3339(),
        },
        secret_key: STANDARD.encode(secret),
    };
    let text = serde_json::to_string_pretty(&identity).map_err(|error| error.to_string())?;
    std::fs::write(&path, text).map_err(|error| format!("Could not save identity: {error}"))?;
    Ok(identity)
}

pub fn random_bytes(len: usize) -> Vec<u8> {
    let mut bytes = vec![0u8; len];
    OsRng.fill_bytes(&mut bytes);
    bytes
}

pub fn random_token(len: usize) -> String {
    URL_SAFE_NO_PAD.encode(random_bytes(len))
}

pub fn random_code() -> String {
    const ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let mut bytes = [0u8; 6];
    OsRng.fill_bytes(&mut bytes);
    let raw: String = bytes
        .iter()
        .map(|byte| ALPHABET[*byte as usize % ALPHABET.len()] as char)
        .collect();
    format!("{}-{}", &raw[..3], &raw[3..])
}

pub fn public_key_from_base64(value: &str) -> Result<VerifyingKey, String> {
    let bytes = STANDARD
        .decode(value)
        .map_err(|_| "Peer sent an invalid public key".to_string())?;
    let arr: [u8; 32] = bytes
        .try_into()
        .map_err(|_| "Peer sent an invalid public key length".to_string())?;
    VerifyingKey::from_bytes(&arr)
        .map_err(|_| "Peer public key is not a valid Ed25519 key".to_string())
}

pub fn sign(signing_key: &SigningKey, message: &[u8]) -> String {
    STANDARD.encode(signing_key.sign(message).to_bytes())
}

pub fn verify(public_key: &str, message: &[u8], signature: &str) -> Result<(), String> {
    let key = public_key_from_base64(public_key)?;
    let bytes = STANDARD
        .decode(signature)
        .map_err(|_| "Peer sent an invalid signature".to_string())?;
    let signature =
        Signature::from_slice(&bytes).map_err(|_| "Peer signature is malformed".to_string())?;
    key.verify(message, &signature)
        .map_err(|_| "Peer signature did not verify".to_string())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Hello {
    pub version: u32,
    pub role: String,
    pub peer_id: String,
    pub public_key: String,
    pub username: String,
    pub device_name: String,
    pub avatar_color: String,
    pub x25519: String,
    pub nonce: String,
    pub signature: String,
    #[serde(default)]
    pub room_code: Option<String>,
    #[serde(default)]
    pub listen_port: u16,
}

pub fn transcript(hello: &Hello) -> Vec<u8> {
    let mut message = Vec::new();
    message.extend_from_slice(TRANSCRIPT_LABEL);
    message.extend_from_slice(hello.role.as_bytes());
    message.push(0);
    message.extend_from_slice(hello.peer_id.as_bytes());
    message.push(0);
    message.extend_from_slice(hello.x25519.as_bytes());
    message.push(0);
    message.extend_from_slice(hello.nonce.as_bytes());
    message.push(0);
    message.extend_from_slice(hello.listen_port.to_string().as_bytes());
    message.push(0);
    if let Some(code) = &hello.room_code {
        message.extend_from_slice(code.as_bytes());
    }
    message
}

pub fn new_hello(
    identity: &StoredIdentity,
    role: &str,
    username: &str,
    device_name: &str,
    avatar_color: &str,
    room_code: Option<String>,
    listen_port: u16,
) -> Result<(Hello, EphemeralSecret), String> {
    let signing_key = identity.signing_key()?;
    let secret = EphemeralSecret::random_from_rng(OsRng);
    let public = XPublicKey::from(&secret);
    let mut nonce = [0u8; 16];
    OsRng.fill_bytes(&mut nonce);

    let mut hello = Hello {
        version: HANDSHAKE_VERSION,
        role: role.to_string(),
        peer_id: identity.model.peer_id.clone(),
        public_key: identity.model.public_key.clone(),
        username: username.to_string(),
        device_name: device_name.to_string(),
        avatar_color: avatar_color.to_string(),
        x25519: STANDARD.encode(public.as_bytes()),
        nonce: STANDARD.encode(nonce),
        signature: String::new(),
        room_code,
        listen_port,
    };
    hello.signature = sign(&signing_key, &transcript(&hello));
    Ok((hello, secret))
}

pub fn complete_handshake(
    hello: &Hello,
    own_secret: EphemeralSecret,
    client_nonce: &str,
    server_nonce: &str,
) -> Result<(Cipher, Cipher), String> {
    verify(&hello.public_key, &transcript(hello), &hello.signature)?;
    let public_key = public_key_from_base64(&hello.public_key)?.to_bytes();
    let expected_peer_id = format!("peer_{}", hex::encode(&Sha256::digest(public_key)[..8]));
    if hello.peer_id != expected_peer_id {
        return Err("Peer identity does not match its public key".to_string());
    }
    let peer_public = STANDARD
        .decode(&hello.x25519)
        .map_err(|_| "Peer sent an invalid handshake key".to_string())?;
    let peer_public: [u8; 32] = peer_public
        .try_into()
        .map_err(|_| "Peer handshake key has the wrong length".to_string())?;
    let shared = own_secret.diffie_hellman(&XPublicKey::from(peer_public));

    let mut salt = Vec::new();
    salt.extend_from_slice(client_nonce.as_bytes());
    salt.push(b'|');
    salt.extend_from_slice(server_nonce.as_bytes());

    let hkdf = Hkdf::<Sha256>::new(Some(&salt), shared.as_bytes());
    let mut material = [0u8; 64];
    hkdf.expand(b"seekplay transport keys v1", &mut material)
        .map_err(|_| "Could not derive session keys".to_string())?;

    let mut client_key = [0u8; 32];
    let mut server_key = [0u8; 32];
    client_key.copy_from_slice(&material[..32]);
    server_key.copy_from_slice(&material[32..]);

    Ok((Cipher::new(&client_key), Cipher::new(&server_key)))
}

pub struct Cipher {
    cipher: ChaCha20Poly1305,
    counter: u64,
}

impl Cipher {
    pub fn new(key: &[u8; 32]) -> Self {
        Self {
            cipher: ChaCha20Poly1305::new(key.into()),
            counter: 0,
        }
    }

    fn nonce(&self) -> [u8; 12] {
        let mut nonce = [0u8; 12];
        nonce[4..].copy_from_slice(&self.counter.to_be_bytes());
        nonce
    }

    pub fn seal(&mut self, plaintext: &[u8]) -> Result<Vec<u8>, String> {
        let nonce = self.nonce();
        let result = self
            .cipher
            .encrypt(Nonce::from_slice(&nonce), plaintext)
            .map_err(|_| "Could not encrypt frame".to_string());
        self.counter = self.counter.wrapping_add(1);
        result
    }

    pub fn open(&mut self, ciphertext: &[u8]) -> Result<Vec<u8>, String> {
        let nonce = self.nonce();
        let result = self
            .cipher
            .decrypt(Nonce::from_slice(&nonce), ciphertext)
            .map_err(|_| "Frame authentication failed".to_string());
        self.counter = self.counter.wrapping_add(1);
        result
    }
}

pub fn sha256_file(path: &Path) -> Result<String, String> {
    use std::io::Read;
    let mut file =
        std::fs::File::open(path).map_err(|error| format!("Could not open file: {error}"))?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 1024 * 256];
    loop {
        let read = file
            .read(&mut buffer)
            .map_err(|error| format!("Could not read file: {error}"))?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(format!("sha256:{}", hex::encode(hasher.finalize())))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cipher_roundtrip_and_tamper_detection() {
        let key = [7u8; 32];
        let mut sender = Cipher::new(&key);
        let mut receiver = Cipher::new(&key);
        let sealed = sender.seal(b"hello seekplay").expect("seal");
        assert_eq!(receiver.open(&sealed).expect("open"), b"hello seekplay");

        let mut attacker = Cipher::new(&key);
        let mut tampered = sealed.clone();
        tampered[0] ^= 0xff;
        assert!(attacker.open(&tampered).is_err());
    }

    #[test]
    fn signatures_verify_only_for_the_signed_message() {
        let signing_key = SigningKey::generate(&mut OsRng);
        let public = STANDARD.encode(signing_key.verifying_key().as_bytes());
        let signature = sign(&signing_key, b"room invite");
        assert!(verify(&public, b"room invite", &signature).is_ok());
        assert!(verify(&public, b"other message", &signature).is_err());
    }

    #[test]
    fn room_codes_use_the_readable_alphabet() {
        let code = random_code();
        assert_eq!(code.len(), 7);
        assert_eq!(code.chars().nth(3), Some('-'));
        assert!(code
            .chars()
            .filter(|character| *character != '-')
            .all(|character| "ABCDEFGHJKLMNPQRSTUVWXYZ23456789".contains(character)));
    }

    #[test]
    fn tokens_are_unique_and_url_safe() {
        let first = random_token(32);
        let second = random_token(32);
        assert_ne!(first, second);
        assert!(!first.contains('+') && !first.contains('/') && !first.contains('='));
    }
}
