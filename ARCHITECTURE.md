# Architecture

Focused is a native Windows desktop application built with a **Functional Core, Imperative Shell** architecture in Rust paired with an embedded React + TypeScript frontend served via a custom `wry` (`WebView2`) protocol.

## High-Level Data Flow

```mermaid
flowchart LR
  subgraph WebView2["React + TypeScript Renderer (src/)"]
    UI["Components (Checklist / Focus / Guard / Modal)"]
    Hooks["Hooks (useCloudSync / useWindowMorph / usePointerDrag)"]
    Utils["Pure Utils (taskNotes / tags / format / syncClient)"]
    Bridge["Typed Bridge (src/bridge/focusedApi.ts)"]
    UI --> Hooks
    UI --> Utils
    Hooks --> Bridge
  end

  subgraph Shell["Windows Imperative Shell (src-rust/src/)"]
    Main["main.rs + bridge.rs + window.rs (EventLoop + WebView2 + SideEffect executor)"]
    Win32["win32.rs (ToolHelp / EnumWindows / MoveFileExW / UAC hosts)"]
    Store["store.rs (Atomic JSON persistence + error log)"]
    Tray["tray.rs (RGBA icon + system tray menu)"]
  end

  subgraph Core["Pure Domain Library (#![forbid(unsafe_code)])"]
    IPC["domain/ipc.rs + domain/commands.rs (IpcCommand + dispatch)"]
    Guard["domain/guard.rs (Timer + GuardExecutor trait)"]
    Models["domain/models.rs (Wire-compatible invariant types)"]
    Val["domain/validation.rs (Protected processes + hosts safety)"]
    Inv["domain/invariants.rs (Debug/test state invariant checker)"]
  end

  Bridge <-->|"JSON IPC (IpcEnvelope)"| Main
  Main --> IPC
  Main --> Guard
  Main --> Win32
  Main --> Store
  Main --> Tray
  IPC --> Models
  IPC --> Val
  IPC --> Inv
  Guard --> Models
  Guard --> Val
  Guard --> Inv
  Win32 -.->|"implements GuardExecutor"| Guard
```

## Design Principles

### 1. Safe Functional Core (`#![forbid(unsafe_code)]`)

- `src-rust/src/lib.rs` exposes `focused::domain` with zero `unsafe`, zero Win32 FFI, and zero filesystem or wall-clock calls.
- All domain transitions run through pure functions (`dispatch_domain_command`, `tick_timer`, `tick_guard`) that return explicit `SideEffect` values for the Windows shell (`main.rs` / `bridge.rs`) to execute.
- Because `focused::domain` has no OS dependencies, the full Rust integration, property-based, and deterministic simulation test suites compile and run cross-platform (Linux CI & Windows).
- All `unsafe` FFI is quarantined to `src-rust/src/win32.rs` (and the dedicated hotkey thread in `src-rust/src/window.rs`), enforced by `clippy::undocumented_unsafe_blocks`.

### 2. Making Illegal States Unrepresentable

- `LockdownState` uses `LockdownPhase::{Inactive, Active { ends_at }}` serialized via a wire adapter (`LockdownWire`) — making `{ active: true, endsAt: null }` unrepresentable in memory while maintaining 100% JSON compatibility with existing data files and Cloud Sync.
- `AppBlockPolicy` replaces the overloaded `Option<u64>` (`None` / `Some(0)` / `Some(n)`) with an exhaustive enum (`FocusOnly`, `AlwaysBlock`, `DailyCapMinutes(u64)`) and explicit `is_weakened_by` checks for Strict Lockdown.
- `AppSettings` stores `view_mode: ViewMode` as the single source of truth and derives the legacy `compactMode` wire boolean on serialization.
- All 31 IPC methods deserialize into a single typed enum `IpcCommand` via `IpcEnvelope`, removing ad-hoc `serde_json::Value` string indexing.

### 3. Windows Platform Engineering

- **WebView2 DirectComposition & `WS_EX_LAYERED`:** At 100% opacity, `WS_EX_LAYERED` is kept off so WebView2's GPU compositor never stalls.
- **Zero-Tear Morphing (`SWP_NOMOVE`):** Morphing between the full HUD and the compact pill anchors to top-left so Windows DWM never shifts the swapchain origin mid-transition.
- **Atomic Persistence:** `store.rs` writes to `.json.tmp` and swaps via `MoveFileExW(MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)` so crashes never corrupt `lockin-data.json`.
- **Defense-in-Depth Process Safety:** Critical Windows system processes, `focused.exe`, and Riot Vanguard (`vgc.exe`, `vgtray.exe`, `vgk.sys`) are blocked at validation, state normalization, guard evaluation, AND Win32 termination. Riot launchers also carry built-in active-match exclusions (`valorant-win64-shipping.exe`, `league of legends.exe`) enforced regardless of how a rule was created.

### 4. Verification Stack

| Layer                    | Tooling                                                                             | What it verifies                                                                                                                               |
| ------------------------ | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Static analysis (TS)     | `oxlint --type-aware`, `oxfmt`, `tsc` (strict + `noUncheckedIndexedAccess`), `knip` | Type safety, dead code, architectural import boundaries (`shared/`, `src/utils/`, `src/components/`)                                           |
| Static analysis (Rust)   | `rustfmt`, `clippy --all-targets -D warnings`, `#![forbid(unsafe_code)]` on core    | Zero warnings, documented `// SAFETY:` invariants on all FFI                                                                                   |
| Integration & Contract   | `cargo test`, `bun test`                                                            | Strict lockdown tamper resistance, guard rules, rollover, migrations, HTTP sync & CSRF rotation                                                |
| Property-based           | `proptest` (Rust), `fast-check` (TS)                                                | Process protection under arbitrary input, hosts-file injection prevention, wire round-trips, note parser idempotence                           |
| Deterministic Simulation | `src-rust/tests/property_and_simulation.rs`                                         | 50 seeded runs × 400 interleaved commands, ticks, process launches, active matches, and midnight rollovers with invariant checks on every step |
| Formal Specification     | `specs/LockdownGuard.tla`                                                           | TLA+ state-machine specification of lockdown monotonicity and process-termination safety                                                       |
