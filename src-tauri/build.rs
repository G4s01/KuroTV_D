fn main() {
    println!("cargo:rerun-if-env-changed=TAURI_SIGNING_PUBLIC_KEY");
    tauri_build::build()
}
