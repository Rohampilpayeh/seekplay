use std::path::{Path, PathBuf};

use tauri::Manager;

use crate::state::Inner;

fn executable_name(name: &str) -> String {
    if cfg!(windows) {
        format!("{name}.exe")
    } else {
        name.to_string()
    }
}

/// Locates the media tools shipped in the app's resources. Development builds use the copies in
/// src-tauri/binaries, and an explicitly installed system tool remains a useful fallback.
pub fn find(inner: &Inner, name: &str) -> Option<PathBuf> {
    let executable = executable_name(name);
    let mut candidates = Vec::new();
    if let Ok(resources) = inner.app.path().resource_dir() {
        candidates.push(resources.join("tools").join(&executable));
        candidates.push(resources.join(&executable));
    }
    candidates.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("binaries")
            .join(&executable),
    );
    if let Some(paths) = std::env::var_os("PATH") {
        candidates.extend(
            std::env::split_paths(&paths)
                .filter(|path| !path.as_os_str().is_empty())
                .map(|path| path.join(&executable)),
        );
    }
    candidates.into_iter().find(|path| path.is_file())
}

pub fn require(inner: &Inner, name: &str) -> Result<PathBuf, String> {
    find(inner, name).ok_or_else(|| {
        format!("The bundled {name} tool is unavailable. Reinstall SeekPlay to restore it.")
    })
}

pub fn hide_console(command: &mut tokio::process::Command) {
    #[cfg(windows)]
    command.creation_flags(0x0800_0000);
    #[cfg(not(windows))]
    let _ = command;
}

pub fn hide_console_sync(command: &mut std::process::Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    #[cfg(not(windows))]
    let _ = command;
}

pub fn stderr(output: &std::process::Output) -> String {
    String::from_utf8_lossy(&output.stderr)
        .trim()
        .lines()
        .last()
        .unwrap_or("The media tool did not complete successfully")
        .to_string()
}

pub fn is_media_file(path: &Path) -> bool {
    path.is_file()
        && path
            .extension()
            .map(|extension| {
                crate::media::VIDEO_EXTENSIONS
                    .contains(&extension.to_string_lossy().to_lowercase().as_str())
            })
            .unwrap_or(false)
}
