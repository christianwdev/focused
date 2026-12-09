use std::env;
use std::fs;
use std::path::Path;

fn collect_files(base: &Path, dir: &Path, out: &mut Vec<(String, String)>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_files(base, &path, out);
        } else if path.is_file() {
            let rel = path
                .strip_prefix(base)
                .unwrap()
                .to_string_lossy()
                .replace('\\', "/");
            let abs = fs::canonicalize(&path).unwrap_or(path);
            let abs_str = abs
                .to_string_lossy()
                .trim_start_matches(r"\\?\")
                .to_string();
            out.push((rel, abs_str));
        }
    }
}

fn main() {
    let manifest_dir = env::var("CARGO_MANIFEST_DIR").unwrap();
    let dist_dir = Path::new(&manifest_dir).join("..").join("dist");
    println!("cargo:rerun-if-changed={}", dist_dir.display());

    let mut files = Vec::new();
    collect_files(&dist_dir, &dist_dir, &mut files);

    let mut code = String::from("pub fn get_asset(path: &str) -> Option<(&'static [u8], &'static str)> {\n    match path {\n");
    for (rel, abs) in &files {
        let mime = if rel.ends_with(".html") {
            "text/html; charset=utf-8"
        } else if rel.ends_with(".js") {
            "application/javascript; charset=utf-8"
        } else if rel.ends_with(".css") {
            "text/css; charset=utf-8"
        } else if rel.ends_with(".svg") {
            "image/svg+xml"
        } else if rel.ends_with(".png") {
            "image/png"
        } else {
            "application/octet-stream"
        };
        code.push_str(&format!(
            "        {:?} => Some((include_bytes!({:?}), {:?})),\n",
            rel, abs, mime
        ));
    }
    code.push_str("        _ => None,\n    }\n}\n");

    let out_dir = env::var("OUT_DIR").unwrap();
    fs::write(Path::new(&out_dir).join("embedded_assets.rs"), code).unwrap();
}
