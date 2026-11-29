import { getAuthenticatedSession, jsonResponse } from '../_lib/auth.js';

interface VercelDeploymentItem {
  uid: string;
  state?: string;
  readyState?: string;
  url?: string;
  meta?: {
    githubCommitSha?: string;
  };
}

export async function GET(request: Request): Promise<Response> {
  const session = getAuthenticatedSession(request);
  if (!session) {
    return jsonResponse({ error: 'Unauthorized: owner login required.' }, 401);
  }

  const token = process.env.VERCEL_TOKEN?.trim();
  const projectId = process.env.VERCEL_PROJECT_ID?.trim();
  const teamId = process.env.VERCEL_TEAM_ID?.trim();

  if (!token || !projectId) {
    return jsonResponse(
      {
        status: 'unverified',
        message:
          'Changes committed successfully. Vercel deployment has been triggered and is still processing.',
      },
      200,
    );
  }

  const reqUrl = new URL(request.url);
  const commitSha = reqUrl.searchParams.get('commitSha')?.trim() || '';

  const apiUrl = new URL('https://api.vercel.com/v6/deployments');
  apiUrl.searchParams.set('projectId', projectId);
  apiUrl.searchParams.set('target', 'production');
  apiUrl.searchParams.set('limit', '6');
  if (teamId) {
    apiUrl.searchParams.set('teamId', teamId);
  }

  try {
    const res = await fetch(apiUrl.toString(), {
      headers: {
        Authorization: `Bearer ${token}`,
      },
      cache: 'no-store',
    });

    if (!res.ok) {
      return jsonResponse(
        {
          status: 'unverified',
          message:
            'Changes committed successfully. Vercel deployment has been triggered and is still processing.',
        },
        200,
      );
    }

    const data = (await res.json()) as { deployments?: VercelDeploymentItem[] };
    const deployments = data.deployments ?? [];

    const matched = commitSha
      ? deployments.find((d) => d.meta?.githubCommitSha === commitSha)
      : deployments[0];

    if (!matched) {
      return jsonResponse({ status: 'deployment_triggered' }, 200);
    }

    const state = (matched.readyState ?? matched.state ?? '').toUpperCase();

    if (state === 'READY') {
      return jsonResponse(
        {
          status: 'ready',
          deploymentId: matched.uid,
          url: matched.url ? `https://${matched.url}` : undefined,
        },
        200,
      );
    }

    if (state === 'ERROR' || state === 'CANCELED') {
      return jsonResponse(
        {
          status: 'failed',
          deploymentId: matched.uid,
        },
        200,
      );
    }

    if (state === 'BUILDING' || state === 'INITIALIZING') {
      return jsonResponse(
        {
          status: 'building',
          deploymentId: matched.uid,
        },
        200,
      );
    }

    return jsonResponse(
      {
        status: 'deployment_triggered',
        deploymentId: matched.uid,
      },
      200,
    );
  } catch {
    return jsonResponse(
      {
        status: 'unverified',
        message:
          'Changes committed successfully. Vercel deployment has been triggered and is still processing.',
      },
      200,
    );
  }
}
