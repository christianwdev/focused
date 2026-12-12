# Agent & Reviewer Guide

This file documents project invariants that automated linters and type checkers cannot enforce on their own.

## Verification Loop

Run the full check suite before finishing any change:

```bash
bun run check:all     # TS (oxlint, oxfmt, tsc, knip, bun test) + Rust (fmt, clippy, cargo test)
bun run build         # Full renderer + Windows release binary
```

Local checks are headless. Keep tests that create windows under `window_smoke` with `#[ignore]` so plain `cargo test` stays quiet. Windows CI runs the interactive suite for PRs and releases. Only run `bun run test:windows:visible` locally when the user explicitly asks for visible tests.

## Non-Negotiable Safety Invariants

1. **Protected processes & Riot Vanguard safety:** Never weaken `PROTECTED_PROCESSES` or `builtin_skip_if_running` in `src-rust/src/domain/validation.rs`. Focused must never terminate Windows system processes, itself, Riot Vanguard (`vgc.exe`/`vgtray.exe`/`vgk.sys`), or Riot launchers while an active Valorant/League match is running.
2. **Hosts-file injection safety:** Any domain written to Windows `hosts` must pass `is_safe_hosts_domain` (strict ASCII hostname labels, no whitespace, `#`, or newlines).
3. **Pure domain core:** `src-rust/src/domain/` is `#![forbid(unsafe_code)]` and must remain free of `windows-sys`, `tao`, `wry`, `std::fs`, and wall-clock calls so cross-platform tests and deterministic simulation keep working.
4. **Windows rendering constraints:**
   - Keep `WS_EX_LAYERED` **off** at 100% opacity (`win32::set_window_opacity`) — enabling it at 1.0 causes WebView2 DirectComposition freezes.
   - Keep window morphs top-left anchored (`SWP_NOMOVE` when shrinking) to avoid 1-frame DWM crop glitches.
5. **Persistence & wire compatibility:**
   - Preserve `%APPDATA%\lockin-app\data\lockin-data.json`, `# >>> LOCKIN-SITE-BLOCK-START` hosts markers, and `AppState` JSON field names so existing installs and Cloud Sync clients stay compatible.
   - Never trigger Cloud Sync pushes on 1-second timer or app-usage counter ticks (`stateSyncFingerprint` intentionally excludes live counters).
6. **Frontend boundaries:** Components under `src/components/` must not access `window.lockin` or import `src/bridge/*` directly; wire native actions through `App.tsx` or hooks.
