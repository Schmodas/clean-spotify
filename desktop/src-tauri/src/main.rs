// Clean Spotify als Desktop-App: das Fenster lädt einfach die Live-Seite,
// damit jede Änderung an der Web-Version sofort auch hier ankommt.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::WebviewWindowBuilder;

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let conf = app.config().app.windows[0].clone();
            WebviewWindowBuilder::from_config(app.handle(), &conf)?
                // sagt der Seite, dass sie in der Desktop-App läuft (z. B. Vollbild-Knopf ausblenden)
                .initialization_script("window.__CS_DESKTOP = true;")
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Clean Spotify konnte nicht starten");
}
