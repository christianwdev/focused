# Focused

Lightweight native Windows desktop app for always-on-top task checklists, focus timers, distraction blocking, and multi-device cloud sync — built with **Rust (`tao` + `wry` + `tray-icon` + `windows-sys`)** and an embedded **React + TypeScript + Vite** frontend.

## Features

- **Always-on-top HUD & Compact Pill** — smoothly morphs between a full checklist/focus window and a pinned top-bar pill with scrollable quick tasks.
- **Focus Timer & Session Stats** — Pomodoro/countdown and stopwatch modes with automatic per-task time tracking and daily progress ring.
- **Distraction Guard** — process and browser-tab blocking during focus sessions or strict lockdown, with optional OS `hosts` sync and anti-cheat/active-match safety exclusions.
- **Cloud Sync** — optional multi-device sync with configurable API endpoint (defaults to `https://focused-api.christianw.dev`).

## Development

Requires [Bun](https://bun.sh) and a Rust toolchain (Windows).

```bash
bun install
bun run check
bun run build
```

Deploy to `%USERPROFILE%\Focused\Focused.exe`:

```bash
bun run deploy
```
