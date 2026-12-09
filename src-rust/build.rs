use std::collections::BTreeMap;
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

fn push_utf16_nul(out: &mut Vec<u8>, s: &str) {
    for unit in s.encode_utf16() {
        out.extend_from_slice(&unit.to_le_bytes());
    }
    out.extend_from_slice(&0u16.to_le_bytes());
}

fn align4(buf: &mut Vec<u8>) {
    while !buf.len().is_multiple_of(4) {
        buf.push(0);
    }
}

fn build_version_node(
    key: &str,
    w_type: u16,
    value_len_field: u16,
    value: &[u8],
    children: &[Vec<u8>],
) -> Vec<u8> {
    let mut node = Vec::new();
    node.extend_from_slice(&0u16.to_le_bytes()); // wLength placeholder
    node.extend_from_slice(&value_len_field.to_le_bytes());
    node.extend_from_slice(&w_type.to_le_bytes());
    push_utf16_nul(&mut node, key);
    if !value.is_empty() {
        align4(&mut node);
        node.extend_from_slice(value);
    }
    for child in children {
        align4(&mut node);
        node.extend_from_slice(child);
    }
    let total_len = node.len() as u16;
    node[0..2].copy_from_slice(&total_len.to_le_bytes());
    node
}

fn build_string_entry(key: &str, value: &str) -> Vec<u8> {
    let mut val_bytes = Vec::new();
    push_utf16_nul(&mut val_bytes, value);
    let utf16_words = (val_bytes.len() / 2) as u16;
    build_version_node(key, 1, utf16_words, &val_bytes, &[])
}

fn build_vs_version_info(major: u16, minor: u16, patch: u16) -> Vec<u8> {
    let file_ver_str = format!("{major}.{minor}.{patch}.0");
    let prod_ver_str = format!("{major}.{minor}.{patch}");

    // VS_FIXEDFILEINFO (52 bytes)
    let mut fixed = Vec::with_capacity(52);
    let ver_ms = (u32::from(major) << 16) | u32::from(minor);
    let ver_ls = u32::from(patch) << 16;
    for word in [
        0xFEEF_04BDu32, // dwSignature
        0x0001_0000,    // dwStrucVersion
        ver_ms,         // dwFileVersionMS
        ver_ls,         // dwFileVersionLS
        ver_ms,         // dwProductVersionMS
        ver_ls,         // dwProductVersionLS
        0x0000_003F,    // dwFileFlagsMask
        0x0000_0000,    // dwFileFlags
        0x0004_0004,    // dwFileOS (VOS_NT_WINDOWS32)
        0x0000_0001,    // dwFileType (VFT_APP)
        0x0000_0000,    // dwFileSubtype
        0x0000_0000,    // dwFileDateMS
        0x0000_0000,    // dwFileDateLS
    ] {
        fixed.extend_from_slice(&word.to_le_bytes());
    }

    // StringTable "040904b0" (en-US, UTF-16). `FileDescription` is what Task Manager displays.
    let string_entries = vec![
        build_string_entry("CompanyName", "Focused"),
        build_string_entry("FileDescription", "Focused"),
        build_string_entry("FileVersion", &file_ver_str),
        build_string_entry("InternalName", "Focused"),
        build_string_entry("LegalCopyright", "MIT License"),
        build_string_entry("OriginalFilename", "Focused.exe"),
        build_string_entry("ProductName", "Focused"),
        build_string_entry("ProductVersion", &prod_ver_str),
    ];
    let string_table = build_version_node("040904b0", 1, 0, &[], &string_entries);
    let string_file_info = build_version_node("StringFileInfo", 1, 0, &[], &[string_table]);

    let translation_val = [0x09u8, 0x04, 0xB0, 0x04]; // 0x0409 en-US, 0x04B0 Unicode
    let translation = build_version_node("Translation", 0, 4, &translation_val, &[]);
    let var_file_info = build_version_node("VarFileInfo", 1, 0, &[], &[translation]);

    build_version_node(
        "VS_VERSION_INFO",
        0,
        fixed.len() as u16,
        &fixed,
        &[string_file_info, var_file_info],
    )
}

fn parse_ico(bytes: &[u8]) -> Option<(Vec<u8>, Vec<Vec<u8>>)> {
    if bytes.len() < 6 {
        return None;
    }
    let count = u16::from_le_bytes([bytes[4], bytes[5]]) as usize;
    if count == 0 || bytes.len() < 6 + count * 16 {
        return None;
    }

    let mut group_icon = Vec::with_capacity(6 + count * 14);
    group_icon.extend_from_slice(&bytes[0..6]);
    let mut icon_images = Vec::with_capacity(count);

    for i in 0..count {
        let entry_off = 6 + i * 16;
        let size =
            u32::from_le_bytes(bytes[entry_off + 8..entry_off + 12].try_into().ok()?) as usize;
        let data_off =
            u32::from_le_bytes(bytes[entry_off + 12..entry_off + 16].try_into().ok()?) as usize;
        if data_off + size > bytes.len() {
            return None;
        }
        group_icon.extend_from_slice(&bytes[entry_off..entry_off + 12]);
        group_icon.extend_from_slice(&((i + 1) as u16).to_le_bytes());
        icon_images.push(bytes[data_off..data_off + size].to_vec());
    }

    Some((group_icon, icon_images))
}

/// Emits a pure-Rust Windows COFF `.obj` containing a `.rsrc` section so both MSVC (`link.exe`)
/// and GNU (`ld.lld`) embed the app icon and `VS_VERSIONINFO` without needing `rc.exe`/`windres`.
fn build_windows_rsrc_coff(
    target_arch: &str,
    resources: &BTreeMap<u32, BTreeMap<u32, Vec<u8>>>,
) -> Vec<u8> {
    let (machine, reloc_type): (u16, u16) = match target_arch {
        "x86" => (0x014C, 0x0007), // IMAGE_FILE_MACHINE_I386 / IMAGE_REL_I386_DIR32NB
        "aarch64" => (0xAA64, 0x0002), // IMAGE_FILE_MACHINE_ARM64 / IMAGE_REL_ARM64_ADDR32NB
        _ => (0x8664, 0x0003),     // IMAGE_FILE_MACHINE_AMD64 / IMAGE_REL_AMD64_ADDR32NB
    };

    const LANG_EN_US: u32 = 0x0409;
    let type_count = resources.len();
    let total_items: usize = resources.values().map(BTreeMap::len).sum();

    // Compute exact section-relative offsets for every resource directory and leaf data entry.
    let root_dir_size = 16 + type_count * 8;
    let mut cursor = root_dir_size;

    let mut type_dir_offsets = Vec::with_capacity(type_count);
    for id_map in resources.values() {
        type_dir_offsets.push(cursor);
        cursor += 16 + id_map.len() * 8;
    }

    let mut lang_dir_offsets = Vec::with_capacity(total_items);
    for _ in 0..total_items {
        lang_dir_offsets.push(cursor);
        cursor += 16 + 8;
    }

    let data_entries_start = cursor;
    cursor += total_items * 16;

    let mut payload_offsets = Vec::with_capacity(total_items);
    for id_map in resources.values() {
        for payload in id_map.values() {
            while !cursor.is_multiple_of(4) {
                cursor += 1;
            }
            payload_offsets.push(cursor);
            cursor += payload.len();
        }
    }
    while !cursor.is_multiple_of(4) {
        cursor += 1;
    }

    let mut rsrc = Vec::with_capacity(cursor);
    let write_dir_header = |buf: &mut Vec<u8>, id_entries: u16| {
        buf.extend_from_slice(&0u32.to_le_bytes()); // Characteristics
        buf.extend_from_slice(&0u32.to_le_bytes()); // TimeDateStamp
        buf.extend_from_slice(&0u16.to_le_bytes()); // MajorVersion
        buf.extend_from_slice(&0u16.to_le_bytes()); // MinorVersion
        buf.extend_from_slice(&0u16.to_le_bytes()); // NumberOfNamedEntries
        buf.extend_from_slice(&id_entries.to_le_bytes()); // NumberOfIdEntries
    };

    // Level 1: Resource Type directory
    write_dir_header(&mut rsrc, type_count as u16);
    for (idx, &res_type) in resources.keys().enumerate() {
        rsrc.extend_from_slice(&res_type.to_le_bytes());
        rsrc.extend_from_slice(&(0x8000_0000u32 | type_dir_offsets[idx] as u32).to_le_bytes());
    }

    // Level 2: Resource ID directories
    let mut item_idx = 0usize;
    for id_map in resources.values() {
        write_dir_header(&mut rsrc, id_map.len() as u16);
        for &res_id in id_map.keys() {
            rsrc.extend_from_slice(&res_id.to_le_bytes());
            rsrc.extend_from_slice(
                &(0x8000_0000u32 | lang_dir_offsets[item_idx] as u32).to_le_bytes(),
            );
            item_idx += 1;
        }
    }

    // Level 3: Language directories (en-US)
    for idx in 0..total_items {
        write_dir_header(&mut rsrc, 1);
        rsrc.extend_from_slice(&LANG_EN_US.to_le_bytes());
        let data_entry_off = (data_entries_start + idx * 16) as u32;
        rsrc.extend_from_slice(&data_entry_off.to_le_bytes());
    }

    // Leaf IMAGE_RESOURCE_DATA_ENTRY records + RVA relocations
    let mut relocations = Vec::with_capacity(total_items * 10);
    let mut flat_idx = 0usize;
    for id_map in resources.values() {
        for payload in id_map.values() {
            let entry_off = rsrc.len() as u32;
            rsrc.extend_from_slice(&(payload_offsets[flat_idx] as u32).to_le_bytes());
            rsrc.extend_from_slice(&(payload.len() as u32).to_le_bytes());
            rsrc.extend_from_slice(&0u32.to_le_bytes()); // CodePage
            rsrc.extend_from_slice(&0u32.to_le_bytes()); // Reserved

            relocations.extend_from_slice(&entry_off.to_le_bytes()); // VirtualAddress
            relocations.extend_from_slice(&0u32.to_le_bytes()); // SymbolTableIndex (.rsrc)
            relocations.extend_from_slice(&reloc_type.to_le_bytes());
            flat_idx += 1;
        }
    }

    // Resource payloads (4-byte aligned)
    for id_map in resources.values() {
        for payload in id_map.values() {
            align4(&mut rsrc);
            rsrc.extend_from_slice(payload);
        }
    }
    align4(&mut rsrc);

    // Assemble COFF object file
    let raw_data_ptr = 60u32; // 20-byte COFF header + 40-byte section header
    let reloc_ptr = raw_data_ptr + rsrc.len() as u32;
    let symtab_ptr = reloc_ptr + relocations.len() as u32;

    let mut obj = Vec::with_capacity(symtab_ptr as usize + 22);
    // COFF File Header (20 bytes)
    obj.extend_from_slice(&machine.to_le_bytes());
    obj.extend_from_slice(&1u16.to_le_bytes()); // NumberOfSections
    obj.extend_from_slice(&0u32.to_le_bytes()); // TimeDateStamp
    obj.extend_from_slice(&symtab_ptr.to_le_bytes());
    obj.extend_from_slice(&1u32.to_le_bytes()); // NumberOfSymbols
    obj.extend_from_slice(&0u16.to_le_bytes()); // SizeOfOptionalHeader
    obj.extend_from_slice(&0u16.to_le_bytes()); // Characteristics

    // Section Header `.rsrc` (40 bytes)
    obj.extend_from_slice(b".rsrc\0\0\0");
    obj.extend_from_slice(&0u32.to_le_bytes()); // VirtualSize
    obj.extend_from_slice(&0u32.to_le_bytes()); // VirtualAddress
    obj.extend_from_slice(&(rsrc.len() as u32).to_le_bytes());
    obj.extend_from_slice(&raw_data_ptr.to_le_bytes());
    obj.extend_from_slice(&reloc_ptr.to_le_bytes());
    obj.extend_from_slice(&0u32.to_le_bytes()); // PointerToLinenumbers
    obj.extend_from_slice(&(total_items as u16).to_le_bytes());
    obj.extend_from_slice(&0u16.to_le_bytes()); // NumberOfLinenumbers
    obj.extend_from_slice(&0x4000_0040u32.to_le_bytes()); // INITIALIZED_DATA | MEM_READ

    obj.extend_from_slice(&rsrc);
    obj.extend_from_slice(&relocations);

    // Symbol Table: 1 STATIC section symbol for `.rsrc` (18 bytes) + empty string table (4 bytes)
    obj.extend_from_slice(b".rsrc\0\0\0");
    obj.extend_from_slice(&0u32.to_le_bytes()); // Value
    obj.extend_from_slice(&1i16.to_le_bytes()); // SectionNumber (1-based)
    obj.extend_from_slice(&0u16.to_le_bytes()); // Type
    obj.push(3u8); // IMAGE_SYM_CLASS_STATIC
    obj.push(0u8); // NumberOfAuxSymbols
    obj.extend_from_slice(&4u32.to_le_bytes()); // String table size

    obj
}

fn emit_windows_resources(manifest_dir: &str, out_dir: &str) {
    let ico_path = Path::new(manifest_dir)
        .join("..")
        .join("assets")
        .join("focused.ico");
    println!("cargo:rerun-if-changed={}", ico_path.display());

    let mut resources: BTreeMap<u32, BTreeMap<u32, Vec<u8>>> = BTreeMap::new();

    if let Ok(ico_bytes) = fs::read(&ico_path) {
        if let Some((group_icon, icon_images)) = parse_ico(&ico_bytes) {
            let icon_map = resources.entry(3).or_default(); // RT_ICON
            for (idx, img) in icon_images.into_iter().enumerate() {
                icon_map.insert((idx + 1) as u32, img);
            }
            resources.entry(14).or_default().insert(1, group_icon); // RT_GROUP_ICON
        }
    }

    let major = env::var("CARGO_PKG_VERSION_MAJOR")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(2);
    let minor = env::var("CARGO_PKG_VERSION_MINOR")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(0);
    let patch = env::var("CARGO_PKG_VERSION_PATCH")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(0);
    resources
        .entry(16)
        .or_default()
        .insert(1, build_vs_version_info(major, minor, patch)); // RT_VERSION

    let target_arch = env::var("CARGO_CFG_TARGET_ARCH").unwrap_or_else(|_| "x86_64".into());
    let obj_bytes = build_windows_rsrc_coff(&target_arch, &resources);
    let obj_path = Path::new(out_dir).join("focused_resources.o");
    fs::write(&obj_path, obj_bytes).unwrap();

    println!("cargo:rustc-link-arg-bin=focused={}", obj_path.display());
}

fn main() {
    let manifest_dir = env::var("CARGO_MANIFEST_DIR").unwrap();
    let out_dir = env::var("OUT_DIR").unwrap();
    let dist_dir = Path::new(&manifest_dir).join("..").join("dist");
    println!("cargo:rerun-if-changed={}", dist_dir.display());

    let mut files = Vec::new();
    collect_files(&dist_dir, &dist_dir, &mut files);

    let mut code = String::from(
        "pub fn get_asset(path: &str) -> Option<(&'static [u8], &'static str)> {\n    match path {\n",
    );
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

    fs::write(Path::new(&out_dir).join("embedded_assets.rs"), code).unwrap();

    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        emit_windows_resources(&manifest_dir, &out_dir);
    }
}
