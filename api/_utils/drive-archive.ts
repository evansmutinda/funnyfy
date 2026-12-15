/**
 * Copy a finished caricature into the funnyfyappgdrives Google account.
 *
 *   replicate/            parent folder (created once)
 *     {userId}/           one folder per user
 *       {date}_{style}_{jobId}.png
 *
 * The phone keeps using the temporary Replicate URL. A Drive failure does not
 * fail the job. Requires GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET,
 * and GOOGLE_DRIVE_REFRESH_TOKEN. Optional GOOGLE_DRIVE_PARENT_FOLDER_ID pins
 * the replicate folder after this app has created it.
 */

import { query } from './db';

const PARENT_FOLDER_NAME = 'replicate';
const SETTINGS_KEY = 'drive_replicate_folder';
const DOWNLOAD_TIMEOUT_MS = 20_000;
const MAX_BYTES = 20 * 1024 * 1024;

let missingEnvWarned = false;

type JobArchiveRow = {
  id: string;
  user_id: string | null;
  style_id: string;
  status: string;
  output_image_url: string | null;
  drive_file_id: string | null;
};

function driveConfigured(): boolean {
  const ok = Boolean(
    process.env.GOOGLE_DRIVE_CLIENT_ID &&
      process.env.GOOGLE_DRIVE_CLIENT_SECRET &&
      process.env.GOOGLE_DRIVE_REFRESH_TOKEN
  );
  if (!ok && !missingEnvWarned) {
    missingEnvWarned = true;
    console.warn(
      '[drive-archive] Google Drive env is not set; results stay on the temporary Replicate link'
    );
  }
  return ok;
}

async function ensureSettingsTable(): Promise<void> {
  await query(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

async function accessToken(): Promise<string> {
  const body = new URLSearchParams({
    client_id: process.env.GOOGLE_DRIVE_CLIENT_ID || '',
    client_secret: process.env.GOOGLE_DRIVE_CLIENT_SECRET || '',
    refresh_token: process.env.GOOGLE_DRIVE_REFRESH_TOKEN || '',
    grant_type: 'refresh_token',
  });
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !data.access_token) {
    const detail = [data.error, data.error_description].filter(Boolean).join(': ');
    throw new Error(`Drive token failed (${res.status})${detail ? ` ${detail}` : ''}`);
  }
  return data.access_token;
}

function escapeQuery(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function driveJson(token: string, url: string, init?: RequestInit): Promise<Record<string, unknown>> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.headers || {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(`Drive API ${res.status}: ${JSON.stringify(data).slice(0, 300)}`);
  }
  return data;
}

async function findFolder(token: string, name: string, parentId: string): Promise<string | null> {
  const q = [
    `name = '${escapeQuery(name)}'`,
    "mimeType = 'application/vnd.google-apps.folder'",
    `'${escapeQuery(parentId)}' in parents`,
    'trashed = false',
  ].join(' and ');
  const url =
    'https://www.googleapis.com/drive/v3/files?fields=files(id)&pageSize=1&spaces=drive&q=' +
    encodeURIComponent(q);
  const data = await driveJson(token, url);
  const files = data.files;
  if (!Array.isArray(files) || files.length === 0) return null;
  const id = (files[0] as { id?: string }).id;
  return typeof id === 'string' ? id : null;
}

async function createFolder(token: string, name: string, parentId: string): Promise<string> {
  const data = await driveJson(token, 'https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentId],
    }),
  });
  if (typeof data.id !== 'string') throw new Error('Drive folder create returned no id');
  return data.id;
}

async function parentFolderId(token: string): Promise<string> {
  const pinned = process.env.GOOGLE_DRIVE_PARENT_FOLDER_ID?.trim();
  if (pinned) return pinned;

  await ensureSettingsTable();
  const stored = await query<{ value: { id?: string } }>(
    `SELECT value FROM app_settings WHERE key = $1`,
    [SETTINGS_KEY]
  );
  const storedId = stored.rows[0]?.value?.id;
  if (storedId) return storedId;

  const existing = await findFolder(token, PARENT_FOLDER_NAME, 'root');
  const id = existing || (await createFolder(token, PARENT_FOLDER_NAME, 'root'));
  await query(
    `INSERT INTO app_settings (key, value, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [SETTINGS_KEY, JSON.stringify({ id })]
  );
  return id;
}

async function userFolderId(token: string, userId: string, parentId: string): Promise<string> {
  const stored = await query<{ drive_folder_id: string | null }>(
    `SELECT drive_folder_id FROM users WHERE id = $1`,
    [userId]
  );
  if (stored.rows[0]?.drive_folder_id) return stored.rows[0].drive_folder_id;

  const existing = await findFolder(token, userId, parentId);
  const id = existing || (await createFolder(token, userId, parentId));
  await query(
    `UPDATE users SET drive_folder_id = $1, updated_at = NOW()
     WHERE id = $2 AND drive_folder_id IS NULL`,
    [id, userId]
  );
  return id;
}

function fileName(styleId: string, jobId: string, contentType: string): string {
  const day = new Date().toISOString().slice(0, 10);
  const style = styleId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'style';
  const ext = contentType.includes('jpeg') || contentType.includes('jpg')
    ? 'jpg'
    : contentType.includes('webp')
      ? 'webp'
      : 'png';
  return `${day}_${style}_${jobId}.${ext}`;
}

async function uploadFile(
  token: string,
  folderId: string,
  name: string,
  bytes: Buffer,
  contentType: string
): Promise<string> {
  const boundary = `funnyfy_${Date.now().toString(16)}`;
  const meta = JSON.stringify({ name, parents: [folderId] });
  const head = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n` +
      `--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`
  );
  const tail = Buffer.from(`\r\n--${boundary}--`);
  const body = Buffer.concat([head, bytes, tail]);
  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
  const data = (await res.json().catch(() => ({}))) as { id?: string };
  if (!res.ok || !data.id) {
    throw new Error(`Drive upload failed (${res.status})`);
  }
  return data.id;
}

async function downloadOutput(url: string): Promise<{ bytes: Buffer; contentType: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'image/*,*/*' },
    });
    if (!res.ok) throw new Error(`output download ${res.status}`);
    const contentType = (res.headers.get('content-type') || 'image/png').split(';')[0].trim();
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_BYTES) {
      throw new Error(`output size ${bytes.byteLength}`);
    }
    return { bytes, contentType: contentType.startsWith('image/') ? contentType : 'image/png' };
  } finally {
    clearTimeout(timer);
  }
}

async function archiveJobOutputInner(jobId: string): Promise<void> {
  const jobResult = await query<JobArchiveRow>(
    `SELECT id, user_id, style_id, status, output_image_url, drive_file_id
     FROM jobs WHERE id = $1`,
    [jobId]
  );
  const job = jobResult.rows[0];
  if (!job || job.status !== 'completed' || !job.output_image_url || job.drive_file_id) return;
  if (!job.user_id) {
    console.warn('[drive-archive] skipping job with no user', jobId);
    return;
  }
  if (!/^https?:\/\//i.test(job.output_image_url)) return;

  // Claim before upload so cron + /api/job cannot race and write two Drive files.
  // Embed claim start time so stale reclaim uses upload age, not job completed_at.
  const claim = `pending:${Date.now()}:${job.id}`;
  const claimed = await query<{ id: string }>(
    `UPDATE jobs SET drive_file_id = $1
     WHERE id = $2 AND status = 'completed' AND drive_file_id IS NULL
     RETURNING id`,
    [claim, job.id]
  );
  if (!claimed.rows[0]) return;

  try {
    const token = await accessToken();
    const parentId = await parentFolderId(token);
    const folderId = await userFolderId(token, job.user_id, parentId);
    const image = await downloadOutput(job.output_image_url);
    const name = fileName(job.style_id, job.id, image.contentType);
    const fileId = await uploadFile(token, folderId, name, image.bytes, image.contentType);

    await query(
      `UPDATE jobs SET drive_file_id = $1 WHERE id = $2 AND drive_file_id = $3`,
      [fileId, job.id, claim]
    );
    console.log('[drive-archive] stored', job.id, `replicate/${job.user_id}/${name}`);
  } catch (err) {
    await query(
      `UPDATE jobs SET drive_file_id = NULL WHERE id = $1 AND drive_file_id = $2`,
      [job.id, claim]
    );
    throw err;
  }
}

/** Best-effort. Never throws, so a Drive problem cannot fail a generation. */
export async function archiveJobOutput(jobId: string): Promise<void> {
  if (!driveConfigured()) return;
  try {
    await archiveJobOutputInner(jobId);
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === '42703') {
      console.error('[drive-archive] missing column. Run api/migrations-drive-archive.sql');
      return;
    }
    console.error('[drive-archive] failed', jobId, err);
  }
}

/**
 * Copy recently finished jobs that never made it to Drive.
 * Replicate delivery URLs expire after about an hour, so this only looks at
 * the last 50 minutes. Also clears claims left behind when a worker died
 * mid-upload.
 */
export async function retryUnarchivedDriveJobs(limit = 2): Promise<number> {
  if (!driveConfigured()) return 0;

  try {
    // Only clear claims whose upload started >2 minutes ago. Using completed_at
    // could release a live claim mid-upload and create a second Drive copy.
    await query(
      `UPDATE jobs
       SET drive_file_id = NULL
       WHERE drive_file_id LIKE 'pending:%'
         AND (
           CASE
             WHEN drive_file_id ~ '^pending:[0-9]+:'
               THEN to_timestamp((split_part(drive_file_id, ':', 2))::double precision / 1000.0)
                    < NOW() - INTERVAL '2 minutes'
             ELSE completed_at < NOW() - INTERVAL '2 minutes'
           END
         )`
    );

    const pending = await query<{ id: string }>(
      `SELECT id FROM jobs
       WHERE status = 'completed'
         AND output_image_url IS NOT NULL
         AND drive_file_id IS NULL
         AND completed_at > NOW() - INTERVAL '50 minutes'
       ORDER BY completed_at ASC
       LIMIT $1`,
      [limit]
    );

    for (const row of pending.rows) {
      await archiveJobOutput(row.id);
    }
    return pending.rows.length;
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === '42703') {
      console.error('[drive-archive] missing column. Run api/migrations-drive-archive.sql');
      return 0;
    }
    console.error('[drive-archive] retry failed', err);
    return 0;
  }
}
