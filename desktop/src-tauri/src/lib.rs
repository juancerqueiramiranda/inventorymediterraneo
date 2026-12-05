//! Programa de Windows do Inventário Mediterrâneo.
//!
//! A janela carrega o sistema publicado no GitHub Pages, então toda atualização
//! do site chega no programa sem reinstalar. O Google não permite login dentro
//! de programas, por isso o comando `google_login` abre o navegador do computador,
//! espera a resposta num endereço local (127.0.0.1) e devolve o token ao sistema.

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::time::{Duration, Instant};

use tauri::{Manager, Url, WebviewUrl, WebviewWindowBuilder};

const SITE: &str = "https://juancerqueiramiranda.github.io/inventorymediterraneo/";
const SITE_ORIGIN: &str = "https://juancerqueiramiranda.github.io";
const SITE_PATH: &str = "/inventorymediterraneo/";
const LOGIN_TIMEOUT: Duration = Duration::from_secs(300);

/// Só navega dentro do sistema; qualquer outro endereço abre no navegador.
fn allowed_in_window(url: &Url) -> bool {
    if url.scheme() == "about" || url.scheme() == "data" {
        return true;
    }
    let origin = url.origin().ascii_serialization();
    if origin == SITE_ORIGIN && url.path().starts_with(SITE_PATH) {
        return true;
    }
    // Firebase (janelas internas do login por e-mail e senha)
    matches!(url.host_str(), Some(h) if h.ends_with(".firebaseapp.com"))
}

/// Abre no navegador principal do computador; se falhar, tenta o Chrome.
fn open_in_browser(url: &str) -> Result<(), String> {
    if open::that_detached(url).is_ok() {
        return Ok(());
    }
    for chrome in ["chrome", "chrome.exe", "google-chrome"] {
        if open::with_detached(url, chrome).is_ok() {
            return Ok(());
        }
    }
    Err("Não foi possível abrir o navegador.".into())
}

fn random_state() -> String {
    let mut bytes = [0u8; 24];
    getrandom::getrandom(&mut bytes).expect("gerador aleatório indisponível");
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(b) = u8::from_str_radix(&value[i + 1..i + 3], 16) {
                out.push(b);
                i += 3;
                continue;
            }
        }
        out.push(if bytes[i] == b'+' { b' ' } else { bytes[i] });
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn query_param(query: &str, key: &str) -> Option<String> {
    query.split('&').find_map(|pair| {
        let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
        (k == key).then(|| percent_decode(v))
    })
}

fn respond(stream: &mut TcpStream, status: &str, body: &str) {
    let page = format!(
        "<!DOCTYPE html><html lang=\"pt-BR\"><head><meta charset=\"UTF-8\"><title>Inventário Mediterrâneo</title></head>\
         <body style=\"font-family:Segoe UI,system-ui,sans-serif;background:#f4f7fa;color:#17222e;display:grid;place-items:center;min-height:100vh;margin:0\">\
         <div style=\"background:#fff;padding:2rem 2.5rem;border-radius:16px;box-shadow:0 8px 24px rgba(14,42,71,.08);text-align:center;max-width:420px\">{body}</div>\
         <script>setTimeout(function(){{window.close()}},1500)</script></body></html>"
    );
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n{page}",
        page.len()
    );
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();
}

/// Espera a página de login do navegador devolver o resultado.
fn wait_for_callback(listener: TcpListener, state: &str) -> Result<String, String> {
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let started = Instant::now();
    loop {
        if started.elapsed() > LOGIN_TIMEOUT {
            return Err("timeout".into());
        }
        match listener.accept() {
            Ok((mut stream, _)) => {
                let _ = stream.set_nonblocking(false);
                let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                let mut buf = [0u8; 8192];
                let n = stream.read(&mut buf).unwrap_or(0);
                let request = String::from_utf8_lossy(&buf[..n]);
                let target = request
                    .lines()
                    .next()
                    .and_then(|line| line.split_whitespace().nth(1))
                    .unwrap_or("/");
                let (path, query) = target.split_once('?').unwrap_or((target, ""));
                if path != "/callback" {
                    respond(&mut stream, "404 Not Found", "<p>Endereço inválido.</p>");
                    continue;
                }
                if query_param(query, "state").as_deref() != Some(state) {
                    respond(&mut stream, "400 Bad Request", "<p>Link de login inválido. Tente de novo pelo programa.</p>");
                    continue;
                }
                if let Some(error) = query_param(query, "error") {
                    respond(&mut stream, "200 OK", "<h2>Login cancelado</h2><p>Pode fechar esta aba e voltar ao programa.</p>");
                    return Err(error);
                }
                return match query_param(query, "token") {
                    Some(token) if !token.is_empty() => {
                        respond(
                            &mut stream,
                            "200 OK",
                            "<h2 style=\"margin-top:0\">Pronto!</h2><p>Você já pode fechar esta aba e voltar ao <strong>Inventário Mediterrâneo</strong>.</p>",
                        );
                        Ok(token)
                    }
                    _ => {
                        respond(&mut stream, "400 Bad Request", "<p>Não recebemos a confirmação. Tente de novo pelo programa.</p>");
                        Err("sem-token".into())
                    }
                };
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(150));
            }
            Err(e) => return Err(e.to_string()),
        }
    }
}

/// Chamado pelo site dentro do programa. Devolve o token do Google.
#[tauri::command]
async fn google_login(app: tauri::AppHandle) -> Result<String, String> {
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let state = random_state();
    let url = format!("{SITE}desktop-login.html?port={port}&state={state}");
    open_in_browser(&url)?;

    let result = tauri::async_runtime::spawn_blocking(move || wait_for_callback(listener, &state))
        .await
        .map_err(|e| e.to_string())?;

    // Traz a janela do programa de volta para a frente
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    result
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![google_login])
        .setup(|app| {
            let site: Url = SITE.parse().expect("endereço do site inválido");
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(site))
                .title("Inventário Mediterrâneo")
                .inner_size(1280.0, 820.0)
                .min_inner_size(380.0, 560.0)
                .center()
                .on_navigation(|url| {
                    if allowed_in_window(url) {
                        true
                    } else {
                        // Fora do sistema, só endereços https vão para o navegador.
                        // Qualquer outro tipo (file:, atalhos de outros programas etc.) é ignorado.
                        if url.scheme() == "https" {
                            let _ = open_in_browser(url.as_str());
                        }
                        false
                    }
                })
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Inventário Mediterrâneo");
}
