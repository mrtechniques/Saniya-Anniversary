import type { IncomingMessage, ServerResponse } from 'node:http';
import { del } from '@vercel/blob';
import {
  getAuthenticatedSession,
  readJsonBody,
  sendJson,
  validateOrigin,
} from '../_lib/auth.js';
import {
  collectReferencedMediaUrls,
  fetchPublishedConfigFromGitHub,
  getGitHubConfigEnv,
} from '../_lib/github.js';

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

    const session = getAuthenticatedSession(req);
    if (!session) {
      sendJson(res, 401, { error: 'Unauthorized: owner login required.' });
      return;
    }

    let urls: string[] = [];
    try {
      const body = await readJsonBody<{ urls?: unknown }>(req);
      if (Array.isArray(body.urls)) {
        urls = body.urls.filter(
          (u): u is string =>
            typeof u === 'string' &&
            (u.startsWith('https://') || u.startsWith('http://')) &&
            u.includes('blob.vercel-storage.com'),
        );
      }
    } catch {
      sendJson(res, 400, { error: 'Invalid JSON request body.' });
      return;
    }

    if (urls.length === 0) {
      sendJson(res, 200, { ok: true, deleted: [], skipped: [] });
      return;
    }

    const ghEnv = getGitHubConfigEnv();
    if (!ghEnv) {
      sendJson(res, 500, {
        error: 'GitHub configuration is missing; refusing unsafe media cleanup.',
      });
      return;
    }

    let referencedUrls = new Set<string>();
    try {
      const snapshot = await fetchPublishedConfigFromGitHub(ghEnv);
      if (snapshot) {
        referencedUrls = collectReferencedMediaUrls(snapshot.content);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not verify published references.';
      sendJson(res, 502, { error: msg });
      return;
    }

    const toDelete = urls.filter((u) => !referencedUrls.has(u));
    const skipped = urls.filter((u) => referencedUrls.has(u));

    if (toDelete.length > 0) {
      await del(toDelete);
    }

    sendJson(res, 200, { ok: true, deleted: toDelete, skipped });
  } catch (err) {
    console.error(
      '[api/media/delete] Unexpected error:',
      err instanceof Error ? err.message : 'Unknown error',
    );
    sendJson(res, 500, { error: 'Unexpected error during media cleanup.' });
  }
}
