import {
  buildSessionCookieHeader,
  createSessionToken,
  getAdminPassword,
  jsonResponse,
  timingSafeEqualStrings,
  validateOrigin,
} from '../_lib/auth.js';

export async function POST(request: Request): Promise<Response> {
  if (!validateOrigin(request)) {
    return jsonResponse({ error: 'Invalid request origin.' }, 403);
  }

  const adminPassword = getAdminPassword();
  if (!adminPassword) {
    return jsonResponse(
      { error: 'Server authentication is not configured (missing ADMIN_PASSWORD).' },
      500,
    );
  }

  let password = '';
  try {
    const body = (await request.json()) as { password?: unknown };
    if (typeof body.password === 'string') {
      password = body.password;
    }
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
  }

  if (!password || !timingSafeEqualStrings(password, adminPassword)) {
    return jsonResponse({ error: 'Incorrect password.' }, 401);
  }

  const session = createSessionToken();
  if (!session) {
    return jsonResponse(
      { error: 'Server session signing is not configured (missing or short SESSION_SECRET).' },
      500,
    );
  }

  return jsonResponse(
    { ok: true, expiresAt: session.expiresAt },
    200,
    { 'Set-Cookie': buildSessionCookieHeader(session.token, request) },
  );
}
