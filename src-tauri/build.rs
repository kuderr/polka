fn main() {
    println!("cargo:rerun-if-changed=../dist");
    println!("cargo:rerun-if-changed=../extension");
    #[cfg(feature = "desktop")]
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/reference/panel.m");
        cc::Build::new()
            .file("src/reference/panel.m")
            .flag("-fobjc-arc")
            .compile("polka_reference");
        println!("cargo:rustc-link-lib=framework=AppKit");
        println!("cargo:rustc-link-lib=framework=WebKit");
    }
    #[cfg(feature = "desktop")]
    tauri_build::build()
}
