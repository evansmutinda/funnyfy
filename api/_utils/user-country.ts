// Country of the connection that reaches the API, from Vercel's geo header.
//
// Vercel sets `x-vercel-ip-country` (ISO 3166-1 alpha-2) on every request.
// Unsubscribed users: stored once, the first time an authenticated request
// arrives, and never changed afterwards.
// Subscribed users: refreshed on every launch (see api/user/subscription.ts),
// so the stored value follows where they actually use the app.
// It is the country of the network connection, not a GPS location.

import type { VercelRequest } from '@vercel/node';
import { query } from './db';

// Vercel reports XX when the country is unknown and T1 for Tor exit nodes.
const NOT_A_COUNTRY = new Set(['XX', 'T1']);

let columnReady: Promise<void> | null = null;

/**
 * Adds users.country_code if it is missing. Checks first so the common case
 * takes no lock. Runs once per server instance and is safe to repeat.
 */
export function ensureUserCountryColumn(): Promise<void> {
  if (!columnReady) {
    columnReady = (async () => {
      const found = await query<{ exists: boolean }>(
        `SELECT EXISTS (
           SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'country_code'
         ) AS exists`,
      );
      if (!found.rows[0]?.exists) {
        await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS country_code TEXT`);
      }
    })().catch((err) => {
      columnReady = null;
      throw err;
    });
  }
  return columnReady;
}

export function countryFromRequest(req: Pick<VercelRequest, 'headers'>): string | null {
  const raw = req.headers['x-vercel-ip-country'];
  const value = String(Array.isArray(raw) ? raw[0] : raw ?? '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(value) || NOT_A_COUNTRY.has(value)) return null;
  return value;
}

/**
 * Stores the country on the user row. By default it only fills an empty value.
 * With `refresh: true` (subscribed users, on every launch) it overwrites the
 * stored value with the current one. Never throws: a failure here must not
 * break sign-in or app launch.
 */
export async function recordUserCountry(
  userId: string,
  req: Pick<VercelRequest, 'headers'>,
  options: { refresh?: boolean } = {},
): Promise<void> {
  const country = countryFromRequest(req);
  if (!country || !userId) return;
  try {
    await ensureUserCountryColumn();
    await query(
      `UPDATE users SET country_code = $1
       WHERE id = $2 AND (country_code IS NULL OR $3::boolean)`,
      [country, userId, options.refresh === true],
    );
  } catch (err) {
    console.warn('[user-country] Could not store country:', err);
  }
}
