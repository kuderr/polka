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
        println!("cargo:rerun-if-changed=src/screenshot_text/vision.m");
        cc::Build::new()
            .file("src/screenshot_text/vision.m")
            .flag("-fobjc-arc")
            .compile("polka_vision");
        for framework in ["Vision", "Foundation", "ImageIO", "CoreGraphics"] {
            println!("cargo:rustc-link-lib=framework={framework}");
        }
    }
    #[cfg(feature = "desktop")]
    tauri_build::build()
}
