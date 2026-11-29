import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  clearWebsiteConfig,
  cloneConfig,
  CONFIG_STORAGE_KEY,
  DEFAULT_WEBSITE_CONFIG,
  loadWebsiteConfig,
  resolveTemplateText,
  saveWebsiteConfig,
  validateImportedConfig,
  type WebsiteConfig,
} from '../config/anniversary';

interface ConfigContextValue {
  publishedConfig: WebsiteConfig;
  isLoadingPublished: boolean;
  publishedLoadError: string | null;
  draftConfig: WebsiteConfig;
  isDirty: boolean;
  lastSavedAt: number | null;
  hasLocalDraft: boolean;
  updateDraft: (updater: (prev: WebsiteConfig) => WebsiteConfig) => void;
  setDraftConfig: (next: WebsiteConfig) => void;
  saveLocalDraft: () => boolean;
  discardDraftChanges: () => void;
  resetToDefaults: () => void;
  applyImportedConfig: (imported: WebsiteConfig) => void;
  markPublishedSuccess: (nextPublished: WebsiteConfig) => void;
  refreshPublishedConfig: () => Promise<void>;
  exportConfigJson: () => string;
}

const ConfigContext = createContext<ConfigContextValue | null>(null);

function readLocalDraftIfPresent(): WebsiteConfig | null {
  try {
    const raw = window.localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return null;
    return loadWebsiteConfig();
  } catch {
    return null;
  }
}

export function ConfigProvider({ children }: { children: ReactNode }) {
  const [publishedConfig, setPublishedConfig] = useState<WebsiteConfig>(() =>
    cloneConfig(DEFAULT_WEBSITE_CONFIG),
  );
  const [isLoadingPublished, setIsLoadingPublished] = useState<boolean>(true);
  const [publishedLoadError, setPublishedLoadError] = useState<string | null>(null);

  const [hasLocalDraft, setHasLocalDraft] = useState<boolean>(() => {
    try {
      return Boolean(window.localStorage.getItem(CONFIG_STORAGE_KEY));
    } catch {
      return false;
    }
  });

  const [draftConfig, setDraftConfigState] = useState<WebsiteConfig>(() => {
    const localDraft = readLocalDraftIfPresent();
    return localDraft ?? cloneConfig(DEFAULT_WEBSITE_CONFIG);
  });

  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);

  const refreshPublishedConfig = useCallback(async () => {
    setIsLoadingPublished(true);
    setPublishedLoadError(null);
    try {
      const res = await fetch('/data/anniversary.json', { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} loading /data/anniversary.json`);
      }
      const raw = (await res.json()) as unknown;
      const validated = validateImportedConfig(raw);
      if (!validated.valid || !validated.config) {
        throw new Error(validated.error ?? 'Invalid /data/anniversary.json schema');
      }

      setPublishedConfig(validated.config);
      // Only overwrite draftConfig if the user doesn't have an active local draft
      setDraftConfigState((prevDraft) => {
        try {
          if (window.localStorage.getItem(CONFIG_STORAGE_KEY)) {
            return prevDraft;
          }
        } catch {
          // Ignore storage check error
        }
        return cloneConfig(validated.config!);
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to fetch published configuration.';
      console.error('[ConfigProvider] Using bundled fallback configuration:', message);
      setPublishedLoadError(message);
    } finally {
      setIsLoadingPublished(false);
    }
  }, []);

  useEffect(() => {
    void refreshPublishedConfig();
  }, [refreshPublishedConfig]);

  const isDirty = useMemo(
    () => JSON.stringify(publishedConfig) !== JSON.stringify(draftConfig),
    [publishedConfig, draftConfig],
  );

  // Sync browser page title and meta description with publishedConfig
  useEffect(() => {
    const resolvedTitle = resolveTemplateText(publishedConfig.couple.pageTitle, publishedConfig);
    if (resolvedTitle) {
      document.title = resolvedTitle;
    }

    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) {
      const groom = publishedConfig.couple.groomName.trim() || 'Arshad';
      const bride = publishedConfig.couple.brideName.trim() || 'Saniya';
      const tagline = resolveTemplateText(publishedConfig.hero.tagline, publishedConfig);
      metaDesc.setAttribute(
        'content',
        `${tagline} An anniversary keepsake from ${bride} to ${groom}.`,
      );
    }
  }, [publishedConfig]);

  const updateDraft = useCallback((updater: (prev: WebsiteConfig) => WebsiteConfig) => {
    setDraftConfigState((prev) => updater(prev));
  }, []);

  const setDraftConfig = useCallback((next: WebsiteConfig) => {
    setDraftConfigState(cloneConfig(next));
  }, []);

  const saveLocalDraft = useCallback(() => {
    const snapshot = cloneConfig(draftConfig);
    const ok = saveWebsiteConfig(snapshot);
    if (ok) {
      setHasLocalDraft(true);
      setLastSavedAt(Date.now());
    }
    return ok;
  }, [draftConfig]);

  const discardDraftChanges = useCallback(() => {
    clearWebsiteConfig();
    setHasLocalDraft(false);
    setDraftConfigState(cloneConfig(publishedConfig));
  }, [publishedConfig]);

  const resetToDefaults = useCallback(() => {
    const fresh = cloneConfig(DEFAULT_WEBSITE_CONFIG);
    setDraftConfigState(fresh);
    saveWebsiteConfig(fresh);
    setHasLocalDraft(true);
    setLastSavedAt(Date.now());
  }, []);

  const applyImportedConfig = useCallback((imported: WebsiteConfig) => {
    const snapshot = cloneConfig(imported);
    setDraftConfigState(snapshot);
    saveWebsiteConfig(snapshot);
    setHasLocalDraft(true);
    setLastSavedAt(Date.now());
  }, []);

  const markPublishedSuccess = useCallback((nextPublished: WebsiteConfig) => {
    const snapshot = cloneConfig(nextPublished);
    clearWebsiteConfig();
    setHasLocalDraft(false);
    setPublishedConfig(snapshot);
    setDraftConfigState(cloneConfig(snapshot));
    setLastSavedAt(Date.now());
  }, []);

  const exportConfigJson = useCallback(() => {
    return JSON.stringify(draftConfig, null, 2);
  }, [draftConfig]);

  const value = useMemo<ConfigContextValue>(
    () => ({
      publishedConfig,
      isLoadingPublished,
      publishedLoadError,
      draftConfig,
      isDirty,
      lastSavedAt,
      hasLocalDraft,
      updateDraft,
      setDraftConfig,
      saveLocalDraft,
      discardDraftChanges,
      resetToDefaults,
      applyImportedConfig,
      markPublishedSuccess,
      refreshPublishedConfig,
      exportConfigJson,
    }),
    [
      publishedConfig,
      isLoadingPublished,
      publishedLoadError,
      draftConfig,
      isDirty,
      lastSavedAt,
      hasLocalDraft,
      updateDraft,
      setDraftConfig,
      saveLocalDraft,
      discardDraftChanges,
      resetToDefaults,
      applyImportedConfig,
      markPublishedSuccess,
      refreshPublishedConfig,
      exportConfigJson,
    ],
  );

  return <ConfigContext.Provider value={value}>{children}</ConfigContext.Provider>;
}

export function useWebsiteConfig(): ConfigContextValue {
  const ctx = useContext(ConfigContext);
  if (!ctx) {
    throw new Error('useWebsiteConfig must be used inside ConfigProvider');
  }
  return ctx;
}
