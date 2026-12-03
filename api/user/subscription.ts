// Get user's current subscription status
// Returns subscription info, tier, quota usage

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { query } from '../_utils/db';
import { applyMiddleware } from '../_utils/middleware';
import { requireAuth } from '../_utils/auth';
import { recordUserCountry } from '../_utils/user-country';
import { safeErrorResponse } from '../_utils/security';
import { getCurrentMonthDate, getTierQuota } from '../_utils/usage';
import {
  getClosedTestQuotaConfig,
  getClosedTestUsage,
} from '../_utils/closed-test-quota';
import {
  insertCancellationFeedback,
  normalizeCancellationReasons,
} from '../_utils/cancellation-feedback';

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
) {
  // Apply security middleware (CORS, headers, OPTIONS handling)
  if (!applyMiddleware(req, res, ['GET', 'POST', 'OPTIONS'])) return;

  const userIdRaw = requireAuth(req, res);
  if (!userIdRaw) return;

  if (req.method === 'POST') {
    let body: { reason?: unknown; reasons?: unknown; note?: unknown } = {};
    try {
      body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    } catch {
      return safeErrorResponse(res, 400, 'INVALID_JSON', 'Invalid JSON');
    }

    const note = String(body.note ?? '').trim().slice(0, 500);
    const reason = normalizeCancellationReasons(body.reasons ?? body.reason, note);
    if (!reason) {
      return safeErrorResponse(res, 400, 'INVALID_REASON', 'Choose a reason or write a note');
    }

    try {
      const savedUserId = await insertCancellationFeedback(userIdRaw, reason, note || null);
      if (!savedUserId) return safeErrorResponse(res, 404, 'USER_NOT_FOUND', 'User not found');
      return res.status(200).json({ ok: true });
    } catch (err) {
      console.error('[cancellation-feedback]', err);
      return safeErrorResponse(res, 500, 'SAVE_FAILED', 'Could not save feedback');
    }
  }

  const debug = req.query.debug === '1' || req.query.debug === 'true';

  try {
    // Get user info
    // Look up user by primary key OR by revenuecat_user_id (for appUserID-based auth)
    const userResult = await query<{
      id: string;
      subscription_tier: string | null;
      subscription_status: string | null;
      billing_date: string | null;
    }>(
      `
        SELECT id, subscription_tier, subscription_status, billing_date
        FROM users
        WHERE id::text = $1
           OR revenuecat_user_id = $1
        ORDER BY created_at DESC
        LIMIT 1
      `,
      [userIdRaw]
    );

    if (userResult.rows.length === 0) {
      return safeErrorResponse(res, 404, 'USER_NOT_FOUND', 'User not found');
    }

    const user = userResult.rows[0];
    const userId = user.id;

    // Existing installs never call /api/auth/token again, so this authenticated
    // call (made on every launch) is what fills in their country.
    await recordUserCountry(userId, req);

    // Get active subscription (if any)
    let subscriptionResult: { rows: Array<{ tier: string; status: string; current_period_start: string; current_period_end: string; cancel_at_period_end: boolean; pending_tier?: string | null }> };
    try {
      subscriptionResult = await query(
        `SELECT id, tier, status, current_period_start, current_period_end, cancel_at_period_end, pending_tier
         FROM subscriptions WHERE user_id = $1 AND status = 'active' ORDER BY created_at DESC LIMIT 1`,
        [userId]
      );
    } catch {
      subscriptionResult = await query(
        `SELECT id, tier, status, current_period_start, current_period_end, cancel_at_period_end
         FROM subscriptions WHERE user_id = $1 AND status = 'active' ORDER BY created_at DESC LIMIT 1`,
        [userId]
      );
    }

    let subscription = null;
    if (subscriptionResult.rows.length > 0) {
      const sub = subscriptionResult.rows[0] as {
        tier: string;
        status: string;
        current_period_start: string;
        current_period_end: string;
        cancel_at_period_end: boolean;
        pending_tier?: string | null;
      };
      subscription = {
        tier: sub.tier,
        status: sub.status,
        periodStart: sub.current_period_start,
        periodEnd: sub.current_period_end,
        cancelAtPeriodEnd: sub.cancel_at_period_end,
        pendingTier: sub.pending_tier ?? undefined
      };
    }

    // Get usage — subscribed users use tier quotas; closed testers get temp allowance
    let usage: {
      current: number;
      limit: number;
      month: string;
      dailyCurrent?: number;
      dailyLimit?: number;
    } = { current: 0, limit: 0, month: getCurrentMonthDate() };
    let closedTesting = false;

    if (subscription) {
      const currentMonth = getCurrentMonthDate();
      const usageResult = await query<{ count: number }>(
        `
          SELECT count
          FROM usage_tracking
          WHERE user_id = $1 AND month = $2
        `,
        [userId, currentMonth]
      );
      const current = usageResult.rows[0]?.count ?? 0;
      const limit = getTierQuota(subscription.tier);

      usage = {
        current,
        limit,
        month: currentMonth
      };
    } else {
      const closed = getClosedTestQuotaConfig();
      if (closed.enabled) {
        const closedUsage = await getClosedTestUsage(userId);
        closedTesting = true;
        usage = {
          current: closedUsage.current,
          limit: closedUsage.limit,
          month: closedUsage.month,
          dailyCurrent: closedUsage.dailyCurrent,
          dailyLimit: closedUsage.dailyLimit,
        };
      }
    }

    return res.status(200).json({
      ok: true,
      subscription,
      usage,
      closedTesting,
      isTrial: false
    });
  } catch (err: any) {
    console.error('[user/subscription] Failed to get subscription:', err);
    if (debug) {
      // Bypass safeErrorResponse's NODE_ENV check so we can diagnose prod issues
      return res.status(500).json({
        ok: false,
        error: 'INTERNAL_ERROR',
        detail: String(err?.message || err),
        stack: err?.stack,
      });
    }
    return safeErrorResponse(
      res,
      500,
      'INTERNAL_ERROR',
      'Failed to get subscription info'
    );
  }
}
