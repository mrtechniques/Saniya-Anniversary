import {
  buildClearSessionCookieHeader,
  jsonResponse,
  validateOrigin,
} from '../_lib/auth.js';

export async function POST(request: Request): Promise<Response> {
  if (!validateOrigin(request)) {
    return jsonResponse({ error: 'Invalid request origin.' }, 403);
  }

  return jsonResponse(
    { ok: true },
    200,
    { 'Set-Cookie': buildClearSessionCookieHeader(request) },
  );
}
