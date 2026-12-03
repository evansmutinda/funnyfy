/**
 * App version gating for Play Store updates + style catalog filtering.
 *
 * Env (Vercel):
 * - LATEST_APP_VERSION — newest Play version name, optionally with Android
 *   version code: `1.3.26` or `1.3.26+401` or `1.3.26 (401)`.
 *   Empty = no soft nudge.
 * - LATEST_APP_VERSION_CODE — Android versionCode if not embedded in LATEST_APP_VERSION.
 * - MIN_REQUIRED_APP_VERSION — clients below this must update (blocking). Same format.
 * - MIN_APP_VERSION — global minimum for full style catalog (optional; separate from force).
 * - APP_STORE_URL — Play Store listing URL.
 *
 * The API still returns `latestAppVersion` as the semver name only so older
 * clients (which compare that string with dotted semver, splitting on `+`)
 * are not false-prompted. Version code is `latestAppVersionCode`.
 */

import type { StyleConfig } from './styles-config';

const DEFAULT_STORE_URL =
  'https://play.google.com/store/apps/details?id=com.evansks.funnyfyapp';

export type ParsedAppVersion = {
  name: string | null;
  code: number | null;
};

export type AppVersionConfig = {
  latestAppVersion: string | null;
  latestAppVersionCode: number | null;
  minAppVersion: string | null;
  minRequiredAppVersion: string | null;
  minRequiredAppVersionCode: number | null;
  storeUrl: string;
};

function firstString(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return (raw || '').trim();
}

function parseCode(raw: string | number | null | undefined): number | null {
  if (raw == null || raw === '') return null;
  const n = typeof raw === 'number' ? raw : parseInt(String(raw).trim(), 10);
  return Number.isFinite(n) ? n : null;
}

/** Parse `1.3.26`, `1.3.26+401`, or `1.3.26 (401)`. */
export function parseAppVersionLabel(raw: string | null | undefined): ParsedAppVersion {
  const s = (raw || '').trim();
  if (!s) return { name: null, code: null };

  const paren = s.match(/^(.*?)\s*\((\d+)\)\s*$/);
  if (paren) {
    const name = paren[1].trim().replace(/^v/i, '');
    return { name: name || null, code: parseInt(paren[2], 10) };
  }

  const plus = s.match(/^(.*?)\+(\d+)$/);
  if (plus) {
    const name = plus[1].trim().replace(/^v/i, '');
    return { name: name || null, code: parseInt(plus[2], 10) };
  }

  return { name: s.replace(/^v/i, '') || null, code: null };
}

/** Compare dotted semver names only (ignores leading v and +code). Returns -1 / 0 / 1. */
export function compareSemver(a: string, b: string): number {
  const nameA = parseAppVersionLabel(a).name || '0';
  const nameB = parseAppVersionLabel(b).name || '0';
  const parse = (v: string) =>
    v
      .trim()
      .replace(/^v/i, '')
      .split(/[.+-]/)
      .map((part) => {
        const n = parseInt(part, 10);
        return Number.isFinite(n) ? n : 0;
      });

  const pa = parse(nameA);
  const pb = parse(nameB);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d < 0) return -1;
    if (d > 0) return 1;
  }
  return 0;
}

/**
 * True when the installed build is older than the target.
 * Current Play builds omit version code, so a matching name without a code
 * is treated as current (otherwise 401 keeps seeing the update dialog).
 */
export function isClientBehind(
  clientName: string | null | undefined,
  clientCode: number | null | undefined,
  targetName: string | null | undefined,
  targetCode: number | null | undefined,
): boolean {
  if (!clientName?.trim() || !targetName?.trim()) return false;
  const nameCmp = compareSemver(clientName, targetName);
  if (nameCmp < 0) return true;
  if (nameCmp > 0) return false;
  if (targetCode == null || clientCode == null) return false;
  return clientCode < targetCode;
}

export function isVersionAtLeast(clientVersion: string, minimum: string): boolean {
  if (!minimum?.trim()) return true;
  if (!clientVersion?.trim()) return false;
  return compareSemver(clientVersion, minimum) >= 0;
}

export function getAppVersionConfig(): AppVersionConfig {
  const latestParsed = parseAppVersionLabel(process.env.LATEST_APP_VERSION);
  const minRequiredParsed = parseAppVersionLabel(process.env.MIN_REQUIRED_APP_VERSION);
  const min = parseAppVersionLabel(process.env.MIN_APP_VERSION).name;
  const storeUrl =
    process.env.APP_STORE_URL?.trim() ||
    process.env.EXPO_PUBLIC_APP_STORE_URL?.trim() ||
    DEFAULT_STORE_URL;

  return {
    latestAppVersion: latestParsed.name,
    latestAppVersionCode:
      parseCode(process.env.LATEST_APP_VERSION_CODE) ?? latestParsed.code,
    minAppVersion: min,
    minRequiredAppVersion: minRequiredParsed.name,
    minRequiredAppVersionCode:
      parseCode(process.env.MIN_REQUIRED_APP_VERSION_CODE) ?? minRequiredParsed.code,
    storeUrl,
  };
}

export function resolveClientAppVersion(
  headerValue: string | string[] | undefined,
  queryValue: string | string[] | undefined,
): string | null {
  return parseAppVersionLabel(firstString(headerValue) || firstString(queryValue)).name;
}

export function resolveClientAppVersionCode(
  codeHeader: string | string[] | undefined,
  codeQuery: string | string[] | undefined,
  versionHeader: string | string[] | undefined,
  versionQuery: string | string[] | undefined,
): number | null {
  const explicit = parseCode(firstString(codeHeader) || firstString(codeQuery));
  if (explicit != null) return explicit;
  return parseAppVersionLabel(firstString(versionHeader) || firstString(versionQuery)).code;
}

/**
 * Drop styles the installed app is too old to render (e.g. missing comparison assets).
 * Global MIN_APP_VERSION applies when set; per-style minAppVersion overrides further.
 */
export function filterStylesForClientVersion(
  styles: StyleConfig[],
  clientVersion: string | null,
): StyleConfig[] {
  const { minAppVersion } = getAppVersionConfig();

  return styles.filter((style) => {
    const required = style.minAppVersion?.trim() || minAppVersion;
    if (!required) return true;
    // Unknown client version: keep style (avoid empty catalog on old clients that omit the header).
    if (!clientVersion) return true;
    return isVersionAtLeast(clientVersion, required);
  });
}

export function buildAppConfigPayload(
  clientVersion: string | null,
  clientCode: number | null = null,
) {
  const config = getAppVersionConfig();
  const forceUpdate = isClientBehind(
    clientVersion,
    clientCode,
    config.minRequiredAppVersion,
    config.minRequiredAppVersionCode,
  );
  const softUpdate = isClientBehind(
    clientVersion,
    clientCode,
    config.latestAppVersion,
    config.latestAppVersionCode,
  );

  return {
    ...config,
    updateAvailable: softUpdate || forceUpdate,
    forceUpdate,
  };
}
