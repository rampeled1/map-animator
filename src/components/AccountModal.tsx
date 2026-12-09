import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  registerWithAppCore,
  signInToAppCore,
  signOutOfAppCore,
  useAppCoreState,
} from '../services/appCoreSession';
import { notify } from '../utils/notificationStore';

interface AccountModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AccountModal: React.FC<AccountModalProps> = ({ isOpen, onClose }) => {
  const appCore = useAppCoreState();
  const [mode, setMode] = useState<'signin' | 'register'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setErrorMsg(null);
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, submitting, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMsg('Please enter both email and password.');
      return;
    }
    if (mode === 'register') {
      if (password.length < 8) {
        setErrorMsg('Password must be at least 8 characters.');
        return;
      }
      if (!acceptedTerms) {
        setErrorMsg('Please accept the Terms of Service and Privacy Policy.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === 'signin') {
        await signInToAppCore(trimmedEmail, password);
        notify.success('Signed in to Map Animator.');
      } else {
        await registerWithAppCore({ email: trimmedEmail, password });
        notify.success('Account created and signed in.');
      }
      setPassword('');
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      setErrorMsg(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await signOutOfAppCore();
      notify.info('Signed out.');
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to sign out.');
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="scrim"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div
        className="dialog p-6 space-y-4 max-w-sm w-full"
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-modal-title"
        data-testid="account-modal"
      >
        <div className="flex items-center justify-between">
          <h3 id="account-modal-title" className="text-base font-bold text-[var(--text)]">
            {appCore.customer
              ? 'Account'
              : mode === 'signin'
                ? 'Sign In'
                : 'Create Account'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="text-xs text-[var(--muted)] hover:text-[var(--text)] px-1.5 py-0.5 rounded"
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        {!appCore.configured ? (
          <div className="space-y-3">
            <p className="text-xs text-[var(--muted)] leading-relaxed">
              Account services are not configured in this environment. Map Animator is running in local mode.
            </p>
            {appCore.error && (
              <p className="text-xs text-amber-400 leading-relaxed">{appCore.error}</p>
            )}
            <div className="flex justify-end">
              <button type="button" className="btn text-xs" onClick={onClose}>
                Close
              </button>
            </div>
          </div>
        ) : appCore.customer ? (
          <div className="space-y-4">
            {appCore.offline && (
              <div className="text-xs text-amber-300 bg-amber-950/40 border border-amber-700/40 rounded px-3 py-2">
                Offline mode: showing cached account state.
              </div>
            )}
            <div className="space-y-2 text-xs bg-[var(--panel-2)] border border-[var(--border)] rounded-lg p-3">
              <div className="flex justify-between gap-2">
                <span className="text-[var(--muted)]">Email</span>
                <span className="text-[var(--text)] font-medium truncate">
                  {appCore.customer.email ?? '—'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--muted)]">Verified</span>
                <span className="text-[var(--text)]">
                  {appCore.customer.email_verified ? 'Yes' : 'Pending'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--muted)]">Status</span>
                <span className="text-[var(--text)] capitalize">{appCore.customer.status}</span>
              </div>
              {appCore.entitlement && (
                <>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--muted)]">Plan</span>
                    <span className="text-[var(--text)] font-mono">{appCore.entitlement.plan_id}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--muted)]">Token Valid Until</span>
                    <span className="text-[var(--text)]">
                      {new Date(appCore.entitlement.exp * 1000).toLocaleDateString()}
                    </span>
                  </div>
                </>
              )}
              {appCore.usageStatus && (
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--muted)]">Monthly Video Exports</span>
                  <span className="text-[var(--text)] font-medium" data-testid="account-usage-summary">
                    {appCore.usageStatus.unlimited
                      ? 'Unlimited'
                      : `${appCore.usageStatus.used} / ${appCore.usageStatus.limit ?? 0}`}
                  </span>
                </div>
              )}
            </div>

            {appCore.usageConflictWarning && (
              <div className="text-xs text-amber-300 bg-amber-950/40 border border-amber-700/40 rounded px-3 py-2">
                Usage sync notice: {appCore.usageConflictWarning}
              </div>
            )}

            {errorMsg && (
              <p className="text-xs text-red-400 leading-relaxed" role="alert">
                {errorMsg}
              </p>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                className="btn text-xs"
                onClick={onClose}
                disabled={submitting}
              >
                Close
              </button>
              <button
                type="button"
                className="btn btn-primary text-xs"
                onClick={handleSignOut}
                disabled={submitting}
                data-testid="account-signout-btn"
              >
                {submitting ? 'Signing out...' : 'Sign Out'}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            {appCore.offline && (
              <div className="text-xs text-amber-300 bg-amber-950/40 border border-amber-700/40 rounded px-3 py-2">
                AppCore is currently unreachable. Local editing continues normally.
              </div>
            )}

            <div className="flex gap-1 bg-[var(--panel-2)] p-1 rounded-lg border border-[var(--border)]">
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setErrorMsg(null);
                }}
                disabled={submitting}
                className={`flex-1 text-xs py-1.5 rounded-md font-medium transition-colors ${
                  mode === 'signin'
                    ? 'bg-[var(--accent)] text-white'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setErrorMsg(null);
                }}
                disabled={submitting}
                className={`flex-1 text-xs py-1.5 rounded-md font-medium transition-colors ${
                  mode === 'register'
                    ? 'bg-[var(--accent)] text-white'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                Create Account
              </button>
            </div>

            <div className="space-y-1">
              <label className="block text-xs text-[var(--muted)]" htmlFor="account-email">
                Email
              </label>
              <input
                id="account-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={submitting}
                className="w-full px-3 py-1.5 text-xs rounded-md bg-[var(--panel-2)] border border-[var(--border)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                placeholder="you@example.com"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs text-[var(--muted)]" htmlFor="account-password">
                Password
              </label>
              <input
                id="account-password"
                type="password"
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                required
                minLength={mode === 'register' ? 8 : undefined}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={submitting}
                className="w-full px-3 py-1.5 text-xs rounded-md bg-[var(--panel-2)] border border-[var(--border)] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                placeholder={mode === 'register' ? 'At least 8 characters' : '••••••••'}
              />
            </div>

            {mode === 'register' && (
              <label className="flex items-start gap-2 text-xs text-[var(--muted)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={acceptedTerms}
                  onChange={(e) => setAcceptedTerms(e.target.checked)}
                  disabled={submitting}
                  className="mt-0.5"
                />
                <span>I accept the Terms of Service and Privacy Policy.</span>
              </label>
            )}

            {errorMsg && (
              <p className="text-xs text-red-400 leading-relaxed" role="alert">
                {errorMsg}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                className="btn text-xs"
                onClick={onClose}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary text-xs"
                disabled={submitting}
                data-testid="account-submit-btn"
              >
                {submitting
                  ? mode === 'signin'
                    ? 'Signing in...'
                    : 'Creating account...'
                  : mode === 'signin'
                    ? 'Sign In'
                    : 'Create Account'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body
  );
};
