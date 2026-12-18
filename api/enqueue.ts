// Enqueue endpoint: Creates a job as 'pending' and returns jobId
// Client polls /api/job?id=<jobId> to check status
// This enables async processing via the queue worker

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { query } from './_utils/db';
import { STICKER_SHEET_STYLE_ID, getStyleById } from './_utils/styles-config';
import {
  ensureJobSheetExpressionsColumn,
  normalizeStickerExpressionIds,
  validateStickerSheetExpressions,
} from './_utils/sticker-pack';
import { applyMiddleware, parseBody, validateGenerateRequest } from './_utils/middleware';
import { requireAuth } from './_utils/auth';
import { safeErrorResponse } from './_utils/security';
import { checkAllRateLimits } from './_utils/ratelimit';
import { getEstimatedWaitTime } from './_utils/queue-stats';
import { getCurrentMonthDate, getTierQuota } from './_utils/usage';
import { getClosedTestQuotaConfig } from './_utils/closed-test-quota';
import {
  getReviewerUnlockConfig,
  isReviewerUnlocked,
} from './_utils/reviewer-unlock';
import { shouldPauseQueue } from './_utils/cost-protection';
import { generationUnavailableResponse } from './_utils/queue-pause';
import {
  CONTENT_NOT_ALLOWED_CODE,
  moderateEnqueueImage,
} from './_utils/sightengine-moderation';
import { humanizeJobError } from './_utils/job-messages';
import { stripImageMetadata } from './_utils/strip-image-metadata';

function getQuotaForTier(tier: string | null): number {
  return getTierQuota(tier);
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
) {
  // Apply security middleware (CORS, headers, OPTIONS handling)
  if (!applyMiddleware(req, res, ['POST', 'OPTIONS'])) return;

  // Require authentication
  const userId = requireAuth(req, res);
  if (!userId) return; // Response already sent by requireAuth

  // Parse and validate request body
  const bodyResult = parseBody(req);
  if (!bodyResult.success) {
    return safeErrorResponse(res, bodyResult.status, bodyResult.error);
  }

  const payload = (bodyResult.data?.payload as Record<string, unknown>) ?? {};

  // Validate generation request (styleId, imageUrl)
  const validation = validateGenerateRequest(payload);
  if (!validation.success) {
    return safeErrorResponse(res, 400, validation.error);
  }

  const { styleId } = validation.data;

  // Strip EXIF metadata (including GPS location) before the photo is stored,
  // moderated or sent for generation. Reject the upload if it cannot be read.
  let imageUrl: string;
  try {
    imageUrl = await stripImageMetadata(validation.data.imageUrl);
  } catch (metaErr) {
    console.warn('[enqueue] Could not process uploaded image:', metaErr);
    return safeErrorResponse(res, 400, 'INVALID_IMAGE', 'Could not read this photo. Try another photo.');
  }

  const sheetExpressions =
    styleId === STICKER_SHEET_STYLE_ID
      ? normalizeStickerExpressionIds(payload.expressions)
      : [];
  if (styleId === STICKER_SHEET_STYLE_ID) {
    const sheetError = validateStickerSheetExpressions(sheetExpressions);
    if (sheetError) {
      return safeErrorResponse(res, 400, 'INVALID_STICKER_SHEET', sheetError);
    }
  }

  // Hard-block new jobs while queue is paused (billing or daily cap)
  try {
    const pauseCheck = await shouldPauseQueue();
    if (pauseCheck.paused) {
      const body = generationUnavailableResponse();
      return res.status(503).json(body);
    }
  } catch (pauseErr) {
    console.warn('[enqueue] Pause check failed (proceeding):', pauseErr);
  }

  // Look up user
  let userTier: string | null = null;
  let subscriptionStatus: string | null = null;

  try {
    const userResult = await query<{ 
      subscription_tier: string; 
      subscription_status: string;
    }>(
      `
        SELECT subscription_tier, subscription_status
        FROM users
        WHERE id = $1
      `,
      [userId]
    );
    if (userResult.rows.length === 0) {
      return safeErrorResponse(res, 404, 'USER_NOT_FOUND', 'User account not found. Please sign up.');
    }
    
    subscriptionStatus = userResult.rows[0].subscription_status;
    userTier = userResult.rows[0].subscription_tier;
  } catch (userErr) {
    const err = userErr as Error;
    console.error('Failed to look up user:', err?.message ?? err);
    return safeErrorResponse(res, 500, 'USER_LOOKUP_FAILED', 'Failed to verify user account');
  }

  const closedTest = getClosedTestQuotaConfig();
  const isSubscribed = subscriptionStatus === 'active';
  const reviewerUnlocked =
    !isSubscribed && !closedTest.enabled ? await isReviewerUnlocked(userId) : false;
  const reviewerConfig = reviewerUnlocked ? await getReviewerUnlockConfig() : null;
  const isClosedTester = !isSubscribed && closedTest.enabled;
  const isReviewerAllowance = !isSubscribed && !isClosedTester && reviewerUnlocked;

  if (!isSubscribed && !isClosedTester && !isReviewerAllowance) {
    return safeErrorResponse(
      res,
      403,
      'SUBSCRIPTION_REQUIRED',
      'A subscription is required to generate images. Please subscribe to continue.'
    );
  }

  // Validate style exists
  const styleConfig = getStyleById(styleId);
  if (!styleConfig) {
    return res.status(400).json({
      ok: false,
      error: 'INVALID_STYLE_ID',
      message: `Invalid styleId: ${styleId}`,
    });
  }

  // Determine user tier and quota
  const effectiveTier = isClosedTester || isReviewerAllowance ? 'trial' : userTier || 'starter';
  const monthlyQuota = isClosedTester
    ? closedTest.totalQuota
    : isReviewerAllowance
      ? reviewerConfig!.totalQuota
      : getQuotaForTier(userTier);
  const rateLimitOptions =
    isClosedTester
      ? { dailyLimit: closedTest.dailyQuota }
      : isReviewerAllowance
        ? { dailyLimit: reviewerConfig!.dailyQuota }
        : undefined;

  // Check all rate limits (IP + Tier Burst + Daily Safety)
  const rateLimitCheck = await checkAllRateLimits(
    req,
    userId,
    effectiveTier,
    monthlyQuota,
    rateLimitOptions,
  );
  if (!rateLimitCheck.allowed) {
    return res.status(429).json({
      ok: false,
      error: 'RATE_LIMIT_EXCEEDED',
      message: rateLimitCheck.error,
      ...(rateLimitCheck.details ? { limits: rateLimitCheck.details } : {}),
    });
  }

  // Monthly / closed-test total quota check (primary limit)
  {
    const currentMonth = getCurrentMonthDate();
    const quotaLimit = monthlyQuota;

    try {
      const usageResult = await query<{ id: string; count: number }>(
        `
          SELECT id, count
          FROM usage_tracking
          WHERE user_id = $1 AND month = $2
        `,
        [userId, currentMonth]
      );

      let currentCount = 0;
      if (usageResult.rows.length === 0) {
        await query(
          `
            INSERT INTO usage_tracking (user_id, month, count, last_reset_at)
            VALUES ($1, $2, 0, NOW())
          `,
          [userId, currentMonth]
        );
      } else {
        currentCount = usageResult.rows[0].count ?? 0;
      }

      if (currentCount >= quotaLimit) {
        return res.status(429).json({
          ok: false,
          error: 'QUOTA_EXCEEDED',
          message: isClosedTester
            ? `Closed testing limit reached (${quotaLimit} images). Subscribe for more, or wait until next month.`
            : isReviewerAllowance
              ? `Reviewer unlock limit reached (${quotaLimit} images).`
              : `You've used all ${quotaLimit} images this month (${userTier} plan). Upgrade your plan or wait until next month.`,
          usage: {
            current: currentCount,
            limit: quotaLimit,
            month: currentMonth,
            tier: isClosedTester
              ? 'closed_test'
              : isReviewerAllowance
                ? 'reviewer_unlock'
                : userTier,
          },
        });
      }
    } catch (quotaErr) {
      console.error('Quota check failed:', quotaErr);
      return safeErrorResponse(res, 500, 'QUOTA_CHECK_FAILED', 'Failed to check usage quota');
    }
  }

  // Input moderation before job creation (keeps Replicate off the hot path in process-job).
  const moderation = await moderateEnqueueImage(imageUrl, userId);
  if (moderation && !moderation.allowed) {
    let infringementCount: number | null = null;
    try {
      const infResult = await query<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM infringements WHERE user_id = $1`,
        [userId],
      );
      infringementCount = infResult.rows[0]?.count ?? 0;
    } catch (infErr) {
      console.warn('[enqueue] infringement count failed:', infErr);
    }
    return res.status(400).json({
      ok: false,
      error: CONTENT_NOT_ALLOWED_CODE,
      message: humanizeJobError(CONTENT_NOT_ALLOWED_CODE),
      contentPolicyBlocked: true,
      contentPolicyConclusive: Boolean(moderation.conclusive),
      contentPolicySource: 'sightengine',
      infringementCount,
    });
  }

  // Create job as 'pending' (will be processed by queue worker)
  const priority = userTier === 'pro' ? 10 : userTier === 'popular' ? 5 : 1;

  try {
    if (styleId === STICKER_SHEET_STYLE_ID) {
      await ensureJobSheetExpressionsColumn();
    }
    const insertResult = await query<{ id: string }>(
      `
        INSERT INTO jobs (user_id, style_id, status, priority, input_image_url, created_at, sheet_expressions)
        VALUES ($1, $2, 'pending', $3, $4, NOW(), $5)
        RETURNING id
      `,
      [
        userId,
        styleId,
        priority,
        imageUrl,
        styleId === STICKER_SHEET_STYLE_ID ? sheetExpressions.join(',') : null,
      ]
    );

    const jobId = insertResult.rows[0]?.id;

    // Calculate queue position
    const queuePositionResult = await query<{ count: number }>(
      `
        SELECT COUNT(*)::int AS count
        FROM jobs
        WHERE status = 'pending'
          AND (
            priority > $1
            OR (priority = $1 AND created_at < NOW())
          )
      `,
      [priority]
    );
    const queuePosition = queuePositionResult.rows[0]?.count ?? 0;

    const estimatedWaitTime = await getEstimatedWaitTime(queuePosition);

    // Do not kick /api/cron/process-queue from here. An in-flight fetch to that
    // 60s worker can keep the isolate busy so Vercel never flushes this JSON
    // before enqueue's duration cap, and the client already kicks the queue.

    return res.status(200).json({
      ok: true,
      jobId,
      status: 'pending',
      queuePosition,
      estimatedWaitTime, // seconds
      priority,
      message: 'Job queued for processing'
    });
  } catch (dbErr) {
    console.error('Failed to create job:', dbErr);
    return safeErrorResponse(res, 500, 'JOB_CREATION_FAILED', 'Failed to queue job');
  }
}
