fn main() {
    // Gera a permissão "allow-google-login" para o comando usado pelo site.
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(&["google_login"])),
    )
    .expect("falha ao preparar o build do Tauri");
}
