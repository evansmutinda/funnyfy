/**
 * Reviewer unlock codes for Play / App Store review.
 * Code lives in app_settings (editable from admin dashboard).
 * Redeeming grants that user_id a small generation allowance — not all unpaid users.
 */

import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { query } from './db';
import { getCurrentMonthDate } from './usage';
import { getCurrentDayUtc } from './closed-test-quota';

const SETTINGS_KEY = 'reviewer_unlock';
const DEFAULT_TOTAL_QUOTA = 6;
const DEFAULT_DAILY_QUOTA = 2;

export type ReviewerUnlockConfig = {
  enabled: boolean;
  code: string;
  totalQuota: number;
  dailyQuota: number;
  updatedAt: string | null;
  updatedBy: string | null;
};

export type ReviewerUnlockUsage = {
  current: number;
  limit: number;
  dailyCurrent: number;
  dailyLimit: number;
  month: string;
};

async function ensureAppSettingsTable(): Promise<void> {
  await query(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

/** Ensures reviewer_unlocks exists (safe to call before admin JOINs). */
export async function ensureUnlocksTable(): Promise<void> {
  await query(`
    CREATE TABLE IF NOT EXISTS reviewer_unlocks (
      user_id UUID PRIMARY KEY,
      granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      granted_by TEXT NOT NULL DEFAULT 'code'
    )
  `);
}

function parseNonNegInt(raw: unknown, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.floor(n);
}

function normalizeCode(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, '')
    .toUpperCase();
}

export function generateReviewerUnlockCode(): string {
  return randomBytes(4).toString('hex').toUpperCase();
}

function codesMatch(provided: string, expected: string): boolean {
  const a = normalizeCode(provided);
  const b = normalizeCode(expected);
  if (!a || !b) return false;
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

function defaultConfig(): ReviewerUnlockConfig {
  return {
    enabled: true,
    code: generateReviewerUnlockCode(),
    totalQuota: DEFAULT_TOTAL_QUOTA,
    dailyQuota: DEFAULT_DAILY_QUOTA,
    updatedAt: null,
    updatedBy: null,
  };
}

export async function getReviewerUnlockConfig(): Promise<ReviewerUnlockConfig> {
  await ensureAppSettingsTable();
  const result = await query<{ value: Record<string, unknown> }>(
    `SELECT value FROM app_settings WHERE key = $1`,
    [SETTINGS_KEY],
  );
  const value = result.rows[0]?.value;
  if (!value || typeof value !== 'object') {
    const created = defaultConfig();
    created.updatedAt = new Date().toISOString();
    await query(
      `
        INSERT INTO app_settings (key, value, updated_at)
        VALUES ($1, $2::jsonb, NOW())
        ON CONFLICT (key) DO NOTHING
      `,
      [
        SETTINGS_KEY,
        JSON.stringify({
          enabled: created.enabled,
          code: created.code,
          totalQuota: created.totalQuota,
          dailyQuota: created.dailyQuota,
          updatedAt: created.updatedAt,
          updatedBy: null,
        }),
      ],
    );
    // Re-read in case another writer won the race
    const again = await query<{ value: Record<string, unknown> }>(
      `SELECT value FROM app_settings WHERE key = $1`,
      [SETTINGS_KEY],
    );
    const v = again.rows[0]?.value || {};
    return {
      enabled: v.enabled !== false,
      code: String(v.code || created.code),
      totalQuota: parseNonNegInt(v.totalQuota, DEFAULT_TOTAL_QUOTA) || DEFAULT_TOTAL_QUOTA,
      dailyQuota: parseNonNegInt(v.dailyQuota, DEFAULT_DAILY_QUOTA) || DEFAULT_DAILY_QUOTA,
      updatedAt: v.updatedAt ? String(v.updatedAt) : created.updatedAt,
      updatedBy: v.updatedBy ? String(v.updatedBy) : null,
    };
  }

  return {
    enabled: value.enabled !== false,
    code: String(value.code || ''),
    totalQuota: parseNonNegInt(value.totalQuota, DEFAULT_TOTAL_QUOTA) || DEFAULT_TOTAL_QUOTA,
    dailyQuota: parseNonNegInt(value.dailyQuota, DEFAULT_DAILY_QUOTA) || DEFAULT_DAILY_QUOTA,
    updatedAt: value.updatedAt ? String(value.updatedAt) : null,
    updatedBy: value.updatedBy ? String(value.updatedBy) : null,
  };
}

export async function setReviewerUnlockConfig(
  input: {
    code?: string;
    enabled?: boolean;
    totalQuota?: number;
    dailyQuota?: number;
    rotate?: boolean;
  },
  updatedBy?: string | null,
): Promise<ReviewerUnlockConfig> {
  const current = await getReviewerUnlockConfig();
  let code = current.code;
  if (input.rotate) {
    code = generateReviewerUnlockCode();
  } else if (input.code != null) {
    const next = normalizeCode(input.code);
    if (next.length < 4 || next.length > 32) {
      throw new Error('INVALID_CODE');
    }
    code = next;
  }
  if (!code) {
    code = generateReviewerUnlockCode();
  }

  const totalQuota =
    input.totalQuota != null
      ? parseNonNegInt(input.totalQuota, current.totalQuota) || DEFAULT_TOTAL_QUOTA
      : current.totalQuota;
  const dailyQuota =
    input.dailyQuota != null
      ? parseNonNegInt(input.dailyQuota, current.dailyQuota) || DEFAULT_DAILY_QUOTA
      : current.dailyQuota;
  const enabled = input.enabled != null ? Boolean(input.enabled) : current.enabled;
  const updatedAt = new Date().toISOString();

  const next: ReviewerUnlockConfig = {
    enabled,
    code,
    totalQuota,
    dailyQuota,
    updatedAt,
    updatedBy: updatedBy || null,
  };

  await ensureAppSettingsTable();
  await query(
    `
      INSERT INTO app_settings (key, value, updated_at)
      VALUES ($1, $2::jsonb, NOW())
      ON CONFLICT (key) DO UPDATE
      SET value = EXCLUDED.value, updated_at = NOW()
    `,
    [
      SETTINGS_KEY,
      JSON.stringify({
        enabled: next.enabled,
        code: next.code,
        totalQuota: next.totalQuota,
        dailyQuota: next.dailyQuota,
        updatedAt: next.updatedAt,
        updatedBy: next.updatedBy,
      }),
    ],
  );

  return next;
}

export async function isReviewerUnlocked(userId: string): Promise<boolean> {
  await ensureUnlocksTable();
  const result = await query<{ user_id: string }>(
    `SELECT user_id FROM reviewer_unlocks WHERE user_id = $1`,
    [userId],
  );
  return result.rows.length > 0;
}

export async function redeemReviewerUnlock(
  userId: string,
  code: string,
): Promise<{ ok: true; already: boolean } | { ok: false; error: string }> {
  const config = await getReviewerUnlockConfig();
  if (!config.enabled || !config.code) {
    return { ok: false, error: 'UNLOCK_DISABLED' };
  }
  if (!codesMatch(code, config.code)) {
    return { ok: false, error: 'INVALID_CODE' };
  }

  await ensureUnlocksTable();
  const existing = await isReviewerUnlocked(userId);
  if (existing) {
    return { ok: true, already: true };
  }

  await query(
    `
      INSERT INTO reviewer_unlocks (user_id, granted_at, granted_by)
      VALUES ($1, NOW(), 'code')
      ON CONFLICT (user_id) DO NOTHING
    `,
    [userId],
  );
  return { ok: true, already: false };
}

export async function getReviewerUnlockUsage(userId: string): Promise<ReviewerUnlockUsage> {
  const config = await getReviewerUnlockConfig();
  const month = getCurrentMonthDate();
  const today = getCurrentDayUtc();

  const [usageResult, dailyResult] = await Promise.all([
    query<{ count: number }>(
      `
        SELECT count
        FROM usage_tracking
        WHERE user_id = $1 AND month = $2
      `,
      [userId, month],
    ),
    query<{ count: number }>(
      `
        SELECT COUNT(*)::int AS count
        FROM jobs
        WHERE user_id = $1
          AND DATE(created_at) = $2::date
      `,
      [userId, today],
    ),
  ]);

  return {
    current: usageResult.rows[0]?.count ?? 0,
    limit: config.totalQuota,
    dailyCurrent: dailyResult.rows[0]?.count ?? 0,
    dailyLimit: config.dailyQuota,
    month,
  };
}

export type ReviewerUnlockAccount = {
  userId: string;
  grantedAt: string;
  grantedBy: string;
  subscriptionStatus: string | null;
  subscriptionTier: string | null;
  bannedAt: string | null;
  countryCode: string | null;
  usageCurrent: number;
  usageLimit: number;
  dailyCurrent: number;
  dailyLimit: number;
  month: string;
};

/** Accounts that redeemed the Play/App Store reviewer unlock code. */
export async function listReviewerUnlockAccounts(
  limit = 200,
): Promise<{ total: number; rows: ReviewerUnlockAccount[]; config: ReviewerUnlockConfig }> {
  await ensureUnlocksTable();
  const config = await getReviewerUnlockConfig();
  const month = getCurrentMonthDate();
  const today = getCurrentDayUtc();
  const capped = Math.min(Math.max(1, Math.floor(limit) || 200), 500);

  const [totalResult, rowsResult] = await Promise.all([
    query<{ count: number }>(`SELECT COUNT(*)::int AS count FROM reviewer_unlocks`),
    query<{
      user_id: string;
      granted_at: string;
      granted_by: string;
      subscription_status: string | null;
      subscription_tier: string | null;
      banned_at: string | null;
      country_code: string | null;
      usage_current: number | null;
      daily_current: number | null;
    }>(
      `
        SELECT
          r.user_id,
          r.granted_at,
          r.granted_by,
          u.subscription_status,
          u.subscription_tier,
          u.banned_at,
          u.country_code,
          COALESCE(ut.count, 0)::int AS usage_current,
          COALESCE(dj.cnt, 0)::int AS daily_current
        FROM reviewer_unlocks r
        LEFT JOIN users u ON u.id = r.user_id
        LEFT JOIN usage_tracking ut
          ON ut.user_id = r.user_id AND ut.month = $1
        LEFT JOIN LATERAL (
          SELECT COUNT(*)::int AS cnt
          FROM jobs j
          WHERE j.user_id = r.user_id
            AND DATE(j.created_at) = $2::date
        ) dj ON TRUE
        ORDER BY r.granted_at DESC
        LIMIT $3
      `,
      [month, today, capped],
    ),
  ]);

  return {
    total: totalResult.rows[0]?.count ?? 0,
    config,
    rows: rowsResult.rows.map((row) => ({
      userId: row.user_id,
      grantedAt: row.granted_at,
      grantedBy: row.granted_by || 'code',
      subscriptionStatus: row.subscription_status,
      subscriptionTier: row.subscription_tier,
      bannedAt: row.banned_at,
      countryCode: row.country_code,
      usageCurrent: row.usage_current ?? 0,
      usageLimit: config.totalQuota,
      dailyCurrent: row.daily_current ?? 0,
      dailyLimit: config.dailyQuota,
      month,
    })),
  };
}

export async function revokeReviewerUnlock(userId: string): Promise<boolean> {
  if (!userId) return false;
  await ensureUnlocksTable();
  const result = await query<{ user_id: string }>(
    `DELETE FROM reviewer_unlocks WHERE user_id = $1 RETURNING user_id`,
    [userId],
  );
  return result.rows.length > 0;
}
