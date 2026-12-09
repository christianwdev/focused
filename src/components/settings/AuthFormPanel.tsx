import type React from 'react';
import { useState } from 'react';
import { AlertCircle, ArrowRight, Cloud, Eye, EyeOff, Loader2, Lock, Mail } from 'lucide-react';

interface AuthModeHeaderProps {
  authMode: 'login' | 'register';
  onSelectMode: (mode: 'login' | 'register') => void;
}

function AuthModeHeader({ authMode, onSelectMode }: AuthModeHeaderProps) {
  return (
    <>
      <div className="auth-hero">
        <div className="auth-emblem">
          <Cloud size={17} strokeWidth={2.1} />
        </div>
        <div className="auth-hero-title">
          {authMode === 'login' ? 'Sign in to Focused' : 'Create your account'}
        </div>
        <div className="auth-hero-sub">
          Sync your tasks, focus sessions &amp; guards across devices
        </div>
      </div>

      <div className="segmented-pill">
        <button
          type="button"
          className={`seg-opt ${authMode === 'login' ? 'active' : ''}`}
          onClick={() => onSelectMode('login')}
        >
          Sign in
        </button>
        <button
          type="button"
          className={`seg-opt ${authMode === 'register' ? 'active' : ''}`}
          onClick={() => onSelectMode('register')}
        >
          Create account
        </button>
      </div>
    </>
  );
}

interface AuthFormPanelProps {
  initialEmail: string;
  serverUrl: string;
  syncError: string | null;
  onAuth: (
    mode: 'login' | 'register',
    serverUrl: string,
    email: string,
    password: string,
  ) => Promise<string | null>;
}

export function AuthFormPanel({ initialEmail, serverUrl, syncError, onAuth }: AuthFormPanelProps) {
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!email.trim() || !password) return;

    setBusy(true);
    setFormError(null);

    try {
      const err = await onAuth(authMode, serverUrl, email, password);

      if (err) {
        setFormError(err);
      } else {
        setPassword('');
      }
    } finally {
      setBusy(false);
    }
  };

  const displayError = formError ?? syncError;
  const isRegister = authMode === 'register';

  return (
    <div className="auth-panel">
      <AuthModeHeader
        authMode={authMode}
        onSelectMode={mode => {
          setAuthMode(mode);
          setFormError(null);
        }}
      />

      <form onSubmit={handleAuthSubmit} className="auth-form">
        <div className="auth-field">
          <span className="auth-field-icon">
            <Mail size={13} />
          </span>
          <input
            className="auth-input"
            type="email"
            aria-label="Email address"
            autoComplete="email"
            placeholder="you@domain.com"
            value={email}
            onChange={e => setEmail(e.target.value)}
            required
          />
        </div>

        <div className="auth-field">
          <span className="auth-field-icon">
            <Lock size={13} />
          </span>
          <input
            className="auth-input"
            type={showPassword ? 'text' : 'password'}
            aria-label="Password"
            autoComplete={isRegister ? 'new-password' : 'current-password'}
            placeholder={isRegister ? 'Password (min 12 characters)' : 'Password'}
            value={password}
            onChange={e => setPassword(e.target.value)}
            required
          />
          <button
            type="button"
            className="auth-eye-btn"
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            onClick={() => setShowPassword(v => !v)}
            tabIndex={-1}
            title={showPassword ? 'Hide password' : 'Show password'}
          >
            {showPassword ? <EyeOff size={13} /> : <Eye size={13} />}
          </button>
        </div>

        {displayError && (
          <div className="auth-error-banner">
            <AlertCircle size={13} />
            <span>{displayError}</span>
          </div>
        )}

        <button
          type="submit"
          className="btn btn-primary auth-submit-btn"
          disabled={busy || !email.trim() || !password}
        >
          {busy ? (
            <>
              <Loader2 size={13} className="spin" />
              Connecting...
            </>
          ) : (
            <>
              <span>{isRegister ? 'Create account' : 'Sign in'}</span>
              <ArrowRight size={13} />
            </>
          )}
        </button>
      </form>
    </div>
  );
}
