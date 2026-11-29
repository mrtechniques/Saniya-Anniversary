import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import {
  getAuthenticatedSession,
  readJsonBody,
  sendJson,
  validateOrigin,
} from '../_lib/auth.js';

const PHOTO_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif']);
const VIDEO_EXTS = new Set(['.mp4', '.mov', '.mkv', '.webm', '.m4v', '.avi']);

const PHOTO_CONTENT_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'image/heic-sequence',
  'image/heif-sequence',
  'application/octet-stream',
];

const VIDEO_CONTENT_TYPES = [
  'video/mp4',
  'video/quicktime',
  'video/x-matroska',
  'video/webm',
  'video/x-m4v',
  'video/x-msvideo',
  'video/avi',
  'application/octet-stream',
];

function getExt(pathname: string): string {
  const idx = pathname.lastIndexOf('.');
  return idx >= 0 ? pathname.slice(idx).toLowerCase() : '';
}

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

    let body: HandleUploadBody;
    try {
      body = await readJsonBody<HandleUploadBody>(req);
    } catch {
      sendJson(res, 400, { error: 'Invalid upload request payload.' });
      return;
    }

    const json = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const session = getAuthenticatedSession(req);
        if (!session) {
          throw new Error('Unauthorized: owner login required.');
        }

        let mediaKind: 'photo' | 'video' = 'photo';
        let fileSize = 0;
        if (clientPayload) {
          try {
            const parsed = JSON.parse(clientPayload) as {
              kind?: 'photo' | 'video';
              size?: number;
            };
            if (parsed.kind === 'video') mediaKind = 'video';
            if (typeof parsed.size === 'number') fileSize = parsed.size;
          } catch {
            // Ignore malformed optional clientPayload
          }
        }

        const ext = getExt(pathname);
        const isPhoto = mediaKind === 'photo' && PHOTO_EXTS.has(ext);
        const isVideo = mediaKind === 'video' && VIDEO_EXTS.has(ext);

        if (!isPhoto && !isVideo) {
          throw new Error(
            `Unsupported ${mediaKind} file extension "${ext || 'unknown'}".`,
          );
        }

        const maxBytes = mediaKind === 'photo' ? 100 * 1024 * 1024 : 500 * 1024 * 1024;
        if (fileSize > maxBytes) {
          throw new Error(
            `File exceeds maximum allowed size of ${mediaKind === 'photo' ? '100 MB' : '500 MB'}.`,
          );
        }

        return {
          allowedContentTypes:
            mediaKind === 'photo' ? PHOTO_CONTENT_TYPES : VIDEO_CONTENT_TYPES,
          maximumSizeInBytes: maxBytes,
          addRandomSuffix: true,
          tokenPayload: JSON.stringify({
            kind: mediaKind,
            uploadedAt: new Date().toISOString(),
          }),
        };
      },
      onUploadCompleted: async () => {
        // Configuration is committed once on Publish Changes, not per upload.
      },
    });

    sendJson(res, 200, json);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Upload failed.';
    const status = message.startsWith('Unauthorized') ? 401 : 400;
    console.error('[api/media/upload] Error:', message);
    sendJson(res, status, { error: message });
  }
}
