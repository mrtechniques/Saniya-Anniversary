import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  getAuthenticatedSession,
  readJsonBody,
  sendJson,
  validateOrigin,
} from '../_lib/auth.js';
import {
  CONFIG_FILE_PATH,
  fetchPublishedConfigFromGitHub,
  getGitHubConfigEnv,
  GITHUB_HEADERS_BASE,
} from '../_lib/github.js';
import { validateServerPublishConfig } from '../_lib/validation.js';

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

    const ghEnv = getGitHubConfigEnv();
    if (!ghEnv) {
      console.error('[api/admin/publish] Missing GITHUB_TOKEN, GITHUB_OWNER, or GITHUB_REPO.');
      sendJson(res, 500, {
        error:
          'Server GitHub publishing is not configured (GITHUB_TOKEN, GITHUB_OWNER, GITHUB_REPO).',
      });
      return;
    }

    let incomingConfig: Record<string, unknown>;
    try {
      const body = await readJsonBody<{ config?: unknown }>(req);
      if (!body.config || typeof body.config !== 'object') {
        sendJson(res, 400, { error: 'Missing "config" object in request body.' });
        return;
      }
      incomingConfig = body.config as Record<string, unknown>;
    } catch {
      sendJson(res, 400, { error: 'Invalid JSON request body.' });
      return;
    }

    const validation = validateServerPublishConfig(incomingConfig);
    if (!validation.valid) {
      sendJson(res, 400, {
        error: validation.errors[0] ?? 'Validation failed.',
        errors: validation.errors,
      });
      return;
    }

    const existing = await fetchPublishedConfigFromGitHub(ghEnv);
    const prevRevision =
      existing && typeof existing.content.revision === 'number'
        ? existing.content.revision
        : 0;
    const nextRevision = prevRevision + 1;
    const updatedAt = new Date().toISOString();

    const finalPayload = {
      ...incomingConfig,
      schemaVersion: 1,
      version: 1,
      revision: nextRevision,
      updatedAt,
    };

    const encodedContent = Buffer.from(
      JSON.stringify(finalPayload, null, 2) + '\n',
      'utf8',
    ).toString('base64');

    const putUrl = `https://api.github.com/repos/${encodeURIComponent(ghEnv.owner)}/${encodeURIComponent(ghEnv.repo)}/contents/${CONFIG_FILE_PATH}`;

    const putBody: Record<string, unknown> = {
      message: `chore: publish anniversary configuration (rev ${nextRevision})`,
      content: encodedContent,
      branch: ghEnv.branch,
    };

    if (existing?.sha) {
      putBody.sha = existing.sha;
    }

    const putRes = await fetch(putUrl, {
      method: 'PUT',
      headers: {
        ...GITHUB_HEADERS_BASE,
        Authorization: `Bearer ${ghEnv.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(putBody),
    });

    if (putRes.status === 409) {
      sendJson(res, 409, {
        error:
          'Publishing conflict: the configuration was updated concurrently on GitHub. Please refresh and try publishing again.',
      });
      return;
    }

    if (!putRes.ok) {
      const rawErrText = await putRes.text().catch(() => '');
      let ghMessage = '';
      try {
        const parsedErr = JSON.parse(rawErrText) as { message?: string };
        ghMessage = parsedErr.message ?? '';
      } catch {
        ghMessage = rawErrText.slice(0, 200);
      }
      console.error(
        `[api/admin/publish] GitHub PUT ${ghEnv.owner}/${ghEnv.repo}/${CONFIG_FILE_PATH} (branch=${ghEnv.branch}, hasSha=${Boolean(existing?.sha)}) failed with status ${putRes.status}: ${ghMessage}`,
      );
      sendJson(res, 502, {
        error: `GitHub commit failed (HTTP ${putRes.status}) on ${ghEnv.owner}/${ghEnv.repo} [${ghEnv.branch}]${ghMessage ? `: ${ghMessage}` : '.'}`,
      });
      return;
    }

    const putJson = (await putRes.json()) as {
      commit?: { sha?: string };
    };

    const commitSha = putJson.commit?.sha ?? '';
    const deploymentCheckAvailable = Boolean(
      process.env.VERCEL_TOKEN?.trim() && process.env.VERCEL_PROJECT_ID?.trim(),
    );

    sendJson(res, 200, {
      ok: true,
      commitSha,
      revision: nextRevision,
      updatedAt,
      branch: ghEnv.branch,
      deploymentCheckAvailable,
    });
  } catch (err) {
    console.error(
      '[api/admin/publish] Unexpected error:',
      err instanceof Error ? err.message : 'Unknown error',
    );
    sendJson(res, 500, { error: 'Unexpected publishing error.' });
  }
}
