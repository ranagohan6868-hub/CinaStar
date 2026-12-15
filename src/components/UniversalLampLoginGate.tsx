import React, { useEffect, useState } from 'react';
import { api, setMemoryAuthToken } from '../api/client';
import { AuthUser } from '../types/platform';
import { CinaStarEmblem } from './CinaStarLogo';
import { CinaStarMascotSvg } from './CinaStarMascotSvg';
import { CinematicLampIntro } from './CinematicLampIntro';
import { PasswordInput } from './PasswordInput';

interface UniversalLampLoginGateProps {
  currentUser: AuthUser | null;
  needsAdminSetup: boolean;
  ownerEmail?: string;
  requireStaff?: boolean;
  logoutNotice?: string | null;
  resetToken?: number;
  initialMode?: GateMode;
  onAuthenticated: (user: AuthUser) => Promise<void> | void;
  onOpenUserPanel: () => void;
  onOpenAdminPanel?: () => void;
  onSwitchAccount?: () => Promise<void> | void;
  onBackToStorefront: () => void;
}

export type GateMode = 'login' | 'register' | 'forgot' | 'reset' | 'admin-claim';

export const UniversalLampLoginGate: React.FC<UniversalLampLoginGateProps> = ({
  currentUser,
  needsAdminSetup,
  ownerEmail = 'ranagohan0@gmail.com',
  requireStaff = false,
  logoutNotice = null,
  resetToken = 0,
  initialMode,
  onAuthenticated,
  onOpenUserPanel,
  onOpenAdminPanel,
  onSwitchAccount,
  onBackToStorefront,
}) => {
  const [mode, setMode] = useState<GateMode>(
    initialMode || (requireStaff && needsAdminSetup ? 'admin-claim' : 'login'),
  );
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState(
    (initialMode === 'admin-claim' || (requireStaff && needsAdminSetup)) ? ownerEmail : '',
  );
  const [password, setPassword] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [sharedDevice, setSharedDevice] = useState(false);
  const [mfaChallenge, setMfaChallenge] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  useEffect(() => {
    if (initialMode) {
      setMode(initialMode);
      if (initialMode === 'admin-claim') setEmail(ownerEmail);
    }
  }, [initialMode, ownerEmail]);

  const isStaff = Boolean(
    currentUser && ['super_admin', 'admin', 'moderator', 'support_agent'].includes(currentUser.role),
  );

  const switchMode = (next: GateMode) => {
    setError(null);
    setInfoMessage(null);
    setMfaChallenge(false);
    setTotpCode('');
    setMode(next);
    if (next === 'admin-claim') {
      setEmail(ownerEmail);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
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
          await onAuthenticated(res.user);
        }
      } else if (mode === 'register') {
        const res = await api.register({
          fullName: fullName.trim(),
          email: email.trim(),
          password,
        });
        if (res.token) setMemoryAuthToken(res.token);
        await onAuthenticated(res.user);
      } else if (mode === 'admin-claim') {
        const res = await api.claimInitialAdmin({
          email: email.trim() || ownerEmail,
          fullName: fullName.trim() || 'Rana Gohan (Owner)',
          password,
        });
        if (res.token) setMemoryAuthToken(res.token);
        await onAuthenticated(res.user);
      } else if (mode === 'forgot') {
        const res = await api.forgotPassword(email.trim());
        setInfoMessage(res.message);
      } else if (mode === 'reset') {
        const res = await api.resetPassword({ token: resetCode.trim(), newPassword: password });
        setInfoMessage(res.message);
        setPassword('');
        setResetCode('');
        setMode('login');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to authenticate with CinaStar.');
    } finally {
      setBusy(false);
    }
  };

  const titleLabel = requireStaff ? 'CinaStar Studio · Admin Console' : 'CinaStar Studio · Account Access';

  return (
    <CinematicLampIntro
      onBackToStorefront={onBackToStorefront}
      titleLabel={titleLabel}
      logoutNotice={logoutNotice}
      resetToken={resetToken}
    >
      <div className="w-full bg-[#111114]/95 backdrop-blur-md rounded-xl border border-[#F5C518]/25 shadow-2xl p-6 sm:p-8 flex flex-col gap-5">
        <div className="flex items-center justify-between gap-3 border-b border-dark-outline-variant/70 pb-4">
          <div className="flex items-center gap-3">
            <CinaStarEmblem size={40} />
            <div className="flex flex-col">
              <span className="font-label text-label-sm uppercase tracking-wider text-[#F5C518]">
                {currentUser
                  ? requireStaff && !isStaff
                    ? 'Access Restricted · Server RBAC'
                    : 'Active Session Detected'
                  : requireStaff
                    ? 'CinaStar Studio · Staff Portal'
                    : 'CinaStar Unified Account Gate'}
              </span>
              <h1 className="font-display text-headline-md text-dark-on-surface">
                {currentUser
                  ? requireStaff && !isStaff
                    ? 'Administrator Clearance Required'
                    : `Welcome, ${currentUser.fullName.split(' ')[0]}`
                  : mode === 'admin-claim'
                    ? 'Claim Primary Super Admin'
                    : mode === 'register'
                      ? 'Create CinaStar Account'
                      : mode === 'forgot'
                        ? 'Forgot Password'
                        : mode === 'reset'
                          ? 'Reset Password'
                          : mfaChallenge
                            ? 'Two-Factor Verification'
                            : requireStaff
                              ? 'Admin Login Dashboard'
                              : 'Sign In to CinaStar'}
              </h1>
            </div>
          </div>
          <CinaStarMascotSvg size={38} className="hidden sm:block opacity-90" />
        </div>

        {currentUser ? (
          <>
            {requireStaff && !isStaff ? (
              <p className="font-body text-body-md text-dark-on-surface-variant">
                Signed in as <span className="text-dark-on-surface font-medium">{currentUser.fullName}</span> (
                {currentUser.roleLabel}). Only Super Admin, Admin, Moderator, or Support Agent accounts authorized by the
                server can enter the CinaStar Admin Console.
              </p>
            ) : (
              <p className="font-body text-body-md text-dark-on-surface-variant">
                You are signed in as <span className="text-dark-on-surface font-medium">{currentUser.fullName}</span> (
                {currentUser.roleLabel}). Continue directly to your dashboard or sign out to switch accounts.
              </p>
            )}

            <div className="flex flex-col sm:flex-row gap-3 pt-1">
              {isStaff && onOpenAdminPanel ? (
                <button
                  type="button"
                  onClick={onOpenAdminPanel}
                  className="min-h-[44px] flex-1 px-4 py-2.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-md"
                >
                  Open Admin Console
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenUserPanel}
                  className="min-h-[44px] flex-1 px-4 py-2.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-md"
                >
                  Open Member Dashboard
                </button>
              )}

              {onSwitchAccount && (
                <button
                  type="button"
                  onClick={() => void onSwitchAccount()}
                  className="min-h-[44px] flex-1 px-4 py-2.5 rounded bg-dark-surface-container-high text-dark-on-surface border border-dark-outline-variant hover:border-dark-primary font-label text-label-md"
                >
                  Sign Out &amp; Switch Account
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            {!requireStaff && mode !== 'admin-claim' && mode !== 'forgot' && mode !== 'reset' && (
              <div className="flex items-center gap-1 bg-dark-surface-container-lowest p-1 rounded border border-dark-outline-variant">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className={`flex-1 py-2 rounded font-label text-label-md transition-colors ${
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
                  className={`flex-1 py-2 rounded font-label text-label-md transition-colors ${
                    mode === 'register'
                      ? 'bg-dark-primary text-dark-on-primary'
                      : 'text-dark-on-surface-variant hover:text-dark-on-surface'
                  }`}
                >
                  Create Account
                </button>
              </div>
            )}

            {needsAdminSetup && mode !== 'admin-claim' && (
              <div className="rounded-md bg-[#F5C518]/10 border border-[#F5C518]/30 px-3 py-2 flex items-center justify-between gap-2 text-body-sm">
                <span className="text-zinc-200">First-run Owner setup available ({ownerEmail})</span>
                <button
                  type="button"
                  onClick={() => switchMode('admin-claim')}
                  className="px-2.5 py-1 rounded bg-[#F5C518] text-black font-label text-label-sm whitespace-nowrap shrink-0"
                >
                  Claim Owner
                </button>
              </div>
            )}

            <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
              {(mode === 'register' || mode === 'admin-claim') && (
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-dark-on-surface-variant">
                    {mode === 'admin-claim' ? 'Administrator Name' : 'Full Name'}
                  </span>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder={mode === 'admin-claim' ? 'Rana Gohan' : 'Alex Rivera'}
                    className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2.5 text-body-sm focus:border-dark-primary focus:outline-none"
                  />
                </label>
              )}

              {!mfaChallenge && mode !== 'reset' && (
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-dark-on-surface-variant">Email Address</span>
                  <input
                    type="email"
                    required
                    readOnly={mode === 'admin-claim'}
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={requireStaff ? 'admin@cinastar.studio' : 'name@example.com'}
                    className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2.5 text-body-sm focus:border-dark-primary focus:outline-none read-only:opacity-80"
                  />
                </label>
              )}

              {mode === 'reset' && (
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-dark-on-surface-variant">Reset Token</span>
                  <input
                    type="text"
                    required
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value)}
                    placeholder="Paste password reset token"
                    className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2.5 text-body-sm font-mono focus:border-dark-primary focus:outline-none"
                  />
                </label>
              )}

              {mode !== 'forgot' && !mfaChallenge && (
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-dark-on-surface-variant">
                    {mode === 'admin-claim'
                      ? 'Set Owner Password (min 10 chars)'
                      : mode === 'register' || mode === 'reset'
                        ? 'Password (min 8 chars)'
                        : 'Password'}
                  </span>
                  <PasswordInput
                    required
                    minLength={mode === 'admin-claim' ? 10 : mode === 'register' || mode === 'reset' ? 8 : 1}
                    autoComplete={mode === 'register' || mode === 'reset' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    inputClassName="w-full rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2.5 text-body-sm text-dark-on-surface focus:border-dark-primary focus:outline-none"
                  />
                </label>
              )}

              {mfaChallenge && mode === 'login' && (
                <div className="flex flex-col gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-sm text-[#F5C518]">Authenticator / Backup Code</span>
                    <input
                      type="text"
                      required
                      autoFocus
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value)}
                      placeholder="123456 or backup code"
                      className="rounded bg-dark-surface-container-lowest border border-[#F5C518]/50 px-3 py-2.5 font-mono text-body-sm tracking-widest focus:border-dark-primary focus:outline-none"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setMfaChallenge(false);
                      setTotpCode('');
                      setError(null);
                      setInfoMessage(null);
                    }}
                    className="self-start font-label text-label-sm text-dark-on-surface-variant hover:text-dark-primary"
                  >
                    Use a different account
                  </button>
                </div>
              )}

              {mode === 'login' && !mfaChallenge && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-body-sm text-dark-on-surface-variant">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={!sharedDevice && rememberMe}
                      disabled={sharedDevice}
                      onChange={(e) => setRememberMe(e.target.checked)}
                    />
                    <span>Keep me signed in (30d)</span>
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
                    <span>Shared device</span>
                  </label>
                </div>
              )}

              {error && (
                <div className="rounded bg-dark-error-container text-dark-on-error-container px-3 py-2 text-body-sm">
                  {error}
                </div>
              )}

              {infoMessage && (
                <div className="rounded bg-[#F5C518]/12 border border-[#F5C518]/35 text-zinc-100 px-3 py-2 text-body-sm">
                  {infoMessage}
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="min-h-[46px] mt-1 w-full rounded bg-dark-primary text-dark-on-primary font-label text-label-md hover:brightness-105 disabled:opacity-60 transition-all"
              >
                {busy
                  ? 'Verifying Credentials...'
                  : mode === 'admin-claim'
                    ? 'Claim Primary SUPER ADMIN'
                    : mode === 'register'
                      ? 'Create Account & Enter'
                      : mode === 'forgot'
                        ? 'Send Reset Instructions'
                        : mode === 'reset'
                          ? 'Save New Password'
                          : mfaChallenge
                            ? 'Verify Code & Enter'
                            : 'Sign In'}
              </button>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-dark-outline-variant/60 text-label-sm font-label">
                {mode === 'login' ? (
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => switchMode('forgot')}
                      className="text-dark-on-surface-variant hover:text-dark-primary"
                    >
                      Forgot password?
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode('reset')}
                      className="text-dark-on-surface-variant hover:text-dark-primary"
                    >
                      Have reset token?
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="text-dark-on-surface-variant hover:text-dark-primary"
                  >
                    ← Back to Sign In
                  </button>
                )}

                <span className="text-zinc-500">
                  Role-aware portal · Staff → Admin · Members → Wallet
                </span>
              </div>
            </form>
          </>
        )}
      </div>
    </CinematicLampIntro>
  );
};
