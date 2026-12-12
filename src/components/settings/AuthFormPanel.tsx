import type React from 'react';
import { useState } from 'react';
import { AlertCircle, ArrowRight, Eye, EyeOff, Loader2, Lock, Mail } from 'lucide-react';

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
      <div className="auth-hero">
        <h2 className="auth-hero-title">
          {isRegister ? 'Create an account' : 'Sign in to Focused'}
        </h2>
        <p className="auth-hero-sub">Sync tasks, sessions and Guard rules across devices.</p>
      </div>

      <form onSubmit={handleAuthSubmit} className="auth-form">
        <label htmlFor="auth-email">Email</label>
        <div className="auth-field">
          <span className="auth-field-icon">
            <Mail size={13} />
          </span>
          <input
            className="auth-input"
            id="auth-email"
            type="email"
            aria-label="Email address"
            autoComplete="email"
            placeholder="you@domain.com"
            value={email}
            onChange={e => setEmail(e.target.value)}
            required
          />
        </div>

        <label htmlFor="auth-password">
          Password {isRegister && <span className="muted">(at least 12 characters)</span>}
        </label>
        <div className="auth-field">
          <span className="auth-field-icon">
            <Lock size={13} />
          </span>
          <input
            className="auth-input"
            type={showPassword ? 'text' : 'password'}
            aria-label="Password"
            autoComplete={isRegister ? 'new-password' : 'current-password'}
            id="auth-password"
            minLength={isRegister ? 12 : undefined}
            placeholder="Password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            required
          />
          <button
            type="button"
            className="auth-eye-btn"
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            onClick={() => setShowPassword(v => !v)}
            title={showPassword ? 'Hide password' : 'Show password'}
          >
            {showPassword ? <EyeOff size={13} /> : <Eye size={13} />}
          </button>
        </div>

        {displayError && (
          <div role="alert" className="auth-error-banner">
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
      <div className="auth-alternate">
        {isRegister ? 'Already have an account?' : 'New to Focused?'}{' '}
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setAuthMode(isRegister ? 'login' : 'register');
            setShowPassword(false);
            setFormError(null);
          }}
        >
          {isRegister ? 'Sign in' : 'Create account'}
        </button>
      </div>
    </div>
  );
}
