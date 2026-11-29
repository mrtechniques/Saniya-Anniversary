import { useState, type FormEvent } from 'react';
import { ArrowLeft, Heart, Lock } from 'lucide-react';

interface OwnerLoginProps {
  onLoginSuccess: () => void;
  onNavigatePublic: () => void;
}

export function OwnerLogin({ onLoginSuccess, onNavigatePublic }: OwnerLoginProps) {
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password.trim()) {
      setError('Please enter your owner password.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        const fallback =
          res.status >= 500
            ? 'Server error during sign in. Please check Vercel Function logs and environment variables.'
            : 'Authentication failed. Please check your password.';
        setError(data.error ?? fallback);
        return;
      }
      setPassword('');
      onLoginSuccess();
    } catch {
      setError('Could not reach authentication endpoint (/api/admin/login).');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen surface-burgundy-linen flex items-center justify-center p-5">
      <div className="w-full max-w-md rounded-[14px] bg-[#FFF8F2] border border-[#C6A36A]/45 p-6 sm:p-8 shadow-2xl text-[#310916]">
        <div className="flex items-center gap-3 mb-6">
          <div className="h-11 w-11 rounded-full bg-[#6D1025]/10 text-[#6D1025] flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <p className="text-[10px] tracking-[0.24em] uppercase text-[#6D1025]/75">
              Private Studio
            </p>
            <h1 className="font-[family-name:var(--font-display)] text-2xl text-[#310916]">
              Owner Sign In
            </h1>
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <label
              htmlFor="owner-password"
              className="block text-xs font-medium tracking-[0.12em] uppercase text-[#6D1025] mb-1.5"
            >
              Owner Password
            </label>
            <input
              id="owner-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter administrator password"
              autoFocus
              className="w-full rounded-[8px] border border-[#6D1025]/25 bg-white px-3.5 py-2.5 text-sm text-[#310916] focus:border-[#6D1025] focus:outline-none focus:ring-2 focus:ring-[#6D1025]/15"
            />
          </div>

          {error && (
            <div className="rounded-[8px] border border-[#B52B45]/40 bg-[#FCECEF] px-3.5 py-2.5 text-xs text-[#6D1025]">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 rounded-[8px] bg-[#6D1025] px-5 py-2.5 text-xs font-medium uppercase tracking-[0.14em] text-[#FFF8F2] hover:bg-[#490D20] disabled:opacity-50 transition-colors cursor-pointer min-h-[42px]"
          >
            <Heart className="w-3.5 h-3.5" aria-hidden="true" />
            {submitting ? 'Signing In...' : 'Sign In to Editor'}
          </button>
        </form>

        <div className="mt-6 pt-4 border-t border-[#6D1025]/10 flex items-center justify-between text-xs">
          <button
            type="button"
            onClick={onNavigatePublic}
            className="inline-flex items-center gap-1.5 text-[#6D1025] hover:underline cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            Back to Anniversary Website
          </button>
          <span className="text-[#490D20]/60">Protected Session</span>
        </div>
      </div>
    </div>
  );
}
