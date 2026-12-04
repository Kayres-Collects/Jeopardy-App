import { useState } from 'react';
import { CheckCircle2, Database, RotateCcw, Wifi, WifiOff, X } from 'lucide-react';
import {
  clearFirebaseConfig,
  DEFAULT_FIREBASE_CONFIG,
  getActiveFirebaseConfig,
  isLocalModeForced,
  parseFirebaseSnippet,
  saveFirebaseConfig,
  setLocalDemoMode,
} from '../services/firebaseConfig';

interface FirebaseModalProps {
  onClose: () => void;
  onChanged: () => void;
}

export function FirebaseModal({ onClose, onChanged }: FirebaseModalProps) {
  const active = getActiveFirebaseConfig();
  const [snippet, setSnippet] = useState(
    JSON.stringify(active.config || DEFAULT_FIREBASE_CONFIG, null, 2)
  );
  const [localForced, setLocalForced] = useState(() => isLocalModeForced());
  const [error, setError] = useState('');
  const [savedNotice, setSavedNotice] = useState('');

  const handleSave = async () => {
    setError('');
    setSavedNotice('');
    const parsed = parseFirebaseSnippet(snippet);
    if (!parsed) {
      setError('Could not parse Firebase config. Make sure apiKey and projectId are included.');
      return;
    }
    await saveFirebaseConfig(parsed);
    setLocalForced(false);
    setSavedNotice('Saved Cloud Firestore configuration!');
    onChanged();
    setTimeout(onClose, 700);
  };

  const handleToggleLocalMode = async () => {
    const next = !localForced;
    await setLocalDemoMode(next);
    setLocalForced(next);
    setSavedNotice(next ? 'Switched to Local Multi-Tab Demo Mode.' : 'Switched to Cloud Firestore!');
    onChanged();
  };

  const handleResetDefault = async () => {
    await clearFirebaseConfig();
    setLocalForced(false);
    setSnippet(JSON.stringify(DEFAULT_FIREBASE_CONFIG, null, 2));
    setSavedNotice('Restored project default Firebase config (jeopardy-17699).');
    onChanged();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <Database size={22} color="var(--gold)" />
            <h2>Cloud Firestore Sync</h2>
          </div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div
          style={{
            padding: '0.85rem 1rem',
            borderRadius: 'var(--radius-sm)',
            background: 'hsl(224, 52%, 9%)',
            border: '1px solid var(--border-subtle)',
            marginBottom: '1rem',
            fontSize: '0.85rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.75rem',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            {localForced ? (
              <>
                <WifiOff size={16} color="var(--gold)" />
                <span style={{ color: 'var(--gold-bright)', fontWeight: 600 }}>
                  Local Multi-Tab Demo Mode
                </span>
              </>
            ) : (
              <>
                <Wifi size={16} color="var(--emerald-bright)" />
                <span style={{ color: 'var(--emerald-bright)', fontWeight: 600 }}>
                  Cloud Firestore ({active.config?.projectId})
                </span>
              </>
            )}
          </div>

          <button type="button" className="btn btn-ghost btn-sm" onClick={handleToggleLocalMode}>
            {localForced ? 'Use Firestore Live' : 'Switch to Local Demo'}
          </button>
        </div>

        <p style={{ margin: '0 0 0.85rem', fontSize: '0.86rem', lineHeight: 1.55, color: 'var(--text-secondary)' }}>
          Connected to <strong>Cloud Firestore</strong> for real-time phone buzzers, TV casting, and
          synced custom boards. Paste a different Firebase config snippet below if you want to
          switch projects.
        </p>

        <div className="field">
          <label htmlFor="firebase-snippet-input">
            Firebase Config Object (JSON or JS snippet)
          </label>
          <textarea
            id="firebase-snippet-input"
            className="textarea"
            rows={8}
            value={snippet}
            onChange={(e) => setSnippet(e.target.value)}
            style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '0.78rem' }}
          />
        </div>

        {error && (
          <p style={{ color: 'var(--crimson)', fontSize: '0.85rem', margin: '0.65rem 0 0' }}>{error}</p>
        )}
        {savedNotice && (
          <p
            style={{
              color: 'var(--emerald-bright)',
              fontSize: '0.86rem',
              margin: '0.65rem 0 0',
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem',
            }}
          >
            <CheckCircle2 size={16} /> {savedNotice}
          </p>
        )}

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.75rem',
            marginTop: '1.25rem',
            flexWrap: 'wrap',
          }}
        >
          <button type="button" className="btn btn-ghost btn-sm" onClick={handleResetDefault}>
            <RotateCcw size={14} /> Reset to jeopardy-17699
          </button>

          <div style={{ display: 'flex', gap: '0.6rem' }}>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Close
            </button>
            <button type="button" id="save-firebase-config-btn" className="btn btn-gold" onClick={handleSave}>
              Save &amp; Connect
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
