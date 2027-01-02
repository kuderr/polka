use polka_core::{
    listener, local_addr,
    store::{default_dir, Library},
};
#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let command = std::env::args_os().nth(1);
    let command = command.as_deref().and_then(std::ffi::OsStr::to_str);
    if command == Some("--version") {
        println!("polka-server {}", env!("CARGO_PKG_VERSION"));
        return Ok(());
    }
    if command == Some("--mcp") {
        return polka_core::agents::serve_stdio().await;
    }
    if command == Some("--device") {
        #[cfg(target_os = "linux")]
        return polka_core::devices::command(
            &default_dir(),
            &std::env::args_os().skip(2).collect::<Vec<_>>(),
        );
        #[cfg(not(target_os = "linux"))]
        anyhow::bail!("Device management requires the standalone Linux server.");
    }
    let root = default_dir();
    let lib = Library::open(root)?;
    let socket = listener(&local_addr()).await?;
    let addr = socket.local_addr()?;
    if let Some(path) = std::env::var_os("POLKA_BACKUP_DIR").filter(|s| !s.is_empty()) {
        let backups = polka_core::snapshots::Manager::new(lib.clone(), Some(path.into()));
        tokio::spawn(backups.watch());
    }
    println!(
        "Полка · http://{addr}\nКлюч для входа в браузере находится в файле {}",
        lib.root.join("access.key").display()
    );
    if !addr.ip().is_loopback() {
        eprintln!(
            "Внешний доступ включён. Используйте закрытую сеть и HTTPS через обратный прокси."
        )
    }
    #[cfg(target_os = "linux")]
    return polka_core::serve_standalone(socket, lib).await;
    #[cfg(not(target_os = "linux"))]
    polka_core::serve(socket, lib).await
}
