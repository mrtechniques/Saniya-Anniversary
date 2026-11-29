import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  buildSessionCookieHeader,
  createSessionToken,
  getAdminPassword,
  readJsonBody,
  sendJson,
  timingSafeEqualStrings,
  validateOrigin,
} from '../_lib/auth.js';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed.' }, { Allow: 'POST' });
    return;
  }

  try {
    if (!validateOrigin(req)) {
      console.warn('[api/admin/login] Blocked request due to origin mismatch.');
      sendJson(res, 403, { error: 'Invalid request origin.' });
      return;
    }

    const adminPassword = getAdminPassword();
    if (!adminPassword) {
      console.error('[api/admin/login] ADMIN_PASSWORD environment variable is not configured.');
      sendJson(res, 500, { error: 'Server authentication is not configured.' });
      return;
    }

    let password = '';
    try {
      const body = await readJsonBody<{ password?: unknown }>(req);
      if (typeof body.password === 'string') {
        password = body.password;
      }
    } catch {
      sendJson(res, 400, { error: 'Invalid JSON request body.' });
      return;
    }

    if (!password || !timingSafeEqualStrings(password, adminPassword)) {
      sendJson(res, 401, { error: 'Incorrect password.' });
      return;
    }

    const session = createSessionToken();
    if (!session) {
      console.error(
        '[api/admin/login] SESSION_SECRET environment variable is missing or shorter than 16 characters.',
      );
      sendJson(res, 500, { error: 'Server session signing is not configured.' });
      return;
    }

    sendJson(
      res,
      200,
      { ok: true, expiresAt: session.expiresAt },
      { 'Set-Cookie': buildSessionCookieHeader(session.token, req) },
    );
  } catch (err) {
    console.error(
      '[api/admin/login] Unexpected error:',
      err instanceof Error ? err.message : 'Unknown error',
    );
    sendJson(res, 500, { error: 'Unexpected server error during sign in.' });
  }
}
