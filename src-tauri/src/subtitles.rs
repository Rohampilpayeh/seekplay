use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Deserialize;
use sha2::{Digest, Sha256};

use crate::state::Inner;

#[derive(Debug, Default, Deserialize)]
struct ProbeFile {
    #[serde(default)]
    streams: Vec<ProbeStream>,
}

#[derive(Debug, Default, Deserialize)]
struct ProbeStream {
    index: u32,
    codec_name: Option<String>,
    #[serde(default)]
    tags: StreamTags,
    #[serde(default)]
    disposition: StreamDisposition,
}

#[derive(Debug, Default, Deserialize)]
struct StreamTags {
    language: Option<String>,
    title: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
struct StreamDisposition {
    #[serde(default)]
    default: u8,
    #[serde(default)]
    forced: u8,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct OutputFormat {
    extension: &'static str,
    encoder: &'static str,
    muxer: Option<&'static str>,
}

impl OutputFormat {
    const fn text(extension: &'static str, encoder: &'static str) -> Self {
        Self {
            extension,
            encoder,
            muxer: None,
        }
    }

    const fn bitmap(extension: &'static str, muxer: &'static str) -> Self {
        Self {
            extension,
            encoder: "copy",
            muxer: Some(muxer),
        }
    }
}

fn output_format(codec: &str) -> Option<OutputFormat> {
    match codec {
        "ass" | "ssa" => Some(OutputFormat::text("ass", "ass")),
        "webvtt" => Some(OutputFormat::text("vtt", "webvtt")),
        "subrip" | "srt" | "mov_text" | "text" | "microdvd" | "mpl2" | "real_text" | "sami"
        | "subviewer" | "subviewer1" | "vplayer" | "jacosub" | "pjs" | "stl" => {
            Some(OutputFormat::text("srt", "srt"))
        }
        // FFmpeg's SUP muxer preserves PGS segments and their 90 kHz timestamps.
        "hdmv_pgs_subtitle" => Some(OutputFormat::bitmap("sup", "sup")),
        // libbitsub reads VobSub tracks directly from a one-track Matroska file.
        "dvd_subtitle" => Some(OutputFormat::bitmap("mks", "matroska")),
        // DVB is repacketized below because FFmpeg has no standalone DVB subtitle muxer.
        "dvb_subtitle" => Some(OutputFormat::bitmap("dvb", "mpegts")),
        _ => None,
    }
}

fn cache_directory(inner: &Inner, path: &Path) -> PathBuf {
    let canonical = path.canonicalize().unwrap_or_else(|_| path.to_path_buf());
    let metadata = std::fs::metadata(path).ok();
    let modified = metadata
        .as_ref()
        .and_then(|metadata| metadata.modified().ok())
        .and_then(|modified| modified.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis())
        .unwrap_or_default();
    let size = metadata.map(|metadata| metadata.len()).unwrap_or_default();
    let identity = format!("{}:{size}:{modified}", canonical.to_string_lossy());
    let digest = Sha256::digest(identity.as_bytes());
    inner.data_dir.join("subtitles").join(hex::encode(digest))
}

fn cached_tracks(directory: &Path) -> Option<Vec<String>> {
    let manifest = directory.join("tracks.json");
    if !manifest.is_file() {
        return None;
    }
    let tracks: Vec<String> = crate::state::load_json(&manifest);
    if tracks.is_empty() || tracks.iter().all(|track| Path::new(track).is_file()) {
        Some(tracks)
    } else {
        None
    }
}

fn safe_label(value: Option<&str>, fallback: &str) -> String {
    let label: String = value
        .unwrap_or(fallback)
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() {
                character.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect();
    let label = label.trim_matches('-');
    if label.is_empty() {
        fallback.to_string()
    } else {
        label.chars().take(48).collect()
    }
}

/// Extraction can run for the same media from a scan and from player startup at once. Each attempt
/// gets its own scratch file so one run never removes another run's output.
fn temporary_sibling(output_path: &Path) -> PathBuf {
    static ATTEMPT: AtomicU64 = AtomicU64::new(0);
    let attempt = ATTEMPT.fetch_add(1, Ordering::Relaxed);
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or_default();
    let name = output_path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| "subtitle".into());
    // Keep the real extension last so FFmpeg can still infer the output muxer.
    let extension = output_path
        .extension()
        .map(|extension| format!(".{}", extension.to_string_lossy()))
        .unwrap_or_default();
    output_path.with_file_name(format!(
        ".{name}.{}.{stamp}.{attempt}.tmp{extension}",
        std::process::id()
    ))
}

fn promote(temp: &Path, output_path: &Path) -> Result<(), String> {
    // Windows refuses to rename over an existing file, so clear the destination first.
    let _ = std::fs::remove_file(output_path);
    std::fs::rename(temp, output_path)
        .map_err(|error| format!("Could not store extracted subtitles: {error}"))
}

async fn run_extraction(
    ffmpeg: &Path,
    media_path: &Path,
    stream_index: u32,
    format: OutputFormat,
    output_path: &Path,
) -> Result<(), String> {
    let attempt_path = temporary_sibling(output_path);
    let mut command = tokio::process::Command::new(ffmpeg);
    crate::media_tools::hide_console(&mut command);
    command
        .kill_on_drop(true)
        .args(["-hide_banner", "-loglevel", "error", "-y", "-i"])
        .arg(media_path)
        .args(["-map", &format!("0:{stream_index}")])
        .args(["-map_metadata", "-1", "-c:s", format.encoder]);
    if let Some(muxer) = format.muxer {
        command.args(["-f", muxer]);
    }
    command.arg(&attempt_path);
    let output = tokio::time::timeout(Duration::from_secs(60), command.output())
        .await
        .map_err(|_| format!("Subtitle stream {stream_index} extraction timed out"))?
        .map_err(|error| format!("Could not start FFmpeg: {error}"))?;
    if !output.status.success() {
        let _ = std::fs::remove_file(&attempt_path);
        return Err(format!(
            "Could not extract subtitle stream {stream_index}: {}",
            crate::media_tools::stderr(&output)
        ));
    }
    if !attempt_path.is_file() {
        return Err(format!(
            "FFmpeg did not create an output for subtitle stream {stream_index}"
        ));
    }
    promote(&attempt_path, output_path)
}

/// Appends one libbitsub DVB frame: "DV", a big-endian 90 kHz PTS, length and payload.
fn push_dvb_frame(output: &mut Vec<u8>, pts: u64, expected: Option<usize>, payload: &[u8]) {
    let length = expected.map_or(payload.len(), |expected| expected.min(payload.len()));
    if length == 0 {
        return;
    }
    output.extend_from_slice(b"DV");
    output.extend_from_slice(&(pts as u32).to_be_bytes());
    output.extend_from_slice(&(length as u32).to_be_bytes());
    output.extend_from_slice(&payload[..length]);
}

fn decode_pes_pts(payload: &[u8]) -> u64 {
    (((payload[9] as u64 >> 1) & 0x07) << 30)
        | ((payload[10] as u64) << 22)
        | (((payload[11] as u64 >> 1) & 0x7f) << 15)
        | ((payload[12] as u64) << 7)
        | ((payload[13] as u64 >> 1) & 0x7f)
}

/// Converts FFmpeg's one-track MPEG-TS output into libbitsub's timestamped DVB dump format.
/// Keeping this small repacketizer in the app avoids transcoding or an additional dependency.
fn transport_stream_to_dvb(bytes: &[u8]) -> Result<Vec<u8>, String> {
    if bytes.len() < 188 || bytes.len() % 188 != 0 {
        return Err("FFmpeg returned an incomplete MPEG transport stream".into());
    }
    let mut output = Vec::new();
    let mut subtitle_pid: Option<u16> = None;
    let mut pending = Vec::new();
    let mut pending_pts = 0_u64;
    let mut pending_expected = None;

    for packet in bytes.chunks_exact(188) {
        if packet[0] != 0x47 {
            return Err("FFmpeg returned a damaged MPEG transport stream".into());
        }
        let starts_payload = packet[1] & 0x40 != 0;
        let pid = (((packet[1] & 0x1f) as u16) << 8) | packet[2] as u16;
        let adaptation = (packet[3] >> 4) & 0x03;
        if adaptation == 0 || adaptation == 2 {
            continue;
        }
        let mut cursor = 4_usize;
        if adaptation == 3 {
            cursor += 1 + packet[cursor] as usize;
        }
        if cursor >= packet.len() {
            continue;
        }
        let payload = &packet[cursor..];
        let starts_pes =
            starts_payload && payload.len() >= 4 && payload[..4] == [0x00, 0x00, 0x01, 0xbd];
        if starts_pes {
            if subtitle_pid.is_some() {
                push_dvb_frame(&mut output, pending_pts, pending_expected, &pending);
            }
            pending.clear();
            pending_expected = None;
            subtitle_pid = None;
            if payload.len() < 14 || payload[7] & 0x80 == 0 {
                continue;
            }
            let header_length = 9 + payload[8] as usize;
            if header_length > payload.len() {
                continue;
            }
            let packet_length = u16::from_be_bytes([payload[4], payload[5]]) as usize;
            pending_expected =
                (packet_length > 0).then(|| packet_length.saturating_sub(3 + payload[8] as usize));
            pending_pts = decode_pes_pts(payload);
            pending.extend_from_slice(&payload[header_length..]);
            subtitle_pid = Some(pid);
        } else if subtitle_pid == Some(pid) {
            pending.extend_from_slice(payload);
        }
    }
    if subtitle_pid.is_some() {
        push_dvb_frame(&mut output, pending_pts, pending_expected, &pending);
    }
    if output.is_empty() {
        return Err("No timestamped DVB subtitle packets were found".into());
    }
    Ok(output)
}

async fn extract_dvb(
    ffmpeg: &Path,
    media_path: &Path,
    stream_index: u32,
    output_path: &Path,
) -> Result<(), String> {
    let transport_path = temporary_sibling(output_path);
    let format = OutputFormat::bitmap("dvb", "mpegts");
    run_extraction(ffmpeg, media_path, stream_index, format, &transport_path).await?;
    let transport = std::fs::read(&transport_path)
        .map_err(|error| format!("Could not read extracted DVB subtitles: {error}"));
    let _ = std::fs::remove_file(&transport_path);
    let transport = transport?;
    let dvb = transport_stream_to_dvb(&transport)?;
    let attempt_path = temporary_sibling(output_path);
    std::fs::write(&attempt_path, dvb)
        .map_err(|error| format!("Could not save extracted DVB subtitles: {error}"))?;
    promote(&attempt_path, output_path)
}

async fn extract_embedded(inner: &Inner, path: &Path) -> Vec<String> {
    let directory = cache_directory(inner, path);
    if let Some(cached) = cached_tracks(&directory) {
        return cached;
    }
    let Some(ffprobe) = crate::media_tools::find(inner, "ffprobe") else {
        inner.log(
            "warn",
            "FFprobe is unavailable; embedded subtitles cannot be discovered",
        );
        return Vec::new();
    };
    let Some(ffmpeg) = crate::media_tools::find(inner, "ffmpeg") else {
        inner.log(
            "warn",
            "FFmpeg is unavailable; embedded subtitles cannot be extracted",
        );
        return Vec::new();
    };

    let mut probe_command = tokio::process::Command::new(ffprobe);
    crate::media_tools::hide_console(&mut probe_command);
    probe_command
        .kill_on_drop(true)
        .args([
            "-v",
            "error",
            "-select_streams",
            "s",
            "-show_streams",
            "-of",
            "json",
        ])
        .arg(path);
    let probe = tokio::time::timeout(Duration::from_secs(15), probe_command.output()).await;
    let probe = match probe {
        Ok(Ok(output)) if output.status.success() => output,
        Ok(Ok(output)) => {
            inner.log(
                "warn",
                format!(
                    "Could not inspect embedded subtitles: {}",
                    crate::media_tools::stderr(&output)
                ),
            );
            return Vec::new();
        }
        Ok(Err(error)) => {
            inner.log("warn", format!("Could not start FFprobe: {error}"));
            return Vec::new();
        }
        Err(_) => {
            inner.log("warn", "FFprobe timed out while inspecting subtitles");
            return Vec::new();
        }
    };
    let probe: ProbeFile = match serde_json::from_slice(&probe.stdout) {
        Ok(probe) => probe,
        Err(error) => {
            inner.log(
                "warn",
                format!("FFprobe returned invalid track data: {error}"),
            );
            return Vec::new();
        }
    };

    if let Err(error) = std::fs::create_dir_all(&directory) {
        inner.log(
            "warn",
            format!("Could not create the subtitle cache: {error}"),
        );
        return Vec::new();
    }

    let mut tracks = BTreeSet::new();
    let mut extraction_failed = false;
    for stream in probe.streams {
        let codec = stream.codec_name.unwrap_or_default().to_lowercase();
        let Some(format) = output_format(&codec) else {
            inner.log(
                "info",
                format!(
                    "Subtitle stream {} uses unsupported codec {}; SeekPlay supports text, PGS, VobSub and DVB subtitles",
                    stream.index, codec
                ),
            );
            continue;
        };
        let language = safe_label(stream.tags.language.as_deref(), "und");
        let title = stream
            .tags
            .title
            .as_deref()
            .map(|title| format!("-{}", safe_label(Some(title), "track")))
            .unwrap_or_default();
        let marker = if stream.disposition.forced != 0 {
            "-forced"
        } else if stream.disposition.default != 0 {
            "-default"
        } else {
            ""
        };
        let output_path = directory.join(format!(
            "embedded-{:03}-{language}{title}{marker}.{}",
            stream.index, format.extension
        ));
        if !output_path.is_file() {
            let result = if codec == "dvb_subtitle" {
                extract_dvb(&ffmpeg, path, stream.index, &output_path).await
            } else {
                run_extraction(&ffmpeg, path, stream.index, format, &output_path).await
            };
            if let Err(error) = result {
                inner.log("warn", error);
                extraction_failed = true;
                continue;
            }
        }
        tracks.insert(output_path.to_string_lossy().to_string());
    }

    let tracks: Vec<String> = tracks.into_iter().collect();
    if !extraction_failed {
        crate::state::write_json(&directory.join("tracks.json"), &tracks);
    }
    tracks
}

/// Returns fresh sidecars first, then text and bitmap tracks extracted from any FFmpeg-readable
/// container. Extraction is cached against the media path, size and modification time.
pub async fn discover(inner: &Inner, path: &Path) -> Vec<String> {
    if !path.is_file() {
        return Vec::new();
    }
    let mut tracks = crate::media::sidecar_subtitles(path);
    tracks.extend(extract_embedded(inner, path).await);
    tracks.sort();
    tracks.dedup();
    tracks
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn embedded_codecs_have_readable_output_formats() {
        assert_eq!(
            output_format("subrip"),
            Some(OutputFormat::text("srt", "srt"))
        );
        assert_eq!(
            output_format("mov_text"),
            Some(OutputFormat::text("srt", "srt"))
        );
        assert_eq!(output_format("ass"), Some(OutputFormat::text("ass", "ass")));
        assert_eq!(
            output_format("hdmv_pgs_subtitle"),
            Some(OutputFormat::bitmap("sup", "sup"))
        );
        assert_eq!(
            output_format("dvd_subtitle"),
            Some(OutputFormat::bitmap("mks", "matroska"))
        );
        assert_eq!(
            output_format("dvb_subtitle"),
            Some(OutputFormat::bitmap("dvb", "mpegts"))
        );
        assert_eq!(output_format("xsub"), None);
    }

    #[test]
    fn temporary_sibling_preserves_extension_and_is_unique() {
        let output_path = Path::new(r"C:\cache\embedded-001-en.srt");
        let first = temporary_sibling(output_path);
        let second = temporary_sibling(output_path);

        assert_ne!(first, second);
        assert_eq!(first.parent(), output_path.parent());
        assert_eq!(second.parent(), output_path.parent());
        assert_eq!(
            first.extension().and_then(|value| value.to_str()),
            Some("srt")
        );
        assert_eq!(
            second.extension().and_then(|value| value.to_str()),
            Some("srt")
        );
    }

    #[test]
    fn dvb_repacketizer_preserves_timestamps_and_trims_transport_stuffing() {
        let payload = [0x20, 0x00, 0x0f, 0x10, 0x80, 0xff];
        let pts = 90_000_u64;
        let encoded_pts = [
            0x21 | (((pts >> 30) as u8 & 0x07) << 1),
            (pts >> 22) as u8,
            0x01 | (((pts >> 15) as u8 & 0x7f) << 1),
            (pts >> 7) as u8,
            0x01 | ((pts as u8 & 0x7f) << 1),
        ];
        let pes_length = 3 + 5 + payload.len();
        let mut pes = vec![0x00, 0x00, 0x01, 0xbd];
        pes.extend_from_slice(&(pes_length as u16).to_be_bytes());
        pes.extend_from_slice(&[0x80, 0x80, 0x05]);
        pes.extend_from_slice(&encoded_pts);
        pes.extend_from_slice(&payload);

        let split = 20;
        let mut transport = vec![0xff; 376];
        transport[0..4].copy_from_slice(&[0x47, 0x41, 0x00, 0x10]);
        transport[4..4 + split].copy_from_slice(&pes[..split]);
        transport[188..192].copy_from_slice(&[0x47, 0x01, 0x00, 0x11]);
        transport[192..192 + pes.len() - split].copy_from_slice(&pes[split..]);

        let dvb = transport_stream_to_dvb(&transport).expect("valid DVB stream");
        assert_eq!(&dvb[..2], b"DV");
        assert_eq!(u32::from_be_bytes(dvb[2..6].try_into().unwrap()), 90_000);
        assert_eq!(
            u32::from_be_bytes(dvb[6..10].try_into().unwrap()) as usize,
            payload.len()
        );
        assert_eq!(&dvb[10..], &payload);
    }

    #[test]
    fn dvb_repacketizer_rejects_invalid_transport_data() {
        assert!(transport_stream_to_dvb(&[]).is_err());
        assert!(transport_stream_to_dvb(&[0xff; 188]).is_err());
        assert!(transport_stream_to_dvb(&[0x47; 188]).is_err());
    }
}
