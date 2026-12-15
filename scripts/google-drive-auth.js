#!/usr/bin/env node
/**
 * One-time sign-in as the funnyfyappgdrives Google account.
 * Prints a refresh token to store in Vercel as GOOGLE_DRIVE_REFRESH_TOKEN.
 *
 * Usage (from the repo root, after the OAuth client exists):
 *   $env:GOOGLE_DRIVE_CLIENT_ID="..."
 *   $env:GOOGLE_DRIVE_CLIENT_SECRET="..."
 *   node scripts/google-drive-auth.js
 *
 * In Google Cloud, the OAuth client must allow this redirect:
 *   http://127.0.0.1:42813/callback
 * Add funnyfyappgdrives as a test user, then sign in as that account.
 *
 * Publish the OAuth consent screen (Audience → Publish app). While the app
 * stays in Testing, Google expires the refresh token after 7 days and Drive
 * copies stop with "invalid_grant". drive.file does not need verification.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');

const REDIRECT = 'http://127.0.0.1:42813/callback';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const PORT = 42813;

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  }
}

loadEnvFile(path.join(__dirname, '..', '.env.local'));
loadEnvFile(path.join(__dirname, '..', '.env'));

const clientId = process.env.GOOGLE_DRIVE_CLIENT_ID;
const clientSecret = process.env.GOOGLE_DRIVE_CLIENT_SECRET;

if (!clientId || !clientSecret) {
  console.error('Set GOOGLE_DRIVE_CLIENT_ID and GOOGLE_DRIVE_CLIENT_SECRET first.');
  process.exit(1);
}

const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
authUrl.searchParams.set('client_id', clientId);
authUrl.searchParams.set('redirect_uri', REDIRECT);
authUrl.searchParams.set('response_type', 'code');
authUrl.searchParams.set('scope', SCOPE);
authUrl.searchParams.set('access_type', 'offline');
authUrl.searchParams.set('prompt', 'consent');

function openBrowser(url) {
  const command =
    process.platform === 'win32'
      ? `start "" "${url}"`
      : process.platform === 'darwin'
        ? `open "${url}"`
        : `xdg-open "${url}"`;
  exec(command, () => {});
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', REDIRECT);
  if (url.pathname !== '/callback') {
    res.writeHead(404);
    res.end('Not found');
    return;
  }

  const oauthError = url.searchParams.get('error');
  const code = url.searchParams.get('code');
  if (oauthError || !code) {
    res.writeHead(400, { 'Content-Type': 'text/plain' });
    res.end('Google did not return a code. You can close this tab.');
    console.error('OAuth failed:', oauthError || 'missing code');
    server.close();
    process.exit(1);
  }

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: REDIRECT,
        grant_type: 'authorization_code',
      }),
    });
    const data = await tokenRes.json();
    if (!tokenRes.ok || !data.refresh_token) {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Token exchange failed. See the terminal.');
      console.error('Token exchange failed:', data);
      server.close();
      process.exit(1);
    }

    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Signed in. Copy the refresh token from the terminal, then close this tab.');
    console.log('\nGOOGLE_DRIVE_REFRESH_TOKEN=\n');
    console.log(data.refresh_token);
    console.log(
      '\nPut that value in Vercel (Production and Preview), then redeploy.\n' +
        'Also run api/migrations-drive-archive.sql in the Supabase SQL editor.\n' +
        'Sign-in must be the funnyfyappgdrives account.\n'
    );
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'text/plain' });
    res.end('Token exchange failed. See the terminal.');
    console.error(err);
    process.exitCode = 1;
  } finally {
    server.close();
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('Opening Google sign-in. Use the funnyfyappgdrives account.');
  console.log(authUrl.toString());
  openBrowser(authUrl.toString());
});
