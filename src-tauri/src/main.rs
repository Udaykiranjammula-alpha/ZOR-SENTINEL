#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Manager, RunEvent, WindowEvent};

struct BackendGuard(Mutex<Option<Child>>);

fn port_open(port: u16) -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    TcpStream::connect_timeout(&addr, Duration::from_millis(250)).is_ok()
}

fn spawn_local_backend() -> Option<Child> {
    if port_open(8765) {
        return None;
    }
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .map(|p| p.to_path_buf())
        .unwrap_or_else(|| PathBuf::from("."));
    let venv_py = root.join("backend").join(".venv").join("Scripts").join("python.exe");
    let backend_dir = root.join("backend");
    if !venv_py.exists() {
        return None;
    }
    let child = Command::new(venv_py)
        .args(["-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8765"])
        .current_dir(backend_dir)
        .spawn()
        .ok();

    if child.is_some() {
        let deadline = Instant::now() + Duration::from_secs(20);
        while Instant::now() < deadline && !port_open(8765) {
            std::thread::sleep(Duration::from_millis(250));
        }
    }
    child
}

fn stop_owned_backend(state: &BackendGuard) {
    if let Ok(mut guard) = state.0.lock() {
        if let Some(mut child) = guard.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

fn main() {
    let child = spawn_local_backend();

    let app = tauri::Builder::default()
        .manage(BackendGuard(Mutex::new(child)))
        .setup(|app| {
            let show_item = MenuItem::with_id(app, "show", "Show ZOR Sentinel", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit ZOR Sentinel", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &quit_item])?;

            let mut tray = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("ZOR Sentinel - Hardware Monitor")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                    }
                    "quit" => {
                        let guard = app.state::<BackendGuard>();
                        stop_owned_backend(&guard);
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        if let Some(win) = tray.app_handle().get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray = tray.icon(icon);
            }
            tray.build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let _ = window.hide();
                api.prevent_close();
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building ZOR Sentinel Tauri shell");

    app.run(|app_handle, event| {
        if matches!(event, RunEvent::Exit) {
            let guard = app_handle.state::<BackendGuard>();
            stop_owned_backend(&guard);
        }
    });
}
