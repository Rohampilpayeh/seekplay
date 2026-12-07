use std::io::Cursor;
use std::path::Path;

use base64::{engine::general_purpose::STANDARD, Engine as _};
use image::{codecs::jpeg::JpegEncoder, DynamicImage, GenericImageView, ImageFormat};

use crate::model::{AppSettings, AvatarKind};

const MAX_SOURCE_BYTES: u64 = 12 * 1024 * 1024;
const MAX_SHARED_BYTES: usize = 384 * 1024;
const SHARED_DIMENSION: u32 = 256;
const JPEG_PREFIX: &str = "data:image/jpeg;base64,";

fn compressed_jpeg(image: DynamicImage) -> Result<Vec<u8>, String> {
    let image = image
        .thumbnail(SHARED_DIMENSION, SHARED_DIMENSION)
        .to_rgb8();
    let mut bytes = Cursor::new(Vec::new());
    JpegEncoder::new_with_quality(&mut bytes, 84)
        .encode_image(&image)
        .map_err(|error| format!("Could not prepare the profile picture: {error}"))?;
    let bytes = bytes.into_inner();
    if bytes.len() > MAX_SHARED_BYTES {
        return Err("The profile picture is too detailed to share".into());
    }
    Ok(bytes)
}

fn decode(path: &Path) -> Result<DynamicImage, String> {
    let metadata =
        std::fs::metadata(path).map_err(|error| format!("Could not read that image: {error}"))?;
    if metadata.len() > MAX_SOURCE_BYTES {
        return Err("Choose an image smaller than 12 MB".into());
    }
    image::open(path).map_err(|error| format!("Could not decode that image: {error}"))
}

/// Imports a compact, local profile picture. Resizing here also keeps peer profile updates small.
pub fn import(data_dir: &Path, source: &Path) -> Result<String, String> {
    if !source.is_file() {
        return Err("That image is no longer available".into());
    }
    let extension = source
        .extension()
        .map(|value| value.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    if !matches!(
        extension.as_str(),
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp"
    ) {
        return Err("Choose a PNG, JPEG, WebP, GIF or BMP image".into());
    }
    let bytes = compressed_jpeg(decode(source)?)?;
    let dir = data_dir.join("profile");
    std::fs::create_dir_all(&dir)
        .map_err(|error| format!("Could not create the profile folder: {error}"))?;
    let stamp = chrono::Utc::now().timestamp_millis();
    let target = dir.join(format!("avatar-{stamp}.jpg"));
    std::fs::write(&target, bytes)
        .map_err(|error| format!("Could not save that image: {error}"))?;
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let candidate = entry.path();
            if candidate != target
                && candidate
                    .file_stem()
                    .map(|value| value.to_string_lossy().starts_with("avatar-"))
                    .unwrap_or(false)
            {
                let _ = std::fs::remove_file(candidate);
            }
        }
    }
    Ok(target.to_string_lossy().to_string())
}

/// Returns a compact data URL for encrypted peer delivery. No image is uploaded to a service.
pub fn local_data(settings: &AppSettings) -> Option<String> {
    if settings.avatar.kind != AvatarKind::Image || settings.avatar.value.is_empty() {
        return None;
    }
    let path = Path::new(&settings.avatar.value);
    let bytes = compressed_jpeg(decode(path).ok()?).ok()?;
    Some(format!("{JPEG_PREFIX}{}", STANDARD.encode(bytes)))
}

/// Data URLs are accepted only after their image payload has been decoded and size checked.
pub fn validated_peer_data(value: Option<String>) -> Option<String> {
    let value = value?;
    if value.len() > MAX_SHARED_BYTES * 2 || !value.starts_with(JPEG_PREFIX) {
        return None;
    }
    let bytes = STANDARD.decode(value.strip_prefix(JPEG_PREFIX)?).ok()?;
    if bytes.len() > MAX_SHARED_BYTES {
        return None;
    }
    let image = image::load_from_memory_with_format(&bytes, ImageFormat::Jpeg).ok()?;
    let (width, height) = image.dimensions();
    if width == 0 || height == 0 || width > SHARED_DIMENSION || height > SHARED_DIMENSION {
        return None;
    }
    Some(value)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_non_image_and_oversized_profile_data() {
        assert!(validated_peer_data(Some("data:image/svg+xml;base64,PHN2Zz4=".into())).is_none());
        assert!(validated_peer_data(Some(format!("{JPEG_PREFIX}not-base64"))).is_none());
        assert!(validated_peer_data(None).is_none());
    }

    #[test]
    fn accepts_a_compact_jpeg() {
        let image = DynamicImage::new_rgb8(32, 32);
        let bytes = compressed_jpeg(image).expect("test image should encode");
        let data = format!("{JPEG_PREFIX}{}", STANDARD.encode(bytes));
        assert_eq!(validated_peer_data(Some(data.clone())), Some(data));
    }
}
