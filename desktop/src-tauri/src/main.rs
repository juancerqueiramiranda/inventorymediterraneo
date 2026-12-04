// Esconde a janela preta de console no Windows (versão final)
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    inventario_lib::run();
}
