import { useState } from 'react';
import {
  Cast,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  MonitorOff,
  Tv,
  Wifi,
  X,
} from 'lucide-react';
import {
  buildRouteUrl,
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
  const [showCastSetup, setShowCastSetup] = useState(() => !getSavedCastAppId());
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
      setErrorMsg('Enter your Google Cast Receiver App ID below to enable 1-tap Chromecast / Google TV scanning.');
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
      <div className="modal-card" style={{ maxWidth: 470 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
            <Cast size={21} color="var(--gold)" />
            <h2>Put Board on TV</h2>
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

        {/* Instant Free Ways to Connect a TV Right Now */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', marginBottom: '1.1rem' }}>
          <div
            style={{
              padding: '0.85rem 0.95rem',
              borderRadius: 'var(--radius-sm)',
              background: 'hsl(224, 48%, 12%)',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.55rem',
            }}
          >
            <div style={{ fontSize: '0.78rem', fontWeight: 800, letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--gold)' }}>
              Instant TV Connect (No Setup Required)
            </div>
            <p style={{ margin: 0, fontSize: '0.84rem', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
              On your Smart TV browser (or Chrome on a laptop using <strong>⋮ &rarr; Cast Tab</strong>),
              open this site, tap <strong>TV Board</strong>, and enter room code{' '}
              <strong style={{ color: '#fff', letterSpacing: '0.12em' }}>{roomCode}</strong>.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
              <button type="button" className="btn btn-gold btn-sm" onClick={handleOpenWindow}>
                <ExternalLink size={14} /> Open TV Board
              </button>
              <button type="button" className="btn btn-sm" onClick={() => copyText(tvUrl, 'tv')}>
                <Copy size={14} /> {copiedKey === 'tv' ? 'Copied!' : 'Copy TV Link'}
              </button>
            </div>
          </div>
        </div>

        {/* Native Google Cast Wi-Fi Scanner Section */}
        <div
          style={{
            paddingTop: '0.9rem',
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.7rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
            <span style={{ fontSize: '0.78rem', fontWeight: 800, letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--text-secondary)' }}>
              1-Tap Google Cast (Chromecast / Google TV)
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem' }}
              onClick={() => setShowCastSetup((v) => !v)}
            >
              {showCastSetup ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              {hasAppId ? 'Edit App ID' : 'Setup'}
            </button>
          </div>

          {hasAppId && (
            <button
              type="button"
              id="cast-scan-network-btn"
              className="btn btn-gold"
              style={{ width: '100%' }}
              disabled={scanning}
              onClick={handleGoogleCast}
            >
              <Wifi size={17} />
              {scanning ? 'Opening Google Cast Picker...' : 'Scan Wi-Fi & Cast to Google TV'}
            </button>
          )}

          {showCastSetup && (
            <div
              style={{
                padding: '0.8rem 0.9rem',
                borderRadius: 'var(--radius-sm)',
                background: 'hsl(224, 52%, 9%)',
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.65rem',
                fontSize: '0.8rem',
                color: 'var(--text-secondary)',
                lineHeight: 1.5,
              }}
            >
              <p style={{ margin: 0 }}>
                Google Cast requires a <strong>Custom Web Receiver App ID</strong> from the{' '}
                <a
                  href="https://cast.google.com/publish"
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: 'var(--gold)' }}
                >
                  Google Cast Developer Console
                </a>{' '}
                to render an interactive webpage (instead of video) on a Chromecast / Google TV.
                Point your Custom Receiver to:
              </p>

              <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                <code
                  style={{
                    flex: 1,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    padding: '0.35rem 0.5rem',
                    borderRadius: 6,
                    background: 'hsl(225, 58%, 7%)',
                    fontSize: '0.74rem',
                    color: 'var(--text-primary)',
                  }}
                >
                  {receiverUrl}
                </code>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => copyText(receiverUrl, 'receiver')}
                >
                  {copiedKey === 'receiver' ? 'Copied' : 'Copy'}
                </button>
              </div>

              <div style={{ display: 'flex', gap: '0.45rem' }}>
                <input
                  id="cast-app-id-input"
                  type="text"
                  className="input"
                  style={{ padding: '0.5rem 0.7rem', fontSize: '0.86rem', textTransform: 'uppercase' }}
                  placeholder="Paste 8-char Cast App ID (e.g. A1B2C3D4)"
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
                  className="btn btn-gold btn-sm"
                  disabled={!hasAppId || scanning}
                  onClick={handleGoogleCast}
                >
                  Cast
                </button>
              </div>
            </div>
          )}

          {errorMsg && (
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--crimson)', lineHeight: 1.45 }}>
              {errorMsg}
            </p>
          )}

          {statusMsg && (
            <p
              style={{
                margin: 0,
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
        </div>
      </div>
    </div>
  );
}
