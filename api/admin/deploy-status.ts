import type { IncomingMessage, ServerResponse } from 'node:http';
import { getAuthenticatedSession, getHeaderValue, sendJson } from '../_lib/auth.js';

interface VercelDeploymentItem {
  uid: string;
  state?: string;
  readyState?: string;
  url?: string;
  meta?: {
    githubCommitSha?: string;
  };
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed.' }, { Allow: 'GET' });
    return;
  }

  try {
    const session = getAuthenticatedSession(req);
    if (!session) {
      sendJson(res, 401, { error: 'Unauthorized: owner login required.' });
      return;
    }

    const token = process.env.VERCEL_TOKEN?.trim();
    const projectId = process.env.VERCEL_PROJECT_ID?.trim();
    const teamId = process.env.VERCEL_TEAM_ID?.trim();

    if (!token || !projectId) {
      sendJson(res, 200, {
        status: 'unverified',
        message:
          'Changes committed successfully. Vercel deployment has been triggered and is still processing.',
      });
      return;
    }

    const host = getHeaderValue(req, 'host') ?? 'localhost';
    const reqUrl = new URL(req.url ?? '/', `https://${host}`);
    const commitSha = reqUrl.searchParams.get('commitSha')?.trim() || '';

    const apiUrl = new URL('https://api.vercel.com/v6/deployments');
    apiUrl.searchParams.set('projectId', projectId);
    apiUrl.searchParams.set('target', 'production');
    apiUrl.searchParams.set('limit', '6');
    if (teamId) {
      apiUrl.searchParams.set('teamId', teamId);
    }

    const apiRes = await fetch(apiUrl.toString(), {
      headers: {
        Authorization: `Bearer ${token}`,
      },
      cache: 'no-store',
    });

    if (!apiRes.ok) {
      sendJson(res, 200, {
        status: 'unverified',
        message:
          'Changes committed successfully. Vercel deployment has been triggered and is still processing.',
      });
      return;
    }

    const data = (await apiRes.json()) as { deployments?: VercelDeploymentItem[] };
    const deployments = data.deployments ?? [];

    const matched = commitSha
      ? deployments.find((d) => d.meta?.githubCommitSha === commitSha)
      : deployments[0];

    if (!matched) {
      sendJson(res, 200, { status: 'deployment_triggered' });
      return;
    }

    const state = (matched.readyState ?? matched.state ?? '').toUpperCase();

    if (state === 'READY') {
      sendJson(res, 200, {
        status: 'ready',
        deploymentId: matched.uid,
        url: matched.url ? `https://${matched.url}` : undefined,
      });
      return;
    }

    if (state === 'ERROR' || state === 'CANCELED') {
      sendJson(res, 200, {
        status: 'failed',
        deploymentId: matched.uid,
      });
      return;
    }

    if (state === 'BUILDING' || state === 'INITIALIZING') {
      sendJson(res, 200, {
        status: 'building',
        deploymentId: matched.uid,
      });
      return;
    }

    sendJson(res, 200, {
      status: 'deployment_triggered',
      deploymentId: matched.uid,
    });
  } catch (err) {
    console.error(
      '[api/admin/deploy-status] Unexpected error:',
      err instanceof Error ? err.message : 'Unknown error',
    );
    sendJson(res, 200, {
      status: 'unverified',
      message:
        'Changes committed successfully. Vercel deployment has been triggered and is still processing.',
    });
  }
}
