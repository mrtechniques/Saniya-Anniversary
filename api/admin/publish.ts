import { getAuthenticatedSession, jsonResponse, validateOrigin } from '../_lib/auth.js';
import {
  CONFIG_FILE_PATH,
  fetchPublishedConfigFromGitHub,
  getGitHubConfigEnv,
} from '../_lib/github.js';
import { validateServerPublishConfig } from '../_lib/validation.js';

export async function POST(request: Request): Promise<Response> {
  if (!validateOrigin(request)) {
    return jsonResponse({ error: 'Invalid request origin.' }, 403);
  }

  const session = getAuthenticatedSession(request);
  if (!session) {
    return jsonResponse({ error: 'Unauthorized: owner login required.' }, 401);
  }

  const ghEnv = getGitHubConfigEnv();
  if (!ghEnv) {
    return jsonResponse(
      {
        error:
          'Server GitHub publishing is not configured (GITHUB_TOKEN, GITHUB_OWNER, GITHUB_REPO).',
      },
      500,
    );
  }

  let incomingConfig: Record<string, unknown>;
  try {
    const body = (await request.json()) as { config?: unknown };
    if (!body.config || typeof body.config !== 'object') {
      return jsonResponse({ error: 'Missing "config" object in request body.' }, 400);
    }
    incomingConfig = body.config as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  const validation = validateServerPublishConfig(incomingConfig);
  if (!validation.valid) {
    return jsonResponse(
      { error: validation.errors[0] ?? 'Validation failed.', errors: validation.errors },
      400,
    );
  }

  try {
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
        Authorization: `Bearer ${ghEnv.token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: JSON.stringify(putBody),
    });

    if (putRes.status === 409) {
      return jsonResponse(
        {
          error:
            'Publishing conflict: the configuration was updated concurrently on GitHub. Please refresh and try publishing again.',
        },
        409,
      );
    }

    if (!putRes.ok) {
      return jsonResponse(
        { error: `GitHub commit failed with status ${putRes.status}.` },
        502,
      );
    }

    const putJson = (await putRes.json()) as {
      commit?: { sha?: string };
    };

    const commitSha = putJson.commit?.sha ?? '';
    const deploymentCheckAvailable = Boolean(
      process.env.VERCEL_TOKEN?.trim() && process.env.VERCEL_PROJECT_ID?.trim(),
    );

    return jsonResponse(
      {
        ok: true,
        commitSha,
        revision: nextRevision,
        updatedAt,
        branch: ghEnv.branch,
        deploymentCheckAvailable,
      },
      200,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected publishing error.';
    return jsonResponse({ error: message }, 500);
  }
}
