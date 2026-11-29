import type { IncomingMessage, ServerResponse } from 'node:http';
import { getAuthenticatedSession, sendJson } from '../_lib/auth.js';

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed.' }, { Allow: 'GET' });
    return;
  }

  try {
    const session = getAuthenticatedSession(req);
    if (!session) {
      sendJson(res, 200, { authenticated: false });
      return;
    }

    sendJson(res, 200, {
      authenticated: true,
      expiresAt: session.exp * 1000,
    });
  } catch (err) {
    console.error(
      '[api/admin/session] Unexpected error:',
      err instanceof Error ? err.message : 'Unknown error',
    );
    sendJson(res, 200, { authenticated: false });
  }
}
