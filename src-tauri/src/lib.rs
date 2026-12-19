mod avatar;
mod commands;
mod crypto;
mod diagnostics;
mod download;
mod friend_link;
mod gifs;
mod library_server;
mod media;
mod media_tools;
mod model;
mod mpv;
mod net;
mod players;
mod protocol;
mod relay;
mod remote_media;
#[cfg(debug_assertions)]
pub mod repro;
mod room;
mod state;
mod subtitles;
mod transfer;
#[cfg(desktop)]
mod updater;
mod vlc;

use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
#[cfg(desktop)]
use std::time::Duration;
use std::time::Instant;

use parking_lot::{Mutex, RwLock};
#[cfg(desktop)]
use tauri::menu::{Menu, MenuItem};
#[cfg(desktop)]
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::Manager;

use crate::model::*;
use crate::state::{AppState, Inner, LibraryRuntime, MpvState, NetworkRuntime};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "linux")]
    {
        // WebKitGTK's DMABUF renderer aborts WebKitWebProcess on some Linux GPU
        // stacks (seen on AMD Stoney + Wayland with fractional scaling). Keep
        // the safe renderer by default; opt out with
        // WEBKIT_DISABLE_DMABUF_RENDERER=0.
        if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
            std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
        }
        // The AppImage bundles GStreamer libraries but not its plugins, and
        // its launcher overwrites GST_PLUGIN_SYSTEM_PATH* with an empty
        // in-mount folder (leaving GST_PLUGIN_PATH alone). Point GStreamer at
        // the host's plugin directory so WebKit's <video> pipeline works on
        // Arch, Fedora and friends.
        let host_gst = [
            "/usr/lib/x86_64-linux-gnu/gstreamer-1.0",
            "/usr/lib/gstreamer-1.0",
            "/usr/lib64/gstreamer-1.0",
        ]
        .into_iter()
        .find(|dir| std::path::Path::new(dir).is_dir());
        if let Some(dir) = host_gst {
            if std::env::var_os("APPDIR").is_some() && std::env::var_os("GST_PLUGIN_PATH").is_none()
            {
                std::env::set_var("GST_PLUGIN_PATH", dir);
            }
            if std::env::var_os("GST_PLUGIN_SYSTEM_PATH_1_0").is_none()
                && std::env::var_os("GST_PLUGIN_SYSTEM_PATH").is_none()
            {
                std::env::set_var("GST_PLUGIN_SYSTEM_PATH_1_0", dir);
                std::env::set_var("GST_PLUGIN_SYSTEM_PATH", dir);
            }
        }
    }

    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init());
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_updater::Builder::new().build());
    let app = builder
        .setup(|app| {
            let handle = app.handle().clone();
            let data_dir = app
                .path()
                .app_data_dir()
                .map_err(|error| format!("Could not resolve the data folder: {error}"))?;
            std::fs::create_dir_all(&data_dir)
                .map_err(|error| format!("Could not create the data folder: {error}"))?;

            let identity = crypto::load_or_create_identity(&data_dir)?;
            let settings: AppSettings = state::load_json(&data_dir.join("settings.json"));
            let library: Vec<MediaItem> = state::load_json(&data_dir.join("library.json"));
            let friends: Vec<Friend> = state::load_json(&data_dir.join("friends.json"));
            let activity: Vec<ActivityEntry> = state::load_json(&data_dir.join("activity.json"));
            let pending_friend_requests: Vec<PendingFriendRequest> =
                state::load_json(&data_dir.join("pending_friend_requests.json"));
            let mut outgoing_requests = HashMap::new();
            let mut peers = HashMap::new();
            for request in &pending_friend_requests {
                outgoing_requests.insert(request.peer_id.clone(), request.request_id.clone());
                let mut peer = Peer::placeholder(&request.peer_id, "", 0, PeerSource::Friend);
                if !request.username.trim().is_empty() {
                    peer.username = request.username.clone();
                }
                if !request.device_name.trim().is_empty() {
                    peer.device_name = request.device_name.clone();
                }
                peer.request_pending = true;
                peers.insert(request.peer_id.clone(), peer);
            }

            let mut messages: HashMap<String, Vec<ChatMessage>> = HashMap::new();
            let chat_dir = data_dir.join("chat");
            if let Ok(entries) = std::fs::read_dir(&chat_dir) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    if path.extension().and_then(|value| value.to_str()) != Some("json") {
                        continue;
                    }
                    let Some(stem) = path.file_stem().and_then(|value| value.to_str()) else {
                        continue;
                    };
                    let list: Vec<ChatMessage> = state::load_json(&path);
                    if !list.is_empty() {
                        messages.insert(stem.to_string(), list);
                    }
                }
            }

            let media_server = tauri::async_runtime::block_on(media::start_media_server())
                .map_err(|error| format!("Could not start the local media server: {error}"))?;

            let inner = Arc::new(Inner {
                app: handle.clone(),
                data_dir: data_dir.clone(),
                identity: RwLock::new(identity),
                settings: RwLock::new(settings),
                library: RwLock::new(library),
                friends: RwLock::new(friends),
                activity: RwLock::new(activity),
                messages: RwLock::new(messages),
                rooms: RwLock::new(HashMap::new()),
                room_join_links: RwLock::new(HashMap::new()),
                active_room: RwLock::new(None),
                transfers: RwLock::new(Vec::new()),
                transfer_io: Mutex::new(HashMap::new()),
                transfer_timing: Mutex::new(HashMap::new()),
                peers: RwLock::new(peers),
                pending_invites: RwLock::new(Vec::new()),
                outgoing_requests: RwLock::new(outgoing_requests),
                pending_friend_requests: RwLock::new(pending_friend_requests),
                join_requests: RwLock::new(Vec::new()),
                network: RwLock::new(NetworkRuntime::default()),
                logs: Mutex::new(VecDeque::new()),
                started: Instant::now(),
                media_port: RwLock::new(Some(media_server.port)),
                media_token: RwLock::new(media_server.token),
                mdns: Mutex::new(None),
                mdns_fullname: Mutex::new(None),
                mdns_peers: Mutex::new(HashMap::new()),
                listener_task: Mutex::new(None),
                heartbeat_task: Mutex::new(None),
                discovery_task: Mutex::new(None),
                presence_task: Mutex::new(None),
                connections: RwLock::new(HashMap::new()),
                peer_stats: Mutex::new(HashMap::new()),
                pending_update: Mutex::new(None),
                downloaded_update: Mutex::new(None),
                mpv: Mutex::new(MpvState::default()),
                vlc: Mutex::new(crate::state::VlcState::default()),
                library_server: RwLock::new(LibraryRuntime::default()),
                download_jobs: Mutex::new(HashMap::new()),
                room_passwords: Mutex::new(HashMap::new()),
                join_waiters: Mutex::new(HashMap::new()),
                relay_tasks: Mutex::new(HashMap::new()),
                paused_peers: RwLock::new(std::collections::HashSet::new()),
                shutting_down: AtomicBool::new(false),
            });

            app.manage(AppState {
                inner: inner.clone(),
            });
            remote_media::init(inner.clone());

            match tauri::async_runtime::block_on(library_server::start(inner.clone())) {
                Ok(server) => {
                    *inner.library_server.write() = LibraryRuntime {
                        live_port: server.live_port,
                    };
                }
                Err(error) => inner.log(
                    "warn",
                    format!("Local library server did not start: {error}"),
                ),
            }

            inner.log(
                "info",
                format!(
                    "SeekPlay {} starting on {}",
                    APP_VERSION,
                    std::env::consts::OS
                ),
            );

            #[cfg(desktop)]
            if inner.settings.read().start_minimized {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.hide();
                }
            } else if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.set_focus();
            }
            #[cfg(mobile)]
            let _ = app.get_webview_window("main");

            #[cfg(desktop)]
            {
                let show_item =
                    MenuItem::with_id(app, "show", "Open SeekPlay", true, None::<&str>)?;
                let quit_item =
                    MenuItem::with_id(app, "quit", "Quit SeekPlay", true, None::<&str>)?;
                let tray_menu = Menu::with_items(app, &[&show_item, &quit_item])?;
                let mut tray = TrayIconBuilder::with_id("seekplay-tray")
                    .menu(&tray_menu)
                    .show_menu_on_left_click(false)
                    .tooltip("SeekPlay — Watch together. Stay connected.")
                    .on_menu_event(|app, event| match event.id.as_ref() {
                        "show" => show_main_window(app),
                        "quit" => app.exit(0),
                        _ => {}
                    })
                    .on_tray_icon_event(|tray, event| {
                        if let TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        } = event
                        {
                            show_main_window(tray.app_handle());
                        }
                    });
                if let Some(icon) = app.default_window_icon() {
                    tray = tray.icon(icon.clone());
                }
                tray.build(app)?;
            }

            let network_inner = inner.clone();
            tauri::async_runtime::spawn(async move {
                if let Err(error) = net::start(network_inner.clone()).await {
                    network_inner.log("error", format!("Network could not start: {error}"));
                    network_inner.toast("Network unavailable", &error, "danger");
                    network_inner.emit_state();
                }
            });

            #[cfg(desktop)]
            {
                let auto_check = inner.settings.read().updates.auto_check;
                if auto_check {
                    let update_inner = inner.clone();
                    tauri::async_runtime::spawn(async move {
                        tokio::time::sleep(Duration::from_secs(20)).await;
                        let _ = updater::check(update_inner, None).await;
                    });
                }
            }

            inner.emit_state();
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_snapshot,
            commands::save_settings,
            commands::complete_onboarding,
            commands::set_network_enabled,
            commands::restart_network,
            commands::refresh_peers,
            commands::add_manual_peer,
            commands::remove_manual_peer,
            commands::connect_peer,
            commands::disconnect_peer,
            commands::add_friend,
            commands::add_friend_by_id,
            commands::cancel_friend_request,
            commands::remove_friend,
            commands::toggle_favorite_friend,
            commands::block_peer,
            commands::respond_friend_request,
            commands::invite_friend_to_room,
            commands::create_room,
            commands::join_room,
            commands::leave_room,
            commands::close_room,
            commands::respond_join_request,
            commands::set_ready,
            commands::set_room_media,
            commands::add_to_queue,
            commands::remove_from_queue,
            commands::play_queue_item,
            commands::update_room,
            commands::playback_command,
            commands::report_playback_position,
            commands::get_subtitles,
            commands::get_subtitle_data,
            commands::get_subtitle_tracks,
            commands::save_screenshot,
            commands::save_video_screenshot,
            commands::send_chat,
            commands::get_room_messages,
            commands::set_typing,
            commands::edit_message,
            commands::delete_message,
            commands::toggle_reaction,
            gifs::search_gifs,
            gifs::download_gif,
            commands::add_media_folder,
            commands::remove_media_folder,
            commands::scan_library,
            commands::register_room_download,
            commands::toggle_favorite_media,
            commands::set_media_artwork,
            commands::import_avatar,
            commands::update_media_progress,
            commands::forget_media,
            commands::local_url,
            commands::room_stream_url,
            commands::respond_transfer,
            commands::pause_transfer,
            commands::resume_transfer,
            commands::cancel_transfer,
            commands::retry_transfer,
            commands::open_path,
            commands::open_url,
            commands::reveal_path,
            commands::player_command,
            commands::detect_players,
            commands::start_external_player,
            commands::external_player_command,
            commands::external_player_status,
            commands::stop_external_player,
            download::download_stream,
            download::cancel_download,
            commands::save_pasted_image,
            commands::check_update,
            commands::download_update,
            commands::install_update,
            commands::diagnostics_report,
            commands::clear_history,
            commands::reset_local_data,
        ])
        .build(tauri::generate_context!())
        .expect("SeekPlay could not be built");

    app.run(|handle, event| {
        if let tauri::RunEvent::Exit = event {
            if let Some(state) = handle.try_state::<AppState>() {
                state.inner.shutting_down.store(true, Ordering::Relaxed);
                let inner = state.inner.clone();
                mpv::stop(&inner);
                crate::players::stop(&inner);
                crate::relay::stop_all(&inner);
                tauri::async_runtime::block_on(async move {
                    net::stop(inner.clone()).await;
                });
            }
        }
    });
}

#[cfg(desktop)]
fn show_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}
