import { upload } from '@vercel/blob/client';

export interface BlobUploadResult {
  ok: boolean;
  url?: string;
  error?: string;
}

export async function uploadMediaToVercelBlob(
  file: File,
  kind: 'photo' | 'video',
  onProgress?: (percentage: number) => void,
): Promise<BlobUploadResult> {
  const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const pathname = `anniversary/${kind}s/${cleanName}`;

  try {
    const blob = await upload(pathname, file, {
      access: 'public',
      handleUploadUrl: '/api/media/upload',
      clientPayload: JSON.stringify({
        kind,
        size: file.size,
      }),
      onUploadProgress: (progressEvent) => {
        onProgress?.(Math.round(progressEvent.percentage));
      },
    });

    return { ok: true, url: blob.url };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Upload to Vercel Blob failed.';
    return { ok: false, error: message };
  }
}
