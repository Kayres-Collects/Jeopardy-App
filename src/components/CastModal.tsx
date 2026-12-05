import { useState } from 'react';
import {
  Cast,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  MonitorOff,
  RotateCcw,
  Tv,
  Wifi,
  X,
} from 'lucide-react';
import {
  buildRouteUrl,
  DEFAULT_CAST_APP_ID,
  getCastReceiverUrl,
  getSavedCastAppId,
  openTvWindow,
  saveCastAppId,
  startGoogleCastSession,
  stopGoogleCastSession,
} from '../services/castHelper';
import { setTvConnected } from '../services/gameBackend';

interface CastModalProps {
  roomCode: string;
  tvConnected: boolean;
  onClose: () => void;
}

export function CastModal({ roomCode, tvConnected, onClose }: CastModalProps) {
  const [castAppId, setCastAppId] = useState(() => getSavedCastAppId());
  const [showCastSetup, setShowCastSetup] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedKey, setCopiedKey] = useState<string>('');

  const tvUrl = buildRouteUrl(`/tv/${roomCode}`);
  const receiverUrl = getCastReceiverUrl();
  const hasAppId = castAppId.trim().length >= 6;

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? '' : curr)), 2000);
    } catch {
      setStatusMsg(text);
    }
  };

  const handleGoogleCast = async () => {
    setErrorMsg('');
    setStatusMsg('');
    if (!hasAppId) {
      setShowCastSetup(true);
      setErrorMsg('Enter a Google Cast Receiver App ID below.');
      return;
    }
    saveCastAppId(castAppId);
    setScanning(true);
    try {
      const res = await startGoogleCastSession(roomCode, castAppId);
      setStatusMsg(res.message);
      setTimeout(onClose, 900);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not start Google Cast session.');
    } finally {
      setScanning(false);
    }
  };

  const handleOpenWindow = () => {
    setErrorMsg('');
    try {
      openTvWindow(roomCode);
      setStatusMsg('Opened TV Board screen.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not open TV window.');
    }
  };

  const handleDisconnectTv = async () => {
    stopGoogleCastSession();
    await setTvConnected(roomCode, false);
    setStatusMsg('Switched back to Mobile-Only mode (clues will show on phones).');
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
            <Cast size={21} color="var(--gold)" />
            <h2>Cast Board to TV</h2>
          </div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {/* Live TV Status Strip */}
        <div
          style={{
            padding: '0.75rem 0.9rem',
            borderRadius: 'var(--radius-sm)',
            background: 'hsl(224, 52%, 9%)',
            border: '1px solid var(--border-subtle)',
            marginBottom: '1rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.65rem',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.86rem', fontWeight: 600 }}>
            <Tv size={16} color={tvConnected ? 'var(--emerald-bright)' : 'var(--gold)'} />
            <span style={{ color: tvConnected ? 'var(--emerald-bright)' : 'var(--text-primary)' }}>
              {tvConnected ? 'TV Connected — Phones in Buzzer Mode' : 'Mobile-Only Mode'}
            </span>
          </div>
          {tvConnected && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={handleDisconnectTv}>
              <MonitorOff size={14} /> Disconnect
            </button>
          )}
        </div>

        {/* Primary 1-Tap Google Cast Action */}
        <button
          type="button"
          id="cast-scan-network-btn"
          className="btn btn-gold btn-lg"
          style={{ width: '100%' }}
          disabled={scanning}
          onClick={handleGoogleCast}
        >
          <Wifi size={18} />
          {scanning ? 'Scanning Wi-Fi for Smart TVs...' : 'Scan Wi-Fi & Cast to Google TV'}
        </button>

        <p style={{ margin: '0.55rem 0 0', fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.45, textAlign: 'center' }}>
          Select your Chromecast, Google TV, or Cast-enabled Smart TV to show the full Jeopardy
          board &amp; QR code on screen.
        </p>

        {errorMsg && (
          <p style={{ margin: '0.75rem 0 0', fontSize: '0.82rem', color: 'var(--crimson)', lineHeight: 1.45 }}>
            {errorMsg}
          </p>
        )}

        {statusMsg && (
          <p
            style={{
              margin: '0.75rem 0 0',
              fontSize: '0.82rem',
              color: 'var(--emerald-bright)',
              display: 'flex',
              alignItems: 'center',
              gap: '0.35rem',
            }}
          >
            <CheckCircle2 size={15} /> {statusMsg}
          </p>
        )}

        {/* Fallback Options */}
        <div
          style={{
            marginTop: '1.1rem',
            paddingTop: '0.95rem',
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.6rem',
          }}
        >
          <div style={{ fontSize: '0.74rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)' }}>
            Or Open Directly on Any TV / Display
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
            <button type="button" className="btn btn-sm" onClick={handleOpenWindow}>
              <ExternalLink size={14} /> Open TV Window
            </button>
            <button type="button" className="btn btn-sm" onClick={() => copyText(tvUrl, 'tv')}>
              <Copy size={14} /> {copiedKey === 'tv' ? 'Copied!' : 'Copy TV Link'}
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '0.2rem' }}>
            <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
              Cast App ID: <strong style={{ color: 'var(--text-secondary)' }}>{castAppId}</strong>
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ padding: '0.2rem 0.45rem', fontSize: '0.74rem' }}
              onClick={() => setShowCastSetup((v) => !v)}
            >
              {showCastSetup ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              Cast Settings
            </button>
          </div>

          {showCastSetup && (
            <div
              style={{
                padding: '0.75rem 0.85rem',
                borderRadius: 'var(--radius-sm)',
                background: 'hsl(224, 52%, 9%)',
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.55rem',
                fontSize: '0.78rem',
                color: 'var(--text-secondary)',
              }}
            >
              <div>Receiver URL:</div>
              <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                <code
                  style={{
                    flex: 1,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    padding: '0.3rem 0.5rem',
                    borderRadius: 6,
                    background: 'hsl(225, 58%, 7%)',
                    fontSize: '0.72rem',
                    color: 'var(--text-primary)',
                  }}
                >
                  {receiverUrl}
                </code>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => copyText(receiverUrl, 'receiver')}>
                  {copiedKey === 'receiver' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <div style={{ display: 'flex', gap: '0.4rem' }}>
                <input
                  id="cast-app-id-input"
                  type="text"
                  className="input"
                  style={{ padding: '0.45rem 0.65rem', fontSize: '0.84rem', textTransform: 'uppercase' }}
                  value={castAppId}
                  onChange={(e) => {
                    const val = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
                    setCastAppId(val);
                    saveCastAppId(val);
                  }}
                  maxLength={12}
                />
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setCastAppId(DEFAULT_CAST_APP_ID);
                    saveCastAppId(DEFAULT_CAST_APP_ID);
                  }}
                  title="Reset to default BF9340C9"
                >
                  <RotateCcw size={13} />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
