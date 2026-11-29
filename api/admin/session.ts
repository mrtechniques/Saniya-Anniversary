import { getAuthenticatedSession, jsonResponse } from '../_lib/auth.js';

export async function GET(request: Request): Promise<Response> {
  const session = getAuthenticatedSession(request);
  if (!session) {
    return jsonResponse({ authenticated: false }, 200);
  }
  return jsonResponse(
    {
      authenticated: true,
      expiresAt: session.exp * 1000,
    },
    200,
  );
}
