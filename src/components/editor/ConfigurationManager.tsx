import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Info,
  Loader2,
  Rocket,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  getValidVisiblePhotos,
  MINIMUM_PUBLISH_PHOTOS,
  validateImportedConfig,
  validatePublishConfig,
  type WebsiteConfig,
} from '../../config/anniversary';
import { formatReadableDate } from '../../config/dateUtils';
import { useWebsiteConfig } from '../../context/ConfigContext';
import {
  buttonPrimaryClass,
  buttonSecondaryClass,
  EditorCard,
} from './EditorPrimitives';

type PublishPhase =
  | 'idle'
  | 'preparing'
  | 'validating'
  | 'committing'
  | 'deployment_triggered'
  | 'building'
  | 'ready'
  | 'unverified'
  | 'failed';

const PHASE_LABELS: Record<Exclude<PublishPhase, 'idle'>, string> = {
  preparing: 'Preparing changes...',
  validating: 'Validating configuration...',
  committing: 'Saving configuration to GitHub...',
  deployment_triggered: 'Deployment triggered on Vercel...',
  building: 'Building production website...',
  ready: 'Your anniversary website has been successfully updated.',
  unverified:
    'Changes committed successfully. Vercel deployment has been triggered and is still processing.',
  failed: 'Publishing or deployment failed.',
};

function collectBlobUrls(config: WebsiteConfig): Set<string> {
  const urls = new Set<string>();
  const addIfBlob = (url?: string) => {
    if (url && url.includes('blob.vercel-storage.com')) {
      urls.add(url);
    }
  };
  addIfBlob(config.hero.image);
  config.stories.forEach((s) => addIfBlob(s.image));
  config.photos.forEach((p) => addIfBlob(p.src));
  config.videos.forEach((v) => addIfBlob(v.src));
  return urls;
}

interface ConfigurationManagerProps {
  onNotify: (type: 'success' | 'error', message: string) => void;
}

export function ConfigurationManager({ onNotify }: ConfigurationManagerProps) {
  const {
    publishedConfig,
    draftConfig,
    isDirty,
    saveLocalDraft,
    discardDraftChanges,
    resetToDefaults,
    applyImportedConfig,
    markPublishedSuccess,
    exportConfigJson,
  } = useWebsiteConfig();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingImport, setPendingImport] = useState<WebsiteConfig | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const [publishPhase, setPublishPhase] = useState<PublishPhase>('idle');
  const [publishError, setPublishError] = useState<string | null>(null);
  const [commitInfo, setCommitInfo] = useState<{
    commitSha: string;
    revision: number;
    branch?: string;
  } | null>(null);
  const [unusedBlobUrls, setUnusedBlobUrls] = useState<string[]>([]);
  const [cleaningUp, setCleaningUp] = useState(false);

  const publishValidation = validatePublishConfig(draftConfig);
  const validPhotoCount = getValidVisiblePhotos(draftConfig).length;
  const isPublishing =
    publishPhase === 'preparing' ||
    publishPhase === 'validating' ||
    publishPhase === 'committing' ||
    publishPhase === 'deployment_triggered' ||
    publishPhase === 'building';

  // Poll Vercel deployment status when commit succeeds and VERCEL_TOKEN is configured
  useEffect(() => {
    if (
      (publishPhase !== 'deployment_triggered' && publishPhase !== 'building') ||
      !commitInfo?.commitSha
    ) {
      return;
    }

    let cancelled = false;
    let attempts = 0;
    const maxAttempts = 45; // ~3 minutes

    const poll = async () => {
      if (cancelled) return;
      attempts += 1;
      try {
        const res = await fetch(
          `/api/admin/deploy-status?commitSha=${encodeURIComponent(commitInfo.commitSha)}`,
          { cache: 'no-store' },
        );
        const data = (await res.json().catch(() => ({}))) as {
          status?: string;
          message?: string;
        };

        if (cancelled) return;

        if (data.status === 'ready') {
          setPublishPhase('ready');
          onNotify('success', PHASE_LABELS.ready);
          return;
        }
        if (data.status === 'failed') {
          setPublishPhase('failed');
          setPublishError('Vercel production build failed. Check Vercel deployment logs.');
          onNotify('error', 'Vercel production build failed.');
          return;
        }
        if (data.status === 'unverified') {
          setPublishPhase('unverified');
          onNotify('success', PHASE_LABELS.unverified);
          return;
        }
        if (data.status === 'building') {
          setPublishPhase('building');
        }
      } catch {
        // Keep polling until maxAttempts
      }

      if (attempts >= maxAttempts && !cancelled) {
        setPublishPhase('unverified');
        return;
      }

      if (!cancelled) {
        window.setTimeout(() => void poll(), 4000);
      }
    };

    const timer = window.setTimeout(() => void poll(), 3000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [commitInfo?.commitSha, onNotify, publishPhase]);

  const handlePublishLive = async () => {
    if (isPublishing) return;

    setPublishError(null);
    setPublishPhase('preparing');

    const prevPublishedBlobs = collectBlobUrls(publishedConfig);

    setPublishPhase('validating');
    if (!publishValidation.valid) {
      setPublishPhase('failed');
      const msg = publishValidation.errors[0] ?? 'Validation failed.';
      setPublishError(msg);
      onNotify('error', msg);
      return;
    }

    setPublishPhase('committing');
    try {
      const res = await fetch('/api/admin/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config: draftConfig }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        commitSha?: string;
        revision?: number;
        updatedAt?: string;
        branch?: string;
        deploymentCheckAvailable?: boolean;
        error?: string;
      };

      if (!res.ok || !data.ok) {
        setPublishPhase('failed');
        const errMsg = data.error ?? `Publish failed with status ${res.status}.`;
        setPublishError(errMsg);
        onNotify('error', errMsg);
        return;
      }

      const nextPublished: WebsiteConfig = {
        ...draftConfig,
        schemaVersion: 1,
        version: 1,
        revision: data.revision ?? draftConfig.revision + 1,
        updatedAt: data.updatedAt ?? new Date().toISOString(),
      };

      markPublishedSuccess(nextPublished);

      // Compute unused Blob URLs from previous published config for optional safe cleanup
      const nextBlobs = collectBlobUrls(nextPublished);
      const orphaned = Array.from(prevPublishedBlobs).filter((url) => !nextBlobs.has(url));
      setUnusedBlobUrls(orphaned);

      setCommitInfo({
        commitSha: data.commitSha ?? '',
        revision: nextPublished.revision,
        branch: data.branch,
      });

      if (data.deploymentCheckAvailable && data.commitSha) {
        setPublishPhase('deployment_triggered');
      } else {
        setPublishPhase('unverified');
        onNotify('success', PHASE_LABELS.unverified);
      }
    } catch {
      setPublishPhase('failed');
      const errMsg = 'Could not reach /api/admin/publish. Ensure you are running on Vercel.';
      setPublishError(errMsg);
      onNotify('error', errMsg);
    }
  };

  const handleCleanupUnusedMedia = async () => {
    if (unusedBlobUrls.length === 0 || cleaningUp) return;
    setCleaningUp(true);
    try {
      const res = await fetch('/api/media/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls: unusedBlobUrls }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        deleted?: string[];
        error?: string;
      };
      if (!res.ok || !data.ok) {
        onNotify('error', data.error ?? 'Failed to delete unused Blob media.');
        return;
      }
      setUnusedBlobUrls([]);
      onNotify('success', `Cleaned up ${data.deleted?.length ?? 0} unused Blob asset(s).`);
    } catch {
      onNotify('error', 'Failed to reach /api/media/delete.');
    } finally {
      setCleaningUp(false);
    }
  };

  const handleSaveDraft = () => {
    const ok = saveLocalDraft();
    if (ok) {
      onNotify('success', 'Temporary draft saved in this browser.');
    } else {
      onNotify('error', 'Could not save local draft.');
    }
  };

  const downloadJson = (filename: string) => {
    const json = exportConfigJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImportFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImportError(null);
    setPendingImport(null);

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result ?? '');
        const parsed = JSON.parse(text) as unknown;
        const validation = validateImportedConfig(parsed);
        if (!validation.valid || !validation.config) {
          setImportError(validation.error ?? 'Invalid configuration structure.');
          onNotify('error', validation.error ?? 'Invalid configuration structure.');
          return;
        }
        setPendingImport(validation.config);
      } catch {
        const msg = 'Invalid JSON file. Please select a valid exported configuration.';
        setImportError(msg);
        onNotify('error', msg);
      }
    };
    reader.readAsText(file);
  };

  const handleConfirmImport = () => {
    if (!pendingImport) return;
    applyImportedConfig(pendingImport);
    setPendingImport(null);
    setImportError(null);
    onNotify('success', 'Imported configuration loaded into draft. Click Publish Changes to go live.');
  };

  const handleResetAll = () => {
    resetToDefaults();
    setConfirmReset(false);
    onNotify('success', 'Draft reset to original defaults. Click Publish Changes to apply live.');
  };

  return (
    <div className="space-y-6">
      {/* Live Publishing & Deployment Status */}
      <EditorCard
        title="Publish Live Website"
        description="Commit your configuration to GitHub and trigger an automatic Vercel production deployment for all visitors."
      >
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[#C6A36A]/40 bg-[#FCECEF]/45 p-4">
            <div>
              <p className="text-xs uppercase tracking-[0.16em] text-[#6D1025] font-medium">
                Published Revision #{publishedConfig.revision} · Gallery Requirement
              </p>
              <p className="text-sm font-medium text-[#310916] mt-0.5 tabular-nums">
                {validPhotoCount} / {MINIMUM_PUBLISH_PHOTOS} minimum photographs
              </p>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
                publishValidation.valid
                  ? 'bg-white text-[#6D1025] border border-[#C6A36A]/45'
                  : 'bg-[#6D1025] text-[#FFF8F2]'
              }`}
            >
              {publishValidation.valid ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Ready to Publish
                </>
              ) : (
                <>
                  <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                  Needs Attention
                </>
              )}
            </span>
          </div>

          {!publishValidation.valid && (
            <div className="rounded-[10px] border border-[#B52B45]/35 bg-[#FCECEF] p-4 space-y-1.5 text-xs text-[#6D1025]">
              <p className="font-semibold uppercase tracking-[0.12em]">
                Fix before publishing:
              </p>
              <ul className="list-disc pl-5 space-y-1">
                {publishValidation.errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Deployment Status Banner */}
          {publishPhase !== 'idle' && (
            <div
              className={`rounded-[10px] border p-4 space-y-2 text-xs ${
                publishPhase === 'failed'
                  ? 'border-[#B52B45] bg-[#FCECEF] text-[#6D1025]'
                  : publishPhase === 'ready'
                    ? 'border-[#C6A36A] bg-[#FFF8F2] text-[#310916]'
                    : 'border-[#C6A36A]/60 bg-[#FCECEF]/50 text-[#310916]'
              }`}
            >
              <div className="flex items-center gap-2 font-medium text-sm">
                {isPublishing ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#6D1025]" aria-hidden="true" />
                ) : publishPhase === 'failed' ? (
                  <AlertCircle className="w-4 h-4 text-[#B52B45]" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-[#6D1025]" aria-hidden="true" />
                )}
                <span>{PHASE_LABELS[publishPhase]}</span>
              </div>
              {publishError && <p className="text-[#B52B45]">{publishError}</p>}
              {commitInfo?.commitSha && (
                <p className="text-[11px] text-[#490D20]/75 tabular-nums">
                  GitHub Commit: <code>{commitInfo.commitSha.slice(0, 7)}</code> · Revision{' '}
                  {commitInfo.revision}
                  {commitInfo.branch ? ` (${commitInfo.branch})` : ''}
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={!publishValidation.valid || isPublishing}
              onClick={() => void handlePublishLive()}
              className={buttonPrimaryClass}
            >
              {isPublishing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Rocket className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {isPublishing ? 'Publishing...' : 'Publish Changes'}
            </button>

            <button type="button" onClick={handleSaveDraft} className={buttonSecondaryClass}>
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              Save Local Draft
            </button>

            {isDirty && (
              <button
                type="button"
                onClick={() => {
                  discardDraftChanges();
                  onNotify('success', 'Reverted to currently published configuration.');
                }}
                className={buttonSecondaryClass}
              >
                Discard Unsaved Draft
              </button>
            )}
          </div>

          {/* Safe Post-Publish Media Cleanup */}
          {unusedBlobUrls.length > 0 &&
            (publishPhase === 'ready' || publishPhase === 'unverified') && (
              <div className="rounded-[10px] border border-[#C6A36A] bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-[#310916]">
                  <p className="font-medium text-[#6D1025]">
                    {unusedBlobUrls.length} replaced/removed Blob asset(s) are no longer referenced
                  </p>
                  <p className="text-[#490D20]/75 mt-0.5">
                    Safe cleanup verifies the asset is not used in the published configuration before
                    deleting from Vercel Blob.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={cleaningUp}
                  onClick={() => void handleCleanupUnusedMedia()}
                  className={buttonSecondaryClass}
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  {cleaningUp ? 'Cleaning...' : 'Clean Up Unused Media'}
                </button>
              </div>
            )}

          <div className="rounded-[8px] border border-[#6D1025]/15 bg-white p-4 text-xs text-[#490D20]/85 space-y-1.5 leading-relaxed">
            <p className="font-medium text-[#6D1025] flex items-center gap-1.5">
              <Info className="w-4 h-4 shrink-0" aria-hidden="true" />
              Live Publishing Architecture
            </p>
            <p>
              Media uploads are stored permanently in <strong>Vercel Blob</strong>. Clicking{' '}
              <strong>Publish Changes</strong> commits <code>public/data/anniversary.json</code>{' '}
              to your GitHub repository and triggers an automatic Vercel production deployment.
            </p>
          </div>
        </div>
      </EditorCard>

      {/* Export / Import Backup */}
      <EditorCard
        title="Export & Import Backup (JSON)"
        description="Download a backup of your configuration or restore from a JSON file."
      >
        <div className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => {
                downloadJson('anniversary-config-backup.json');
                onNotify('success', 'Configuration exported as JSON.');
              }}
              className={buttonSecondaryClass}
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Export Settings (JSON)
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={buttonSecondaryClass}
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Import Settings (JSON)
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportFile}
              className="sr-only"
            />
          </div>

          {importError && (
            <div className="rounded-[8px] border border-[#B52B45]/40 bg-[#FCECEF] p-3 text-xs text-[#6D1025]">
              {importError}
            </div>
          )}

          {pendingImport && (
            <div className="rounded-[10px] border border-[#C6A36A] bg-white p-4 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#6D1025]">
                Preview Imported Configuration
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs text-[#310916]">
                <div>
                  <span className="block text-[#490D20]/60">Couple</span>
                  <strong>
                    {pendingImport.couple.groomName} &amp; {pendingImport.couple.brideName}
                  </strong>
                </div>
                <div>
                  <span className="block text-[#490D20]/60">Wedding Date</span>
                  <strong>{formatReadableDate(pendingImport.couple.weddingDate)}</strong>
                </div>
                <div>
                  <span className="block text-[#490D20]/60">Stories / Photos</span>
                  <strong>
                    {pendingImport.stories.length} stories · {pendingImport.photos.length} photos
                  </strong>
                </div>
                <div>
                  <span className="block text-[#490D20]/60">Videos</span>
                  <strong>{pendingImport.videos.length} videos</strong>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleConfirmImport}
                  className={buttonPrimaryClass}
                >
                  Confirm &amp; Load into Draft
                </button>
                <button
                  type="button"
                  onClick={() => setPendingImport(null)}
                  className={buttonSecondaryClass}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </EditorCard>

      {/* Reset to Defaults */}
      <EditorCard
        title="Reset Draft to Defaults"
        description="Restore the original Arshad & Saniya configuration into your draft."
      >
        {!confirmReset ? (
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className={buttonSecondaryClass}
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Reset to Defaults
          </button>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs text-[#6D1025] font-medium">
              Are you sure? This will replace your current draft.
            </span>
            <button type="button" onClick={handleResetAll} className={buttonPrimaryClass}>
              Yes, Reset Draft
            </button>
            <button
              type="button"
              onClick={() => setConfirmReset(false)}
              className={buttonSecondaryClass}
            >
              Cancel
            </button>
          </div>
        )}
      </EditorCard>
    </div>
  );
}
