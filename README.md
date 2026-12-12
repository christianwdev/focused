# Focused

Lightweight native Windows desktop app for always-on-top task checklists, focus timers, distraction blocking, and multi-device cloud sync — built with a pure **Rust** domain core (`#![forbid(unsafe_code)]`), a thin native Windows shell (**`tao` + `wry` + `tray-icon` + `windows-sys`**), and an embedded **React + TypeScript + Vite** frontend.

## Features

- **Always-on-top HUD & Compact Pill** — smoothly morphs between a full checklist/focus window and a pinned top-bar pill with a scrollable up-next drawer. Hover a task or tab to it to reveal the drag handle and Focus button. Clicking the title also starts focus.
- **Focus Timer & Session Stats** — Sprint countdown and stopwatch modes with per-task totals for today and all time, a 7-day chart, and streak tracking. Switching tasks starts a fresh timer for the next task. Sessions of at least five seconds appear in the log.
- **Repeat schedules** let you reopen tasks and reset their steps daily, on weekdays, on weekends, or on selected days. Open a task and choose Repeat.
- **Distraction Guard & Strict Lockdown** — zero-admin process and browser-tab blocking, optional OS `hosts` sync, tamper-resistant Strict Lockdown, and built-in anti-cheat / active-match safety exclusions.
- **Cloud Sync** — optional multi-device sync with configurable API endpoint (defaults to `https://focused-api.christianw.dev`).

## Architecture & Verification

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the module diagram, Windows rendering notes, and design invariants.

Focused uses a layered verification stack:

- **Static analysis:** TypeScript 7 (`strict` + `noUncheckedIndexedAccess`), `oxlint --type-aware` with import-boundary rules, `oxfmt`, `knip`, `rustfmt`, and `clippy --all-targets -D warnings` (including `undocumented_unsafe_blocks`).
- **Tests:** Rust domain integration tests, `proptest` property tests, a 20,000-step seeded **Deterministic Simulation Test**, and `bun test` + `fast-check` frontend suites.
- **Formal spec:** TLA+ model of the Lockdown + Guard state machine in [`specs/LockdownGuard.tla`](./specs/LockdownGuard.tla).

The Windows workflow test runs in local checks, on pull requests and before publishing a release. It uses the bundled renderer and temporary storage, with no guard workers or cloud login. It checks both pin controls, tray visibility after an external restore, task priority, tags, recurrence, navigation, and compact reordering and focus. To reproduce a regression, add the interaction to `src-rust/src/window_smoke.js` and assert native state in `window_smoke.rs`. Keep timer and schedule edge cases in the deterministic Rust tests.

## Development

Requires [Bun](https://bun.sh) and a Rust toolchain (MSVC or GNU on Windows; Linux/macOS can run all frontend and pure Rust core checks).

```bash
bun install
bun run check:all   # Frontend and Rust suites, then WebView2 on a Windows desktop
bun run build       # Build renderer + native Windows release binary
```

Deploy to `%USERPROFILE%\Focused\Focused.exe`:

```bash
bun run deploy
```

## License

[MIT](./LICENSE)
