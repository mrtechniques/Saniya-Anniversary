export interface GitHubConfigEnv {
  token: string;
  owner: string;
  repo: string;
  branch: string;
}

function stripQuotesAndWhitespace(val: string | undefined): string {
  if (!val) return '';
  return val.trim().replace(/^["']+|["']+$/g, '').trim();
}

export function getGitHubConfigEnv(): GitHubConfigEnv | null {
  const token = stripQuotesAndWhitespace(process.env.GITHUB_TOKEN);
  let owner = stripQuotesAndWhitespace(process.env.GITHUB_OWNER).replace(/^@/, '');
  let repo = stripQuotesAndWhitespace(process.env.GITHUB_REPO);
  let branch = stripQuotesAndWhitespace(process.env.GITHUB_BRANCH) || 'main';

  // Normalize if GITHUB_REPO was entered as a full URL or "owner/repo"
  repo = repo.replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '');
  if (repo.includes('/')) {
    const parts = repo.split('/').filter(Boolean);
    if (parts.length >= 2) {
      if (!owner) owner = parts[0];
      repo = parts[parts.length - 1];
    }
  }

  // Normalize if GITHUB_BRANCH was entered as "refs/heads/main"
  branch = branch.replace(/^refs\/heads\//i, '');

  if (!token || !owner || !repo) {
    return null;
  }
  return { token, owner, repo, branch };
}

export const CONFIG_FILE_PATH = 'public/data/anniversary.json';

export const GITHUB_HEADERS_BASE = {
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'Saniya-Anniversary-Publisher',
} as const;

export interface GitHubFileSnapshot {
  sha: string;
  content: Record<string, unknown>;
}

export async function fetchPublishedConfigFromGitHub(
  env: GitHubConfigEnv,
): Promise<GitHubFileSnapshot | null> {
  const url = `https://api.github.com/repos/${encodeURIComponent(env.owner)}/${encodeURIComponent(env.repo)}/contents/${CONFIG_FILE_PATH}?ref=${encodeURIComponent(env.branch)}`;
  const res = await fetch(url, {
    headers: {
      ...GITHUB_HEADERS_BASE,
      Authorization: `Bearer ${env.token}`,
    },
    cache: 'no-store',
  });

  if (res.status === 404) {
    const bodyText = await res.text().catch(() => '');
    console.warn(
      `[github] GET ${env.owner}/${env.repo}/${CONFIG_FILE_PATH}?ref=${env.branch} returned 404:`,
      bodyText.slice(0, 300),
    );
    return null;
  }

  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    console.error(
      `[github] GET ${env.owner}/${env.repo}/${CONFIG_FILE_PATH}?ref=${env.branch} failed (${res.status}):`,
      bodyText.slice(0, 300),
    );
    throw new Error(`GitHub read failed with status ${res.status}.`);
  }

  const data = (await res.json()) as { sha?: string; content?: string; encoding?: string };
  if (!data.sha || !data.content) {
    throw new Error('GitHub API response missing file sha or content.');
  }

  const decoded = Buffer.from(data.content, 'base64').toString('utf8');
  const parsed = JSON.parse(decoded) as Record<string, unknown>;
  return { sha: data.sha, content: parsed };
}

export function collectReferencedMediaUrls(config: Record<string, unknown>): Set<string> {
  const urls = new Set<string>();

  const hero = config.hero as Record<string, unknown> | undefined;
  if (hero && typeof hero.image === 'string' && hero.image.trim()) {
    urls.add(hero.image.trim());
  }

  const stories = Array.isArray(config.stories) ? (config.stories as Record<string, unknown>[]) : [];
  for (const s of stories) {
    if (s && typeof s.image === 'string' && s.image.trim()) {
      urls.add(s.image.trim());
    }
  }

  const photos = Array.isArray(config.photos) ? (config.photos as Record<string, unknown>[]) : [];
  for (const p of photos) {
    if (p && typeof p.src === 'string' && p.src.trim()) {
      urls.add(p.src.trim());
    }
  }

  const videos = Array.isArray(config.videos) ? (config.videos as Record<string, unknown>[]) : [];
  for (const v of videos) {
    if (v && typeof v.src === 'string' && v.src.trim()) {
      urls.add(v.src.trim());
    }
  }

  return urls;
}
