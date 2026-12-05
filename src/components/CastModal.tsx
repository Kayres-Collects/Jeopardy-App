import { useState } from 'react';
import { Cast, CheckCircle2, Copy, ExternalLink, MonitorOff, Tv, Wifi, X } from 'lucide-react';
import {
  buildRouteUrl,
  openTvWindow,
  scanNetworkAndCast,
  stopNetworkCast,
  supportsPresentationApi,
} from '../services/castHelper';
import { setTvConnected } from '../services/gameBackend';

interface CastModalProps {
  roomCode: string;
  tvConnected: boolean;
  onClose: () => void;
}

export function CastModal({ roomCode, tvConnected, onClose }: CastModalProps) {
  const [scanning, setScanning] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [copied, setCopied] = useState(false);

  const canScanNetwork = supportsPresentationApi();
  const tvUrl = buildRouteUrl(`/tv/${roomCode}`);

  const handleScanNetwork = async () => {
    setErrorMsg('');
    setStatusMsg('');
    setScanning(true);
    try {
      const res = await scanNetworkAndCast(roomCode);
      setStatusMsg(res.message);
      setTimeout(onClose, 900);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not connect to a TV.');
    } finally {
      setScanning(false);
    }
  };

  const handleOpenWindow = () => {
    setErrorMsg('');
    try {
      openTvWindow(roomCode);
      setStatusMsg('Opened TV display window.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not open TV window.');
    }
  };

  const handleDisconnectTv = async () => {
    stopNetworkCast();
    await setTvConnected(roomCode, false);
    setStatusMsg('Switched back to Mobile-Only mode (clues will show on phones).');
  };

  const handleCopyTvLink = async () => {
    try {
      await navigator.clipboard.writeText(tvUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setStatusMsg(tvUrl);
    }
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

        {/* Current TV Connection Status */}
        <div
          style={{
            padding: '0.8rem 0.95rem',
            borderRadius: 'var(--radius-sm)',
            background: 'hsl(224, 52%, 9%)',
            border: '1px solid var(--border-subtle)',
            marginBottom: '1rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.75rem',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.88rem', fontWeight: 600 }}>
            <Tv size={16} color={tvConnected ? 'var(--emerald-bright)' : 'var(--gold)'} />
            <span style={{ color: tvConnected ? 'var(--emerald-bright)' : 'var(--text-primary)' }}>
              {tvConnected ? 'TV Display Connected' : 'Mobile-Only Mode'}
            </span>
          </div>
          {tvConnected && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={handleDisconnectTv}>
              <MonitorOff size={14} /> Use Phones Only
            </button>
          )}
        </div>

        <p style={{ margin: '0 0 1rem', fontSize: '0.87rem', lineHeight: 1.55, color: 'var(--text-secondary)' }}>
          {tvConnected
            ? 'Your TV is showing the full Jeopardy board and clues while phones stay clean as buzzers and answer pads.'
            : 'Cast to a Chromecast, Google TV, or compatible Smart TV on your Wi-Fi network so the board & QR code appear on the big screen.'}
        </p>

        {/* Primary Network Scan & Cast Action */}
        <button
          type="button"
          id="cast-scan-network-btn"
          className="btn btn-gold btn-lg"
          style={{ width: '100%' }}
          disabled={scanning}
          onClick={handleScanNetwork}
        >
          <Wifi size={18} />
          {scanning ? 'Scanning Wi-Fi for Smart TVs...' : 'Scan Network & Cast to TV'}
        </button>

        {!canScanNetwork && (
          <p style={{ margin: '0.55rem 0 0', fontSize: '0.78rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
            Direct Wi-Fi Cast scanning requires Chrome (Android/Desktop) or Edge. On iPhone/Safari,
            use AirPlay / Screen Mirroring or open the Smart TV link below.
          </p>
        )}

        {errorMsg && (
          <p style={{ margin: '0.75rem 0 0', fontSize: '0.84rem', color: 'var(--crimson)', lineHeight: 1.45 }}>
            {errorMsg}
          </p>
        )}

        {statusMsg && (
          <p
            style={{
              margin: '0.75rem 0 0',
              fontSize: '0.84rem',
              color: 'var(--emerald-bright)',
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem',
            }}
          >
            <CheckCircle2 size={15} /> {statusMsg}
          </p>
        )}

        {/* Secondary Options */}
        <div
          style={{
            marginTop: '1.15rem',
            paddingTop: '1rem',
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.6rem',
          }}
        >
          <div style={{ fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)' }}>
            Other Ways to Connect a TV
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.55rem' }}>
            <button type="button" className="btn btn-sm" onClick={handleOpenWindow}>
              <ExternalLink size={14} /> Open TV Window
            </button>
            <button type="button" className="btn btn-sm" onClick={handleCopyTvLink}>
              <Copy size={14} /> {copied ? 'TV Link Copied!' : 'Copy TV Link'}
            </button>
          </div>

          <div
            style={{
              fontSize: '0.8rem',
              color: 'var(--text-secondary)',
              background: 'hsl(224, 52%, 9%)',
              padding: '0.6rem 0.8rem',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            On any Smart TV browser, open this app, tap <strong>TV Display</strong>, and enter code{' '}
            <strong style={{ color: 'var(--gold)', letterSpacing: '0.12em' }}>{roomCode}</strong>.
          </div>
        </div>
      </div>
    </div>
  );
}
