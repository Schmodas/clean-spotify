// Clean Spotify als Desktop-App: das Fenster lädt einfach die Live-Seite,
// damit jede Änderung an der Web-Version sofort auch hier ankommt.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("Clean Spotify konnte nicht starten");
}
