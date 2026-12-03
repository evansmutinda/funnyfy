/**
 * App version gating for Play Store updates + style catalog filtering.
 *
 * Resolution order (per field):
 * 1. Admin override in `app_settings` (key `app_version_gates`) when present
 * 2. Vercel env fallback
 *
 * Version values may carry an Android version code: `1.3.26`, `1.3.26+401`
 * or `1.3.26 (401)`.
 *
 * Env (Vercel) fallbacks:
 * - LATEST_APP_VERSION — newest Play version name, optionally with version code.
 *   Empty = no soft nudge.
 * - LATEST_APP_VERSION_CODE — Android versionCode if not embedded in LATEST_APP_VERSION.
 * - MIN_REQUIRED_APP_VERSION — clients below this must update (blocking). Same format.
 *   Empty = no force update.
 * - MIN_REQUIRED_APP_VERSION_CODE — versionCode if not embedded.
 * - MIN_APP_VERSION — global minimum for full style catalog (optional; separate from force).
 * - APP_STORE_URL — Play Store listing URL.
 *
 * The API still returns `latestAppVersion` as the semver name only so older
 * clients (which compare that string with dotted semver, splitting on `+`)
 * are not false-prompted. Version code is `latestAppVersionCode`.
 */

import type { StyleConfig } from './styles-config';
import { query } from './db';

const DEFAULT_STORE_URL =
  'https://play.google.com/store/apps/details?id=com.evansks.funnyfyapp';

const SETTINGS_KEY = 'app_version_gates';

/** Soft cache so /api/styles does not hit Postgres on every request. */
const CACHE_TTL_MS = 15_000;
let cachedConfig: { value: AppVersionConfig; expiresAt: number } | null = null;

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

export type AppVersionOverrides = {
  latestAppVersion?: string | null;
  minAppVersion?: string | null;
  minRequiredAppVersion?: string | null;
  storeUrl?: string | null;
  updatedAt?: string;
  updatedBy?: string;
};

export type AppVersionAdminView = AppVersionConfig & {
  source: 'admin' | 'env';
  envFallback: AppVersionConfig;
  overrides: AppVersionOverrides | null;
  updatedAt: string | null;
  updatedBy: string | null;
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

function normalizeVersion(value: unknown): string | null {
  const raw = String(value ?? '').trim();
  return raw || null;
}

function normalizeStoreUrl(value: unknown, fallback: string): string {
  const raw = String(value ?? '').trim();
  if (!raw) return fallback;
  return raw;
}

/** Allow 1.3.26, 1.3.26+401, 1.3.26 (401), v1.2.3 — empty clears the gate. */
export function isValidAppVersionInput(value: string): boolean {
  const raw = value.trim();
  if (!raw) return true;
  return /^v?\d+(\.\d+){0,3}(\+\d+|\s*\(\d+\))?$/i.test(raw);
}

export function isValidStoreUrlInput(value: string): boolean {
  const raw = value.trim();
  if (!raw) return true;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:';
  } catch {
    return false;
  }
}

export function getEnvAppVersionConfig(): AppVersionConfig {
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

/** @deprecated Prefer getAppVersionConfig() — sync env-only snapshot for callers that cannot await. */
export function getAppVersionConfigSync(): AppVersionConfig {
  return getEnvAppVersionConfig();
}

async function ensureAppSettingsTable(): Promise<void> {
  await query(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

async function readOverrides(): Promise<AppVersionOverrides | null> {
  try {
    await ensureAppSettingsTable();
    const result = await query<{ value: AppVersionOverrides; updated_at: string }>(
      `SELECT value, updated_at FROM app_settings WHERE key = $1`,
      [SETTINGS_KEY],
    );
    const row = result.rows[0];
    if (!row?.value || typeof row.value !== 'object') return null;
    return {
      ...row.value,
      updatedAt: row.value.updatedAt || row.updated_at || undefined,
    };
  } catch (err) {
    console.error('[app-version] Failed to read admin overrides:', err);
    return null;
  }
}

function mergeConfig(
  env: AppVersionConfig,
  overrides: AppVersionOverrides | null,
): AppVersionConfig {
  if (!overrides) return env;

  const has = (key: keyof AppVersionOverrides) =>
    Object.prototype.hasOwnProperty.call(overrides, key);

  // An override replaces the env value entirely, including its version code.
  const latest = has('latestAppVersion')
    ? parseAppVersionLabel(normalizeVersion(overrides.latestAppVersion))
    : { name: env.latestAppVersion, code: env.latestAppVersionCode };
  const minRequired = has('minRequiredAppVersion')
    ? parseAppVersionLabel(normalizeVersion(overrides.minRequiredAppVersion))
    : { name: env.minRequiredAppVersion, code: env.minRequiredAppVersionCode };
  const minAppVersion = has('minAppVersion')
    ? parseAppVersionLabel(normalizeVersion(overrides.minAppVersion)).name
    : env.minAppVersion;
  const storeUrl = has('storeUrl')
    ? normalizeStoreUrl(overrides.storeUrl, env.storeUrl)
    : env.storeUrl;

  return {
    latestAppVersion: latest.name,
    latestAppVersionCode: latest.code,
    minAppVersion,
    minRequiredAppVersion: minRequired.name,
    minRequiredAppVersionCode: minRequired.code,
    storeUrl,
  };
}

export function invalidateAppVersionCache(): void {
  cachedConfig = null;
}

export async function getAppVersionConfig(): Promise<AppVersionConfig> {
  const now = Date.now();
  if (cachedConfig && cachedConfig.expiresAt > now) {
    return cachedConfig.value;
  }

  const env = getEnvAppVersionConfig();
  const overrides = await readOverrides();
  const value = mergeConfig(env, overrides);
  cachedConfig = { value, expiresAt: now + CACHE_TTL_MS };
  return value;
}

export async function getAppVersionAdminView(): Promise<AppVersionAdminView> {
  const envFallback = getEnvAppVersionConfig();
  const overrides = await readOverrides();
  const merged = mergeConfig(envFallback, overrides);
  const hasAdmin =
    !!overrides &&
    ('latestAppVersion' in overrides ||
      'minAppVersion' in overrides ||
      'minRequiredAppVersion' in overrides ||
      'storeUrl' in overrides);

  return {
    ...merged,
    source: hasAdmin ? 'admin' : 'env',
    envFallback,
    overrides,
    updatedAt: overrides?.updatedAt || null,
    updatedBy: overrides?.updatedBy || null,
  };
}

export async function setAppVersionConfig(
  input: {
    latestAppVersion?: string | null;
    minAppVersion?: string | null;
    minRequiredAppVersion?: string | null;
    storeUrl?: string | null;
  },
  updatedBy: string,
): Promise<AppVersionAdminView> {
  const latest = normalizeVersion(input.latestAppVersion);
  const min = normalizeVersion(input.minAppVersion);
  const minRequired = normalizeVersion(input.minRequiredAppVersion);
  const storeRaw = String(input.storeUrl ?? '').trim();

  if (latest && !isValidAppVersionInput(latest)) {
    throw new Error('INVALID_LATEST');
  }
  if (min && !isValidAppVersionInput(min)) {
    throw new Error('INVALID_MIN');
  }
  if (minRequired && !isValidAppVersionInput(minRequired)) {
    throw new Error('INVALID_MIN_REQUIRED');
  }
  if (storeRaw && !isValidStoreUrlInput(storeRaw)) {
    throw new Error('INVALID_STORE_URL');
  }

  const value: AppVersionOverrides = {
    latestAppVersion: latest,
    minAppVersion: min,
    minRequiredAppVersion: minRequired,
    storeUrl: storeRaw || null,
    updatedAt: new Date().toISOString(),
    updatedBy,
  };

  await ensureAppSettingsTable();
  await query(
    `
      INSERT INTO app_settings (key, value, updated_at)
      VALUES ($1, $2::jsonb, NOW())
      ON CONFLICT (key)
      DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
    `,
    [SETTINGS_KEY, JSON.stringify(value)],
  );

  invalidateAppVersionCache();
  return getAppVersionAdminView();
}

export async function clearAppVersionOverrides(): Promise<AppVersionAdminView> {
  await ensureAppSettingsTable();
  await query(`DELETE FROM app_settings WHERE key = $1`, [SETTINGS_KEY]);
  invalidateAppVersionCache();
  return getAppVersionAdminView();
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
  config?: AppVersionConfig,
): StyleConfig[] {
  const minAppVersion = (config || getEnvAppVersionConfig()).minAppVersion;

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
  config?: AppVersionConfig,
) {
  const resolved = config || getEnvAppVersionConfig();
  const forceUpdate = isClientBehind(
    clientVersion,
    clientCode,
    resolved.minRequiredAppVersion,
    resolved.minRequiredAppVersionCode,
  );
  const softUpdate = isClientBehind(
    clientVersion,
    clientCode,
    resolved.latestAppVersion,
    resolved.latestAppVersionCode,
  );

  return {
    ...resolved,
    updateAvailable: softUpdate || forceUpdate,
    forceUpdate,
  };
}
