import { useState } from 'react';
import { CheckCircle2, Lock, Mail, UserPlus, X } from 'lucide-react';
import {
  formatAuthError,
  resetPassword,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
} from '../services/authService';

interface AuthModalProps {
  onClose: () => void;
  title?: string;
  subtitle?: string;
}

export function AuthModal({
  onClose,
  title = 'Creator Account',
  subtitle = 'Sign in with Google or Email to create, save, and share custom Jeopardy boards. Guests can play all public boards without signing in.',
}: AuthModalProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const handleGoogle = async () => {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await signInWithGoogle();
      onClose();
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!email.trim() || !password) {
      setError('Please enter both your email and password.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'signup') {
        await signUpWithEmail(email, password, displayName);
      } else {
        await signInWithEmail(email, password);
      }
      onClose();
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleForgotPassword = async () => {
    setError('');
    setNotice('');
    if (!email.trim()) {
      setError('Enter your email address above first, then click Forgot Password.');
      return;
    }
    setBusy(true);
    try {
      await resetPassword(email);
      setNotice('Password reset email sent! Check your inbox.');
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>{title}</h2>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <p style={{ margin: '0 0 1.1rem', fontSize: '0.88rem', lineHeight: 1.55, color: 'var(--text-secondary)' }}>
          {subtitle}
        </p>

        {/* Google Sign-In */}
        <button
          type="button"
          id="auth-google-btn"
          className="btn btn-gold btn-lg"
          style={{ width: '100%' }}
          disabled={busy}
          onClick={handleGoogle}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="currentColor"
              d="M21.35 11.1h-9.18v2.92h5.27c-.23 1.24-.93 2.29-1.98 3v2.49h3.2c1.88-1.73 2.96-4.28 2.96-7.28 0-.69-.06-1.36-.27-1.13z"
            />
            <path
              fill="currentColor"
              d="M12.17 22c2.68 0 4.93-.89 6.57-2.41l-3.2-2.49c-.89.6-2.02.95-3.37.95-2.6 0-4.8-1.75-5.59-4.11H3.27v2.57C4.9 19.76 8.27 22 12.17 22z"
            />
            <path
              fill="currentColor"
              d="M6.58 13.94a5.88 5.88 0 0 1 0-3.88V7.49H3.27a9.98 9.98 0 0 0 0 9.02l3.31-2.57z"
            />
            <path
              fill="currentColor"
              d="M12.17 5.95c1.46 0 2.77.5 3.8 1.49l2.85-2.85C17.1 2.98 14.85 2 12.17 2 8.27 2 4.9 4.24 3.27 7.49l3.31 2.57c.79-2.36 2.99-4.11 5.59-4.11z"
            />
          </svg>
          Continue with Google
        </button>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.75rem',
            margin: '1.1rem 0',
            color: 'var(--text-muted)',
            fontSize: '0.76rem',
            textTransform: 'uppercase',
            letterSpacing: '0.08em',
          }}
        >
          <span style={{ flex: 1, height: 1, background: 'var(--border-subtle)' }} />
          <span>or with email</span>
          <span style={{ flex: 1, height: 1, background: 'var(--border-subtle)' }} />
        </div>

        {/* Sign In / Create Account Tabs */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '0.45rem',
            marginBottom: '1rem',
            padding: '0.25rem',
            borderRadius: 'var(--radius-sm)',
            background: 'hsl(224, 54%, 9%)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          <button
            type="button"
            className={`btn btn-sm ${mode === 'signin' ? '' : 'btn-ghost'}`}
            style={{ border: 'none' }}
            onClick={() => {
              setMode('signin');
              setError('');
              setNotice('');
            }}
          >
            Sign In
          </button>
          <button
            type="button"
            className={`btn btn-sm ${mode === 'signup' ? '' : 'btn-ghost'}`}
            style={{ border: 'none' }}
            onClick={() => {
              setMode('signup');
              setError('');
              setNotice('');
            }}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={handleEmailSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          {mode === 'signup' && (
            <div className="field">
              <label htmlFor="auth-name-input">Display Name</label>
              <input
                id="auth-name-input"
                type="text"
                className="input"
                placeholder="How your name shows on public boards"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={32}
              />
            </div>
          )}

          <div className="field">
            <label htmlFor="auth-email-input">Email</label>
            <input
              id="auth-email-input"
              type="email"
              className="input"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
            />
          </div>

          <div className="field">
            <label htmlFor="auth-password-input">Password</label>
            <input
              id="auth-password-input"
              type="password"
              className="input"
              placeholder={mode === 'signup' ? 'At least 6 characters' : 'Your password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            />
          </div>

          {error && (
            <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--crimson)', lineHeight: 1.45 }}>
              {error}
            </p>
          )}

          {notice && (
            <p
              style={{
                margin: 0,
                fontSize: '0.84rem',
                color: 'var(--emerald-bright)',
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
              }}
            >
              <CheckCircle2 size={15} /> {notice}
            </p>
          )}

          <button
            type="submit"
            id="auth-email-submit-btn"
            className="btn btn-lg"
            style={{ width: '100%', marginTop: '0.25rem' }}
            disabled={busy}
          >
            {mode === 'signup' ? (
              <>
                <UserPlus size={16} /> {busy ? 'Creating Account...' : 'Create Account'}
              </>
            ) : (
              <>
                <Mail size={16} /> {busy ? 'Signing In...' : 'Sign In with Email'}
              </>
            )}
          </button>

          {mode === 'signin' && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ alignSelf: 'center', border: 'none', color: 'var(--text-secondary)' }}
              onClick={handleForgotPassword}
              disabled={busy}
            >
              <Lock size={13} /> Forgot password?
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
