use polka_core::{
    listener, local_addr, serve,
    store::{default_dir, Library},
};
#[tokio::main]
async fn main() -> anyhow::Result<()> {
    if std::env::args_os().nth(1).is_some_and(|s| s == "--mcp") {
        return polka_core::agents::serve_stdio().await;
    }
    let root = default_dir();
    let lib = Library::open(root)?;
    let socket = listener(&local_addr(), false).await?;
    let addr = socket.local_addr()?;
    println!(
        "Полка · http://{addr}\nКлюч для входа в браузере находится в файле {}",
        lib.root.join("access.key").display()
    );
    if !addr.ip().is_loopback() {
        eprintln!(
            "Внешний доступ включён. Используйте закрытую сеть и HTTPS через обратный прокси."
        )
    }
    serve(socket, lib).await
}
