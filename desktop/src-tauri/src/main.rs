// Clean Spotify als Desktop-App: das Fenster lädt einfach die Live-Seite,
// damit jede Änderung an der Web-Version sofort auch hier ankommt.
// Änderungen am Fenster selbst kommen über den eingebauten Updater.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::WebviewWindowBuilder;
use tauri_plugin_updater::UpdaterExt;

/// Setzt das Fenster- und Taskleisten-Symbol direkt über Windows (großes + kleines Symbol).
/// `bgra`: Pixel von oben nach unten, je 4 Byte (Blau, Grün, Rot, Alpha).
#[tauri::command]
fn set_disc_icon(window: tauri::WebviewWindow, bgra: Vec<u8>, size: u32) -> Result<(), String> {
    if size == 0 || bgra.len() != (size * size * 4) as usize {
        return Err("falsche Bildgröße".into());
    }
    #[cfg(windows)]
    {
        use std::sync::atomic::{AtomicIsize, Ordering};
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            CreateIcon, DestroyIcon, SendMessageW, ICON_BIG, ICON_SMALL, WM_SETICON,
        };
        static LAST: AtomicIsize = AtomicIsize::new(0);
        let hwnd = window.hwnd().map_err(|e| e.to_string())?.0 as _;
        let mask = vec![0u8; ((size + 15) / 16 * 2 * size) as usize];
        let icon = unsafe {
            CreateIcon(std::ptr::null_mut(), size as i32, size as i32, 1, 32, mask.as_ptr(), bgra.as_ptr())
        };
        if icon.is_null() {
            return Err("Symbol konnte nicht erzeugt werden".into());
        }
        unsafe {
            SendMessageW(hwnd, WM_SETICON, ICON_BIG as usize, icon as isize);
            SendMessageW(hwnd, WM_SETICON, ICON_SMALL as usize, icon as isize);
        }
        let old = LAST.swap(icon as isize, Ordering::SeqCst);
        if old != 0 {
            unsafe { DestroyIcon(old as _) };
        }
    }
    #[cfg(not(windows))]
    let _ = window;
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![set_disc_icon])
        .setup(|app| {
            let conf = app.config().app.windows[0].clone();
            WebviewWindowBuilder::from_config(app.handle(), &conf)?
                // sagt der Seite, dass sie in der Desktop-App läuft
                .initialization_script("window.__CS_DESKTOP = true;")
                .build()?;

            // beim Start leise nach einer neuen Version schauen und sie gleich installieren
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                if let Ok(updater) = handle.updater() {
                    if let Ok(Some(update)) = updater.check().await {
                        if update.download_and_install(|_, _| {}, || {}).await.is_ok() {
                            handle.restart();
                        }
                    }
                }
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Clean Spotify konnte nicht starten");
}
