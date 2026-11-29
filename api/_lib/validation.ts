export const MINIMUM_PUBLISH_PHOTOS = 8;

export function isPublishableMediaUrl(src: unknown): boolean {
  if (typeof src !== 'string') return false;
  const trimmed = src.trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('/') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://')
  );
}

export interface ServerValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateServerPublishConfig(raw: unknown): ServerValidationResult {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, errors: ['Configuration payload must be a JSON object.'] };
  }

  const cfg = raw as Record<string, unknown>;
  const errors: string[] = [];

  const schemaVersion = cfg.schemaVersion ?? cfg.version;
  if (schemaVersion !== 1) {
    errors.push(`Unsupported schemaVersion (${String(schemaVersion ?? 'missing')}). Expected 1.`);
  }

  const couple = cfg.couple as Record<string, unknown> | undefined;
  if (!couple || typeof couple !== 'object') {
    errors.push('Missing couple configuration.');
  } else {
    if (typeof couple.groomName !== 'string' || !couple.groomName.trim()) {
      errors.push('Groom name is required.');
    }
    if (typeof couple.brideName !== 'string' || !couple.brideName.trim()) {
      errors.push('Bride name is required.');
    }
    if (
      typeof couple.weddingDate !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(couple.weddingDate.trim())
    ) {
      errors.push('Valid wedding date (YYYY-MM-DD) is required.');
    }
  }

  const hero = cfg.hero as Record<string, unknown> | undefined;
  if (!hero || typeof hero !== 'object') {
    errors.push('Missing hero configuration.');
  } else if (!isPublishableMediaUrl(hero.image)) {
    errors.push('Hero image must be a valid static path or uploaded Blob URL.');
  }

  const photos = Array.isArray(cfg.photos) ? (cfg.photos as Record<string, unknown>[]) : [];
  const validVisiblePhotos = photos.filter(
    (p) => p && p.visible !== false && isPublishableMediaUrl(p.src),
  );
  if (validVisiblePhotos.length < MINIMUM_PUBLISH_PHOTOS) {
    errors.push(
      `At least ${MINIMUM_PUBLISH_PHOTOS} valid photographs are required before publishing (got ${validVisiblePhotos.length}).`,
    );
  }

  const blobPreviewPhoto = photos.find(
    (p) => p && p.visible !== false && typeof p.src === 'string' && p.src.startsWith('blob:'),
  );
  if (blobPreviewPhoto) {
    errors.push('One or more photos still use temporary blob: URLs. Upload them before publishing.');
  }

  const stories = Array.isArray(cfg.stories) ? (cfg.stories as Record<string, unknown>[]) : [];
  const invalidStory = stories.find(
    (s) =>
      s &&
      s.visible !== false &&
      (typeof s.heading !== 'string' || !s.heading.trim() || !isPublishableMediaUrl(s.image)),
  );
  if (invalidStory) {
    errors.push('Every visible story chapter must have a title and valid image URL.');
  }

  // Zero videos is explicitly allowed; validate only visible videos
  const videos = Array.isArray(cfg.videos) ? (cfg.videos as Record<string, unknown>[]) : [];
  const invalidVideo = videos.find(
    (v) => v && v.visible !== false && !isPublishableMediaUrl(v.src),
  );
  if (invalidVideo) {
    errors.push('Every visible video must have a valid video URL.');
  }

  const letter = cfg.letter as Record<string, unknown> | undefined;
  if (
    !letter ||
    typeof letter.salutation !== 'string' ||
    !letter.salutation.trim() ||
    !Array.isArray(letter.paragraphs) ||
    letter.paragraphs.every((p) => typeof p !== 'string' || !p.trim())
  ) {
    errors.push('Anniversary letter must include a greeting and at least one paragraph.');
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
