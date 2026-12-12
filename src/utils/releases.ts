import { version } from '../../package.json';

export const currentVersion = version;
const releaseUrl = 'https://api.github.com/repos/christianwdev/focused/releases/latest';
const stable = /^v(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/;

export function newerRelease(current: string, release: unknown) {
  if (
    !release ||
    typeof release !== 'object' ||
    !('tag_name' in release) ||
    typeof release.tag_name !== 'string' ||
    !stable.test(release.tag_name)
  )
    throw new Error('Invalid release');

  if (('draft' in release && release.draft) || ('prerelease' in release && release.prerelease))
    return null;
  const next = release.tag_name.slice(1).split('.').map(Number);
  const installed = current.split('.').map(Number);
  const index = next.findIndex((n, i) => n !== installed[i]);

  if (index < 0 || (next[index] ?? 0) <= (installed[index] ?? 0)) return null;

  if (
    !('assets' in release) ||
    !Array.isArray(release.assets) ||
    !release.assets.some(
      (a: unknown) =>
        a &&
        typeof a === 'object' &&
        'name' in a &&
        a.name === 'FocusedSetup.exe' &&
        'state' in a &&
        a.state === 'uploaded',
    )
  )
    throw new Error('Installer unavailable');

  return release.tag_name;
}

export async function checkRelease() {
  const response = await fetch(releaseUrl, {
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) throw new Error('Could not check GitHub Releases');

  return newerRelease(currentVersion, await response.json());
}

const configured: unknown = import.meta.env.VITE_INSTALL_REPORT_URL;
const reportUrl = typeof configured === 'string' ? configured : '';

export const reportingAvailable = /^https:\/\/[^/]/.test(reportUrl);
const key = 'focused.install-id';
const receipt = 'focused.install-version';

export function reportingEnabled() {
  return reportingAvailable && Boolean(localStorage.getItem(key));
}

export async function reportInstall() {
  if (!reportingEnabled() || localStorage.getItem(receipt) === version) return;
  const id = localStorage.getItem(key);

  const response = await fetch(reportUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: JSON.stringify({ id, version }),
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });

  if (!response.ok) throw new Error('Could not report installation');

  if (localStorage.getItem(key) === id) localStorage.setItem(receipt, version);
}

export async function setReporting(enabled: boolean) {
  if (!enabled) {
    localStorage.removeItem(key);
    localStorage.removeItem(receipt);

    return;
  }

  if (!reportingAvailable) return;
  localStorage.setItem(key, crypto.randomUUID());
  await reportInstall();
}
