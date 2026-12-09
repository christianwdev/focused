import type { FocusedAPI } from '../../shared/types';

/**
 * Single typed boundary to the native Rust WebView2 IPC bridge injected via `INIT_SCRIPT`.
 * UI components must never access `window.lockin` directly.
 */
export function getFocusedApi(): FocusedAPI {
  return window.lockin;
}
