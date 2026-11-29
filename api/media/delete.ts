import { del } from '@vercel/blob';
import { getAuthenticatedSession, jsonResponse, validateOrigin } from '../_lib/auth.js';
import {
  collectReferencedMediaUrls,
  fetchPublishedConfigFromGitHub,
  getGitHubConfigEnv,
} from '../_lib/github.js';

export async function POST(request: Request): Promise<Response> {
  if (!validateOrigin(request)) {
    return jsonResponse({ error: 'Invalid request origin.' }, 403);
  }

  const session = getAuthenticatedSession(request);
  if (!session) {
    return jsonResponse({ error: 'Unauthorized: owner login required.' }, 401);
  }

  let urls: string[] = [];
  try {
    const body = (await request.json()) as { urls?: unknown };
    if (Array.isArray(body.urls)) {
      urls = body.urls.filter(
        (u): u is string =>
          typeof u === 'string' &&
          (u.startsWith('https://') || u.startsWith('http://')) &&
          u.includes('blob.vercel-storage.com'),
      );
    }
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  if (urls.length === 0) {
    return jsonResponse({ ok: true, deleted: [], skipped: [] }, 200);
  }

  // Safety check: never delete media still referenced by the currently published GitHub configuration
  const ghEnv = getGitHubConfigEnv();
  if (!ghEnv) {
    return jsonResponse(
      { error: 'GitHub configuration is missing; refusing unsafe media cleanup.' },
      500,
    );
  }

  let referencedUrls = new Set<string>();
  try {
    const snapshot = await fetchPublishedConfigFromGitHub(ghEnv);
    if (snapshot) {
      referencedUrls = collectReferencedMediaUrls(snapshot.content);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Could not verify published references.';
    return jsonResponse({ error: msg }, 502);
  }

  const toDelete = urls.filter((u) => !referencedUrls.has(u));
  const skipped = urls.filter((u) => referencedUrls.has(u));

  if (toDelete.length > 0) {
    await del(toDelete);
  }

  return jsonResponse({ ok: true, deleted: toDelete, skipped }, 200);
}
