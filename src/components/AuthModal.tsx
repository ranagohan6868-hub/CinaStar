import React, { useState } from 'react';
import { api, setMemoryAuthToken } from '../api/client';
import { AuthUser } from '../types/platform';
import { trackCinaStarEvent } from '../utils/analytics';
import { PasswordInput } from './PasswordInput';

export type AuthModalMode = 'login' | 'register' | 'forgot' | 'reset' | 'admin-claim' | 'force-password';

interface AuthModalProps {
  open: boolean;
  initialMode?: AuthModalMode;
  needsAdminSetup: boolean;
  ownerEmail: string;
  currentUser?: AuthUser | null;
  onClose: () => void;
  onAuthenticated: (user: AuthUser) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  initialMode = 'login',
  needsAdminSetup,
  ownerEmail,
  currentUser,
  onClose,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<AuthModalMode>(
    currentUser?.mustChangePassword ? 'force-password' : needsAdminSetup && initialMode === 'admin-claim' ? 'admin-claim' : initialMode,
  );
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState(initialMode === 'admin-claim' ? ownerEmail : '');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [sharedDevice, setSharedDevice] = useState(false);
  const [mfaChallenge, setMfaChallenge] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  if (!open) return null;

  const resetMessages = () => {
    setError(null);
    setInfoMessage(null);
  };

  const switchMode = (nextMode: AuthModalMode) => {
    resetMessages();
    setMfaChallenge(false);
    setTotpCode('');
    setMode(nextMode);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setBusy(true);
    try {
      if (mode === 'login') {
        const res = await api.login({
          email: email.trim(),
          password,
          rememberMe: !sharedDevice && rememberMe,
          sharedDevice,
          totpCode: mfaChallenge ? totpCode.trim() : undefined,
        });
        if (res.mfaRequired) {
          setMfaChallenge(true);
          setInfoMessage(res.message || 'Enter your 6-digit authenticator code or backup recovery code.');
          return;
        }
        if (res.token) setMemoryAuthToken(res.token);
        if (res.user) {
          trackCinaStarEvent('login', { method: 'password' });
          onAuthenticated(res.user);
        }
      } else if (mode === 'register') {
        const res = await api.register({ fullName: fullName.trim(), email: email.trim(), password });
        if (res.token) setMemoryAuthToken(res.token);
        trackCinaStarEvent('register', { method: 'email' });
        onAuthenticated(res.user);
      } else if (mode === 'admin-claim') {
        const res = await api.claimInitialAdmin({
          email: email.trim() || ownerEmail,
          fullName: fullName.trim() || 'Rana Gohan (Owner)',
          password,
        });
        if (res.token) setMemoryAuthToken(res.token);
        onAuthenticated(res.user);
      } else if (mode === 'forgot') {
        const res = await api.forgotPassword(email.trim());
        setInfoMessage(res.message);
      } else if (mode === 'reset') {
        const res = await api.resetPassword({ token: resetCode.trim(), newPassword });
        setInfoMessage(res.message);
        setResetCode('');
        setNewPassword('');
        setMode('login');
      } else if (mode === 'force-password') {
        const res = await api.changePassword({ currentPassword, newPassword });
        onAuthenticated(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication request failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Account authentication"
      onClick={(e) => {
        if (e.target === e.currentTarget && mode !== 'force-password') onClose();
      }}
      className="fixed inset-0 z-50 bg-dark-surface-container-lowest/90 backdrop-blur-sm flex items-center justify-center p-gutter-md"
    >
      <div className="max-w-md w-full bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-lg flex flex-col gap-gutter-md">
        <div className="flex items-start justify-between gap-gutter-sm">
          <div className="flex flex-col gap-0.5">
            <span className="font-label text-label-sm text-dark-primary">
              {mode === 'admin-claim'
                ? 'First-Run Owner Setup'
                : mode === 'force-password'
                  ? 'Security Action Required'
                  : mfaChallenge
                    ? 'Two-Factor Verification'
                    : 'CinaStar Account Access'}
            </span>
            <h2 className="font-headline text-headline-md text-dark-on-surface">
              {mode === 'login' && (mfaChallenge ? 'Verify Authenticator Code' : 'Sign In')}
              {mode === 'register' && 'Create Member Account'}
              {mode === 'forgot' && 'Forgot Password'}
              {mode === 'reset' && 'Reset Password'}
              {mode === 'admin-claim' && 'Initialize Owner Admin'}
              {mode === 'force-password' && 'Update Temporary Password'}
            </h2>
          </div>
          {mode !== 'force-password' && (
            <button
              type="button"
              aria-label="Close modal"
              onClick={onClose}
              className="w-8 h-8 rounded bg-dark-surface-container-high border border-dark-outline-variant text-dark-on-surface hover:border-dark-primary flex items-center justify-center shrink-0"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                close
              </span>
            </button>
          )}
        </div>

        {needsAdminSetup && mode !== 'admin-claim' && mode !== 'force-password' && (
          <div className="rounded-md bg-dark-primary-container/20 border border-dark-primary/40 p-gutter-sm flex items-center justify-between gap-gutter-sm">
            <div className="flex flex-col">
              <span className="font-label text-label-md text-dark-primary">
                Owner Admin Setup Pending
              </span>
              <span className="font-body text-body-sm text-dark-on-surface-variant">
                Claim primary Super Admin for {ownerEmail}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setEmail(ownerEmail);
                switchMode('admin-claim');
              }}
              className="px-2.5 py-1.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-md whitespace-nowrap shrink-0"
            >
              Claim Owner
            </button>
          </div>
        )}

        {mode !== 'force-password' && mode !== 'admin-claim' && (
          <div className="flex items-center gap-1 bg-dark-surface-container-lowest p-1 rounded border border-dark-outline-variant">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`flex-1 py-1.5 rounded font-label text-label-md transition-colors ${
                mode === 'login'
                  ? 'bg-dark-primary text-dark-on-primary'
                  : 'text-dark-on-surface-variant hover:text-dark-on-surface'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`flex-1 py-1.5 rounded font-label text-label-md transition-colors ${
                mode === 'register'
                  ? 'bg-dark-primary text-dark-on-primary'
                  : 'text-dark-on-surface-variant hover:text-dark-on-surface'
              }`}
            >
              Create Account
            </button>
          </div>
        )}

        {error && (
          <div className="rounded bg-dark-error-container text-dark-on-error-container px-gutter-sm py-2 font-body text-body-sm">
            {error}
          </div>
        )}
        {infoMessage && (
          <div className="rounded bg-dark-primary-container/30 border border-dark-primary/40 text-dark-on-surface px-gutter-sm py-2 font-body text-body-sm">
            {infoMessage}
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-gutter-sm">
          {(mode === 'register' || mode === 'admin-claim') && (
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-dark-on-surface">Full Name</span>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder={mode === 'admin-claim' ? 'Rana Gohan' : 'Alex Rivera'}
                className="w-full rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-md text-dark-on-surface focus:border-dark-primary focus:outline-none"
              />
            </label>
          )}

          {mode !== 'force-password' && mode !== 'reset' && !mfaChallenge && (
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-dark-on-surface">Email Address</span>
              <input
                type="email"
                required
                readOnly={mode === 'admin-claim'}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-md text-dark-on-surface focus:border-dark-primary focus:outline-none read-only:opacity-80"
              />
            </label>
          )}

          {mode === 'reset' && (
            <>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-dark-on-surface">Reset Token</span>
                <input
                  type="text"
                  required
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value)}
                  placeholder="Paste password reset token"
                  className="w-full rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-md text-dark-on-surface font-mono focus:border-dark-primary focus:outline-none"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-dark-on-surface">New Password (min 8 chars)</span>
                <PasswordInput
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Enter new password"
                />
              </label>
            </>
          )}

          {(mode === 'login' || mode === 'register' || mode === 'admin-claim') && !mfaChallenge && (
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-dark-on-surface">
                {mode === 'admin-claim'
                  ? 'Set Owner Password (min 10 chars)'
                  : mode === 'register'
                    ? 'Password (min 8 chars)'
                    : 'Password'}
              </span>
              <PasswordInput
                required
                minLength={mode === 'admin-claim' ? 10 : mode === 'register' ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter secure password"
              />
            </label>
          )}

          {mode === 'login' && !mfaChallenge && (
            <div className="flex flex-col gap-1.5 pt-0.5">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={!sharedDevice && rememberMe}
                  disabled={sharedDevice}
                  onChange={(e) => setRememberMe(e.target.checked)}
                />
                <span className="font-body text-body-sm text-dark-on-surface">
                  Keep me signed in on this device (30 days)
                </span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sharedDevice}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setSharedDevice(checked);
                    if (checked) setRememberMe(false);
                  }}
                />
                <span className="font-body text-body-sm text-dark-on-surface-variant">
                  Shared or public computer (session ends when browser closes)
                </span>
              </label>
            </div>
          )}

          {mode === 'login' && mfaChallenge && (
            <div className="flex flex-col gap-2">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-dark-on-surface">
                  Authenticator Code (6 digits) or Backup Code
                </span>
                <input
                  type="text"
                  required
                  autoFocus
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="123456"
                  className="w-full rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-md text-dark-on-surface font-mono tracking-widest focus:border-dark-primary focus:outline-none"
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  setMfaChallenge(false);
                  setTotpCode('');
                  resetMessages();
                }}
                className="self-start font-label text-label-sm text-dark-on-surface-variant hover:text-dark-primary"
              >
                Use a different account
              </button>
            </div>
          )}

          {mode === 'force-password' && (
            <>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-dark-on-surface">Current Password</span>
                <PasswordInput
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md text-dark-on-surface">New Password (min 8 chars)</span>
                <PasswordInput
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </label>
            </>
          )}

          <button
            type="submit"
            disabled={busy}
            className="mt-1 min-h-[44px] w-full rounded bg-dark-primary text-dark-on-primary hover:bg-dark-primary-container hover:text-dark-on-primary-container font-label text-label-lg transition-colors disabled:opacity-60"
          >
            {busy
              ? 'Verifying...'
              : mode === 'login'
                ? mfaChallenge
                  ? 'Verify & Sign In'
                  : 'Sign In'
                : mode === 'register'
                  ? 'Create Account'
                  : mode === 'admin-claim'
                    ? 'Initialize SUPER ADMIN'
                    : mode === 'forgot'
                      ? 'Request Password Reset'
                      : 'Save New Password'}
          </button>
        </form>

        <div className="flex items-center justify-between text-body-sm text-dark-on-surface-variant pt-1">
          {mode === 'login' ? (
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  resetMessages();
                  setMode('forgot');
                }}
                className="hover:text-dark-primary font-label text-label-md"
              >
                Forgot password?
              </button>
              <button
                type="button"
                onClick={() => {
                  resetMessages();
                  setMode('reset');
                }}
                className="hover:text-dark-primary font-label text-label-md"
              >
                Have reset token?
              </button>
            </div>
          ) : mode === 'forgot' || mode === 'reset' || mode === 'admin-claim' ? (
            <button
              type="button"
              onClick={() => {
                resetMessages();
                setMode('login');
              }}
              className="hover:text-dark-primary font-label text-label-md"
            >
              Back to Sign In
            </button>
          ) : (
            <span className="font-body text-body-sm">Standard Member account access</span>
          )}
        </div>
      </div>
    </div>
  );
};
