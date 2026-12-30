fn main() {
    println!("cargo:rerun-if-changed=../dist");
    println!("cargo:rerun-if-changed=../extension");
    #[cfg(feature = "desktop")]
    tauri_build::build()
}
