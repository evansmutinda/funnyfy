import { query } from './db';

export const CANCELLATION_REASONS = [
  'too_expensive',
  'not_using',
  'quality',
  'broken',
  'other',
] as const;

export type CancellationReason = (typeof CANCELLATION_REASONS)[number];

let tableReady: Promise<void> | null = null;

export function ensureCancellationFeedbackTable(): Promise<void> {
  if (!tableReady) {
    tableReady = (async () => {
      await query(`
        CREATE TABLE IF NOT EXISTS cancellation_feedback (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID REFERENCES users(id) ON DELETE SET NULL,
          reason VARCHAR(120) NOT NULL,
          note VARCHAR(500),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      await query(`
        CREATE INDEX IF NOT EXISTS idx_cancellation_feedback_created
        ON cancellation_feedback (created_at DESC)
      `);
      await query(`
        CREATE INDEX IF NOT EXISTS idx_cancellation_feedback_user
        ON cancellation_feedback (user_id, created_at DESC)
      `);
      await query(`ALTER TABLE cancellation_feedback ALTER COLUMN reason TYPE VARCHAR(120)`);
    })().catch((err) => {
      tableReady = null;
      throw err;
    });
  }
  return tableReady;
}

export function isCancellationReason(value: string): value is CancellationReason {
  return (CANCELLATION_REASONS as readonly string[]).includes(value);
}

export function normalizeCancellationReasons(input: unknown, note: string): string | null {
  const raw = Array.isArray(input) ? input : (input ? [input] : []);
  const reasons = [...new Set(
    raw
      .map((value) => String(value ?? '').trim().toLowerCase())
      .filter((value) => isCancellationReason(value))
  )];
  if (!reasons.length && note) reasons.push('other');
  return reasons.length ? reasons.join(',') : null;
}

export async function insertCancellationFeedback(
  userId: string,
  reason: string,
  note: string | null
) {
  await ensureCancellationFeedbackTable();
  const found = await query<{ id: string }>(
    `SELECT id FROM users WHERE id::text = $1 OR revenuecat_user_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [userId]
  );
  const dbUserId = found.rows[0]?.id;
  if (!dbUserId) return null;
  await query(
    `INSERT INTO cancellation_feedback (user_id, reason, note) VALUES ($1, $2, $3)`,
    [dbUserId, reason, note]
  );
  return dbUserId;
}

export async function listCancellationFeedback(limit = 100) {
  await ensureCancellationFeedbackTable();
  const [rows, counts] = await Promise.all([
    query<{
      id: string;
      user_id: string | null;
      reason: string;
      note: string | null;
      created_at: string;
      email: string | null;
      subscription_tier: string | null;
    }>(
      `SELECT f.id, f.user_id, f.reason, f.note, f.created_at, u.email, u.subscription_tier
       FROM cancellation_feedback f
       LEFT JOIN users u ON u.id = f.user_id
       ORDER BY f.created_at DESC
       LIMIT $1`,
      [limit]
    ),
    query<{ reason: string; count: number }>(
      `SELECT reason, COUNT(*)::int AS count
       FROM cancellation_feedback
       GROUP BY reason
       ORDER BY count DESC`
    ),
  ]);
  return { rows: rows.rows, counts: counts.rows };
}

export async function listCancellationFeedbackForUser(userId: string) {
  await ensureCancellationFeedbackTable();
  const result = await query<{
    id: string;
    reason: string;
    note: string | null;
    created_at: string;
  }>(
    `SELECT id, reason, note, created_at
     FROM cancellation_feedback
     WHERE user_id = $1
     ORDER BY created_at DESC
     LIMIT 20`,
    [userId]
  );
  return result.rows;
}
