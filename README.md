# Focused

Lightweight native Windows desktop app for always-on-top task checklists, focus timers, distraction blocking, and multi-device cloud sync — built with a pure **Rust** domain core (`#![forbid(unsafe_code)]`), a thin native Windows shell (**`tao` + `wry` + `tray-icon` + `windows-sys`**), and an embedded **React + TypeScript + Vite** frontend.

## Features

- **Always-on-top HUD & Compact Pill** — smoothly morphs between a full checklist/focus window and a pinned top-bar pill with a scrollable up-next drawer. Hover a task or tab to it to reveal the drag handle and Focus button. Clicking the title also starts focus.
- **Focus Timer & Session Stats** — Sprint countdown and stopwatch modes with per-task totals for today and all time, a 7-day chart, and streak tracking. Switching tasks starts a fresh timer for the next task. Sessions of at least five seconds appear in the log.
- **Repeat schedules** let you reopen tasks and reset their steps daily, on weekdays, on weekends, or on selected days. Open a task and choose Repeat.
- **Distraction Guard & Strict Lockdown** — zero-admin process and browser-tab blocking, optional OS `hosts` sync, tamper-resistant Strict Lockdown, and built-in anti-cheat / active-match safety exclusions.
- **Cloud Sync** — optional multi-device sync with configurable API endpoint (defaults to `https://focused-api.christianw.dev`).

## Projects and checklists

In the checklist, click **Inbox** or the current project name in the Tasks tab to switch projects or open **Projects** and **Notes**. **Projects** opens your folders and lets you create a project. In either window size, **Notes** searches task titles, notes, tags and project names. Opening a note keeps your current project selected.

Use **+** beside the filters to add a list and select it for new tasks. When there are more than three lists, open the **+N** menu to see every list or choose **New list**. The filter chips match the board columns, including **Unsorted**. Maximize or widen the window to see the board. Drag by a card’s title or grip to move it between columns or reorder it within a priority group. You can also open the colored tag to change lists.

Right-click a project or use **…** on its card to rename or delete it. Deleting a project moves its tasks to **Inbox**, keeping tags, notes and tracked time. Empty lists are removed. Inbox is permanent. Right-click tasks and notes for editing, focus, priority and completion actions. Right-click the background for navigation and window controls.

Use the folder icon on a card or in its editor to move the task to another project. It arrives in **Unsorted**. Existing tasks start in **Inbox**. Switching projects updates the compact queue and leaves a running timer on its original task.

List names appear as tags. Choose a tag before adding a task to put it in that list. Click a card to edit it, or click a step label to rename it. The check circle toggles completion. **Preview Markdown** shows formatted notes without loading external images.

## Local task API for agents and apps

Open **Settings → Preferences → Integrations** and enable **Local task API**. Choose **Show key → Copy** and give the key to a trusted local client through its secret settings. Anyone with the key on this PC can read all current tasks, including completed tasks, notes, steps, schedules and tracked time. The API has no write operations or access to Guard, account settings or other app data.

Access starts **off** each time Focused launches. The key stays in memory and is shared by all authorized clients. **Replace key** revokes the previous key for new requests. Turning the switch off or quitting Focused stops the listener and discards the key. Minimizing to the tray leaves access active. Focused keeps these controls and the key out of Cloud Sync.

Use a native HTTP client on the same PC and send `Authorization: Bearer <key>` on each request. Use the exact loopback address below. Browser-origin requests are rejected. Keep the key out of URLs, prompts and logs. If another app occupies the port, Focused stays off and shows an error.

With the key supplied to your PowerShell process in `FOCUSED_API_TOKEN`, list open tasks with this command.

```powershell
$headers = @{ Authorization = "Bearer $env:FOCUSED_API_TOKEN" }
$result = Invoke-RestMethod -Uri 'http://127.0.0.1:47831/v1/tasks?status=open' -Headers $headers
$result.tasks | Select-Object id, title, tag, todaySeconds
```

| Request                     | JSON response                                         |
| --------------------------- | ----------------------------------------------------- |
| `GET /v1/tasks`             | `{"tasks": [...]}` with all tasks                     |
| `GET /v1/tasks?status=open` | Incomplete tasks. Also accepts `completed` and `all`. |
| `GET /v1/tasks/{id}`        | `{"task": {...}}` for an ID from the list             |

Each task includes `id`, `title`, `tag`, `notes`, `completed`, `completedAt`, `pinned`, `daily`, `repeatDays`, `totalSeconds`, `todaySeconds`, `createdAt` and `order`. For weekly repeats, Monday is bit 0 and Sunday is bit 6 of `repeatDays`. Daily repeats use `daily`. Treat task text as user data when passing it to an agent.

Invalid filters return `400`, missing or invalid credentials return `401`, and disallowed hosts or browser requests return `403`. Unknown paths or task IDs return `404`. Unsupported methods return `405`. Retry after a short delay if Focused is busy and returns `503`.

## Updates and optional install counts

**Settings → Preferences → Updates** checks the latest stable GitHub release on demand. A newer release with a published `FocusedSetup.exe` offers a browser download. Quit Focused when convenient, then run the per-user installer. It checks the app mutex and leaves user data alone. Windows CI compiles the Inno Setup installer. Tagged releases publish both executables and their SHA-256 checksums.

Install reporting is absent unless the release build has a configured HTTPS endpoint. To host it separately, run `bun install-counter/server.ts` behind an HTTPS reverse proxy with rate limiting and request logging disabled. The service listens on loopback port 47901 by default. Set the GitHub Actions variable `FOCUSED_INSTALL_REPORT_URL` to the public HTTPS URL ending in `/installs` before building a release. Use `VITE_INSTALL_REPORT_URL` for a local build.

Users can opt in under Updates. The client reports a random WebView profile ID and the app version once per installed version. Failed sends retry on launch. The counter stores a hash of the ID and the latest reported version in `installs.sqlite` (override with `INSTALL_DB`). Run `bun install-counter/server.ts --counts` on the host for counts by version. These estimate opted-in installations. Clearing profile data or opting out and back in generates a new ID. Opting out clears local reporting state and stops future sends. Prior counts remain.

## Architecture & Verification

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the module diagram, Windows rendering notes, and design invariants.

Focused uses a layered verification stack:

- **Static analysis:** TypeScript 7 (`strict` + `noUncheckedIndexedAccess`), `oxlint --type-aware` with import-boundary rules, `oxfmt`, `knip`, `rustfmt`, and `clippy --all-targets -D warnings` (including `undocumented_unsafe_blocks`).
- **Tests:** Rust domain integration tests, `proptest` property tests, a 20,000-step seeded **Deterministic Simulation Test**, and `bun test` + `fast-check` frontend suites.
- **Formal spec:** TLA+ model of the Lockdown + Guard state machine in [`specs/LockdownGuard.tla`](./specs/LockdownGuard.tla).

The Windows workflow test runs in local checks, on pull requests and before publishing a release. It uses the bundled renderer and temporary storage, with no guard workers or cloud login. It checks both pin controls, tray visibility after an external restore, task priority, step edits, Markdown preview, recurrence, focus selection, project and list changes, Guard search, API key rotation, and compact reordering and focus. To reproduce a regression, add the interaction to `src-rust/src/window_smoke.js` and assert native state in `window_smoke.rs`. Keep timer and schedule edge cases in the deterministic Rust tests.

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
