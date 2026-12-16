// Clean Spotify als Desktop-App: das Fenster lädt einfach die Live-Seite,
// damit jede Änderung an der Web-Version sofort auch hier ankommt.
// Änderungen am Fenster selbst kommen über den eingebauten Updater.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::WebviewWindowBuilder;
use tauri_plugin_updater::UpdaterExt;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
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
