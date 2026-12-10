#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(debug_assertions)]
    if std::env::var_os("SEEKPLAY_RELAY_REPRO").is_some() {
        seekplay_lib::repro::run();
        return;
    }
    seekplay_lib::run()
}
