import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  buildClearSessionCookieHeader,
  sendJson,
  validateOrigin,
} from '../_lib/auth.js';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed.' }, { Allow: 'POST' });
    return;
  }

  try {
    if (!validateOrigin(req)) {
      sendJson(res, 403, { error: 'Invalid request origin.' });
      return;
    }

    sendJson(
      res,
      200,
      { ok: true },
      { 'Set-Cookie': buildClearSessionCookieHeader(req) },
    );
  } catch (err) {
    console.error(
      '[api/admin/logout] Unexpected error:',
      err instanceof Error ? err.message : 'Unknown error',
    );
    sendJson(res, 500, { error: 'Unexpected server error during sign out.' });
  }
}
