use std::path::PathBuf;
use std::process::Command;
use std::sync::Arc;

use crate::model::{DetectedPlayer, ExternalStatus, PlayerCommand};
use crate::state::Inner;

fn path_dirs() -> Vec<PathBuf> {
    std::env::var_os("PATH")
        .map(|value| {
            std::env::split_paths(&value)
                .filter(|path| !path.as_os_str().is_empty())
                .collect()
        })
        .unwrap_or_default()
}

fn candidates(names: &[&str], fixed: Vec<PathBuf>) -> Vec<PathBuf> {
    let mut paths = fixed;
    let dirs = path_dirs();
    for name in names {
        for dir in &dirs {
            paths.push(dir.join(name));
        }
    }
    paths
}

fn find(names: &[&str], fixed: Vec<PathBuf>) -> Option<PathBuf> {
    candidates(names, fixed)
        .into_iter()
        .find(|path| path.is_file())
}

fn program_files() -> Vec<PathBuf> {
    ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"]
        .iter()
        .filter_map(std::env::var_os)
        .map(PathBuf::from)
        .collect()
}

pub fn find_mpv() -> Option<PathBuf> {
    let mut fixed = Vec::new();
    for root in program_files() {
        fixed.push(root.join("mpv").join("mpv.exe"));
        fixed.push(root.join("Programs").join("mpv").join("mpv.exe"));
        fixed.push(root.join("mpv.net").join("mpvnet.exe"));
    }
    if let Some(home) = std::env::var_os("USERPROFILE") {
        fixed.push(
            PathBuf::from(home.clone())
                .join("scoop")
                .join("apps")
                .join("mpv")
                .join("current")
                .join("mpv.exe"),
        );
        fixed.push(
            PathBuf::from(home)
                .join("scoop")
                .join("shims")
                .join("mpv.exe"),
        );
    }
    fixed.push(PathBuf::from(r"C:\ProgramData\chocolatey\bin\mpv.exe"));
    find(&["mpv.exe", "mpv"], fixed)
}

pub fn find_vlc() -> Option<PathBuf> {
    let mut fixed = Vec::new();
    for root in program_files() {
        fixed.push(root.join("VideoLAN").join("VLC").join("vlc.exe"));
        fixed.push(
            root.join("Programs")
                .join("VideoLAN")
                .join("VLC")
                .join("vlc.exe"),
        );
    }
    fixed.push(PathBuf::from(r"C:\Program Files\VideoLAN\VLC\vlc.exe"));
    fixed.push(PathBuf::from(
        r"C:\Program Files (x86)\VideoLAN\VLC\vlc.exe",
    ));
    find(&["vlc.exe", "vlc"], fixed)
}

fn version_of(path: &PathBuf) -> String {
    let mut command = Command::new(path);
    command.arg("--version");
    crate::media_tools::hide_console_sync(&mut command);
    let Ok(output) = command.output() else {
        return String::new();
    };
    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();
    stdout
        .lines()
        .chain(stderr.lines())
        .next()
        .unwrap_or_default()
        .trim()
        .to_string()
}

pub fn detect(inner: &Inner) -> Vec<DetectedPlayer> {
    let settings = inner.settings.read();
    let configured_mpv = settings.player.mpv_path.trim().to_string();
    let configured_vlc = settings.player.vlc_path.trim().to_string();
    drop(settings);

    let mpv = if configured_mpv.is_empty() {
        find_mpv()
    } else {
        Some(PathBuf::from(configured_mpv))
    }
    .filter(|path| path.is_file());
    let vlc = if configured_vlc.is_empty() {
        find_vlc()
    } else {
        Some(PathBuf::from(configured_vlc))
    }
    .filter(|path| path.is_file());

    let mut players = Vec::new();
    if let Some(path) = mpv {
        players.push(DetectedPlayer {
            id: "mpv".into(),
            name: "mpv".into(),
            version: version_of(&path),
            path: path.to_string_lossy().to_string(),
        });
    }
    if let Some(path) = vlc {
        players.push(DetectedPlayer {
            id: "vlc".into(),
            name: "VLC".into(),
            version: version_of(&path),
            path: path.to_string_lossy().to_string(),
        });
    }
    players
}

pub fn start(
    inner: &Arc<Inner>,
    engine: &str,
    path: &str,
    start_sec: f64,
) -> Result<ExternalStatus, String> {
    match engine {
        "mpv" => crate::mpv::start(inner, path, start_sec),
        "vlc" => crate::vlc::start(inner, path, start_sec),
        other => Err(format!("Unknown external player “{other}”")),
    }
}

pub fn command(
    inner: &Arc<Inner>,
    engine: &str,
    command: PlayerCommand,
) -> Result<ExternalStatus, String> {
    match engine {
        "mpv" => crate::mpv::control(inner, command),
        "vlc" => crate::vlc::command(inner, command),
        other => Err(format!("Unknown external player “{other}”")),
    }
}

pub fn status(inner: &Arc<Inner>) -> ExternalStatus {
    if crate::mpv::is_running(inner) {
        if let Ok(status) = crate::mpv::status(inner) {
            if status.active {
                return status;
            }
        }
    }
    if crate::vlc::is_running(inner) {
        if let Ok(status) = crate::vlc::status(inner) {
            if status.active {
                return status;
            }
        }
    }
    ExternalStatus::default()
}

pub fn stop(inner: &Arc<Inner>) {
    crate::mpv::stop(inner);
    crate::vlc::stop(inner);
}
