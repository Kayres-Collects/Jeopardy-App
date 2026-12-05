import { useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2, QrCode, Trophy } from 'lucide-react';
import { JeopardyBoardGrid } from '../components/JeopardyBoardGrid';
import { QRCodeCard } from '../components/QRCodeCard';
import { SoundToggle } from '../components/SoundToggle';
import { buildRouteUrl, requestScreenWakeLock, toggleFullscreen } from '../services/castHelper';
import { getServerNow } from '../services/firebaseConfig';
import { setTvConnected, subscribeRoom } from '../services/gameBackend';
import { soundEngine } from '../services/soundEngine';
import type { RoomState } from '../types/game';

interface TvPageProps {
  roomCode: string;
  onNavigate: (path: string) => void;
}

function formatScore(val: number): string {
  return val < 0 ? `-$${Math.abs(val).toLocaleString()}` : `$${val.toLocaleString()}`;
}

export function TvPage({ roomCode, onNavigate }: TvPageProps) {
  const code = roomCode.toUpperCase();
  const [room, setRoom] = useState<RoomState | null>(null);
  const [loading, setLoading] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [clockNow, setClockNow] = useState(() => getServerNow());
  const [localAnswerDeadline, setLocalAnswerDeadline] = useState<number | null>(null);
  const [localFinalDeadline, setLocalFinalDeadline] = useState<number | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const lastSoundIdRef = useRef<string | null>(null);
  const lastAnswerKeyRef = useRef<string | null>(null);
  const wasFinalClueRef = useRef(false);

  useEffect(() => {
    const unsub = subscribeRoom(code, (next) => {
      const now = getServerNow();
      setRoom(next);
      setClockNow(now);
      setLoading(false);

      const nextAnsweringKey =
        next?.phase === 'clue' && next.buzzerState === 'answering' && next.activeClue
          ? `${next.activeClue.clueId}-${next.activeClue.isDailyDouble ? next.activeClue.dailyDoublePlayerId : next.activeBuzzerPlayerId}-${next.answerEndsAt}`
          : null;
      if (nextAnsweringKey !== lastAnswerKeyRef.current) {
        lastAnswerKeyRef.current = nextAnsweringKey;
        if (nextAnsweringKey && next?.activeClue) {
          setLocalAnswerDeadline(now + (next.activeClue.isDailyDouble ? 22000 : 16000));
        } else {
          setLocalAnswerDeadline(null);
        }
      }

      const nextIsFinal = next?.phase === 'final_clue';
      if (nextIsFinal !== wasFinalClueRef.current) {
        wasFinalClueRef.current = nextIsFinal;
        setLocalFinalDeadline(nextIsFinal ? now + 30000 : null);
      }
    });
    return unsub;
  }, [code]);

  // Register this TV display as actively connected so phones hide clue clutter!
  useEffect(() => {
    setTvConnected(code, true);
    const heartbeat = window.setInterval(() => setTvConnected(code, true), 20000);
    const handleUnload = () => {
      setTvConnected(code, false);
    };
    window.addEventListener('beforeunload', handleUnload);
    return () => {
      window.clearInterval(heartbeat);
      window.removeEventListener('beforeunload', handleUnload);
      setTvConnected(code, false);
    };
  }, [code]);

  // Keep TV awake
  useEffect(() => {
    let release: (() => void) | null = null;
    requestScreenWakeLock().then((fn) => {
      release = fn;
    });
    return () => {
      release?.();
      soundEngine.stopFinalThinkMusic();
    };
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    if (!room?.lastSound) return;
    if (lastSoundIdRef.current === room.lastSound.id) return;
    const isInitial = lastSoundIdRef.current === null;
    lastSoundIdRef.current = room.lastSound.id;
    if (!isInitial) {
      soundEngine.playCue(room.lastSound.type);
    }
  }, [room?.lastSound]);

  useEffect(() => {
    if (room?.phase !== 'final_clue') {
      soundEngine.stopFinalThinkMusic();
    }
  }, [room?.phase]);

  const needsTicker =
    (room?.phase === 'clue' && (room.buzzerState === 'reading' || room.buzzerState === 'answering')) ||
    room?.phase === 'final_clue';

  useEffect(() => {
    if (!needsTicker) return;
    const id = window.setInterval(() => setClockNow(getServerNow()), 150);
    return () => window.clearInterval(id);
  }, [needsTicker]);

  // Auto-close casted TV screen 15 seconds after the game finishes
  const [closeCountdown, setCloseCountdown] = useState<number>(15);
  useEffect(() => {
    if (room?.phase !== 'finished') return;
    let remaining = 15;
    const id = window.setInterval(() => {
      remaining -= 1;
      setCloseCountdown(Math.max(0, remaining));
      if (remaining <= 0) {
        window.clearInterval(id);
        setTvConnected(code, false);
        try {
          window.parent?.postMessage({ type: 'END_CAST' }, '*');
        } catch {
          // ignore
        }
        try {
          window.close();
        } catch {
          // ignore
        }
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [room?.phase, code]);

  const timeLeftSec =
    room?.phase === 'final_clue' && localFinalDeadline
      ? Math.ceil(Math.max(0, localFinalDeadline - clockNow) / 1000)
      : 0;

  const answerTimeLeftSec =
    room?.phase === 'clue' && room.buzzerState === 'answering' && localAnswerDeadline
      ? Math.ceil(Math.max(0, localAnswerDeadline - clockNow) / 1000)
      : 0;

  const isBuzzersOpenNow = Boolean(
    room?.phase === 'clue' &&
      room.activeClue &&
      !room.activeClue.isDailyDouble &&
      room.buzzerState === 'open'
  );

  const handleToggleFs = async () => {
    soundEngine.unlock();
    try {
      await toggleFullscreen(stageRef.current);
    } catch {
      // ignore
    }
  };

  if (loading) {
    return (
      <div className="tv-stage" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <p style={{ fontFamily: 'var(--font-display)', fontSize: '1.8rem', letterSpacing: '0.1em' }}>
          TUNING INTO STUDIO {code}...
        </p>
      </div>
    );
  }

  if (!room) {
    return (
      <div className="tv-stage" style={{ alignItems: 'center', justifyContent: 'center', gap: '1rem' }}>
        <h1 className="tv-show-title">Room &ldquo;{code}&rdquo; Not Found</h1>
        <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
          Verify the 4-letter code on the Host&apos;s phone or start a new game.
        </p>
        <button type="button" className="btn btn-gold" onClick={() => onNavigate('/')}>
          Back to Home
        </button>
      </div>
    );
  }

  const players = Object.values(room.players).sort((a, b) => a.joinedAt - b.joinedAt);
  const rankedPlayers = [...players].sort((a, b) => b.score - a.score);
  const joinUrl = buildRouteUrl(`/room/${room.roomCode}`);
  const controllingPlayer = room.controllingPlayerId ? room.players[room.controllingPlayerId] : null;
  const activeBuzzPlayer = room.activeBuzzerPlayerId ? room.players[room.activeBuzzerPlayerId] : null;
  const ddPlayer = room.activeClue?.dailyDoublePlayerId
    ? room.players[room.activeClue.dailyDoublePlayerId]
    : null;

  return (
    <div
      ref={stageRef}
      className={`tv-stage ${isBuzzersOpenNow ? 'buzzers-open' : ''}`}
      onClick={() => soundEngine.unlock()}
    >
      {/* Authentic studio perimeter lights when buzzers are open */}
      <div className="tv-perimeter-light left" aria-hidden="true" />
      <div className="tv-perimeter-light right" aria-hidden="true" />

      <header className="tv-header">
        <div className="tv-title-group">
          <h1 className="tv-show-title">JEOPARDY LIVE</h1>
          <span className="tv-board-subtitle">
            {room.phase === 'board' && controllingPlayer
              ? `${controllingPlayer.name.toUpperCase()}'S TURN TO PICK`
              : room.board.title}
          </span>
        </div>

        <div className="tv-header-right">
          <div className="tv-room-pill">
            <span>JOIN CODE</span>
            <strong>{room.roomCode}</strong>
          </div>
          <SoundToggle />
          <button
            type="button"
            id="tv-fullscreen-btn"
            className="btn btn-ghost btn-icon"
            onClick={handleToggleFs}
            title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
            aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
          >
            {isFullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
          </button>
        </div>
      </header>

      <main className="tv-main">
        {/* LOBBY PHASE: TV-SAFE SIDE-BY-SIDE ROOM CODE & SCANNABLE QR CODE */}
        {room.phase === 'lobby' && (
          <div className="tv-lobby">
            <div className="tv-lobby-info">
              <p className="hero-kicker" style={{ marginBottom: '0.25rem' }}>
                Scan QR Code or Enter Code on Your Phone
              </p>
              <div className="tv-lobby-code">{room.roomCode}</div>
              <p className="tv-lobby-sub">
                {room.board.title} &mdash; Host is in! Players join below:
              </p>

              <div className="tv-lobby-players">
                {players.map((p) => (
                  <div key={p.id} className="tv-lobby-chip">
                    <span className="player-swatch" style={{ background: p.color }} />
                    <span>{p.name}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="tv-lobby-qr">
              <QRCodeCard url={joinUrl} size={260} caption="Scan to Join Game" fluid />
            </div>
          </div>
        )}

        {/* BOARD PHASE */}
        {room.phase === 'board' && (
          <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            {room.firstPickerNotice && (
              <div
                style={{
                  textAlign: 'center',
                  padding: '0.45rem 1rem',
                  borderRadius: 8,
                  background: 'var(--gold-soft)',
                  border: '1px solid var(--border-gold)',
                  color: 'var(--gold-bright)',
                  fontFamily: 'var(--font-display)',
                  fontSize: '1.35rem',
                  fontWeight: 800,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                }}
              >
                {room.firstPickerNotice}
              </div>
            )}
            <div style={{ flex: 1, minHeight: 0 }}>
              <JeopardyBoardGrid board={room.board} usedClueIds={room.usedClueIds} mode="tv" />
            </div>
          </div>
        )}

        {/* DAILY DOUBLE WAGER PHASE */}
        {room.phase === 'daily_double_wager' && room.activeClue && (
          <div className="tv-clue-screen">
            <div className="tv-clue-eyebrow">{room.activeClue.categoryTitle}</div>
            <h2 className="tv-dd-title">DAILY DOUBLE!</h2>
            <p
              style={{
                fontSize: 'clamp(1.2rem, 2.2vw, 1.9rem)',
                color: 'var(--text-primary)',
                marginTop: '1.25rem',
                fontWeight: 600,
              }}
            >
              {ddPlayer
                ? `${ddPlayer.name} — place your wager on your phone!`
                : 'Waiting for contestant wager...'}
            </p>
          </div>
        )}

        {/* ACTIVE CLUE PHASE */}
        {room.phase === 'clue' && room.activeClue && (
          <div className="tv-clue-screen">
            {/* Live Buzzer / Answering Pill */}
            <div
              className={`tv-buzzer-status ${
                isBuzzersOpenNow
                  ? 'open'
                  : room.buzzerState === 'answering'
                    ? 'buzzed'
                    : 'locked'
              }`}
            >
              {isBuzzersOpenNow &&
                (room.activeClue.attemptedPlayerIds.length > 0 ? 'OPEN FOR STEAL!' : 'BUZZERS OPEN!')}
              {room.buzzerState === 'reading' && !isBuzzersOpenNow && 'GET READY...'}
              {room.buzzerState === 'answering' &&
                `${(activeBuzzPlayer || ddPlayer)?.name || 'Player'} ANSWERING (${answerTimeLeftSec}s)`}
              {(room.buzzerState === 'revealed' || room.buzzerState === 'locked') && 'ANSWER REVEALED'}
            </div>

            <div className="tv-clue-eyebrow">
              {room.activeClue.categoryTitle} &middot;{' '}
              {room.activeClue.isDailyDouble
                ? `DAILY DOUBLE — $${room.activeClue.value.toLocaleString()}`
                : `$${room.activeClue.value.toLocaleString()}`}
            </div>

            {room.activeClue.imageUrl && (
              <img src={room.activeClue.imageUrl} alt="Clue visual" className="tv-clue-image" />
            )}

            <p className="tv-clue-text">{room.activeClue.clue}</p>

            {/* Steal / Attempt Feedback */}
            {room.activeClue.lastAttempt && !room.activeClue.lastAttempt.correct && (
              <div
                style={{
                  marginTop: '1.4rem',
                  padding: '0.7rem 1.4rem',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--crimson-soft)',
                  border: '1px solid hsla(354, 76%, 54%, 0.45)',
                  fontSize: 'clamp(1rem, 1.8vw, 1.45rem)',
                  fontWeight: 700,
                }}
              >
                {room.activeClue.lastAttempt.playerName} answered &ldquo;
                {room.activeClue.lastAttempt.text}&rdquo; &mdash; Incorrect!
                {!room.activeClue.answerRevealed ? ' Buzz in to STEAL!' : ''}
              </div>
            )}

            {/* Revealed Official Answer */}
            {room.activeClue.answerRevealed && (
              <div className="tv-answer-banner">
                {room.activeClue.lastAttempt?.correct && (
                  <div style={{ fontSize: '0.68em', color: 'var(--emerald-bright)', marginBottom: '0.25rem' }}>
                    {room.activeClue.lastAttempt.playerName} GOT IT RIGHT (+$
                    {room.activeClue.lastAttempt.value.toLocaleString()})!
                  </div>
                )}
                {room.activeClue.answer}
              </div>
            )}
          </div>
        )}

        {/* FINAL JEOPARDY: WAGER */}
        {(room.phase === 'final_category' || room.phase === 'final_wager') && (
          <div className="tv-clue-screen">
            <div className="tv-clue-eyebrow">FINAL JEOPARDY CATEGORY</div>
            <h2 className="tv-dd-title" style={{ fontSize: 'clamp(2.6rem, 6vw, 5.2rem)' }}>
              {room.board.finalJeopardy.category}
            </h2>
            <div style={{ marginTop: '2rem', display: 'flex', flexDirection: 'column', gap: '1rem', alignItems: 'center' }}>
              <p style={{ margin: 0, fontSize: '1.25rem', color: 'var(--text-secondary)' }}>
                Submit your secret wager on your phone!
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem', justifyContent: 'center' }}>
                {players.map((p) => {
                  const locked = p.finalWager !== null && p.finalWager !== undefined;
                  return (
                    <span
                      key={p.id}
                      className={`status-chip ${locked ? 'live' : ''}`}
                      style={{ fontSize: '0.95rem', padding: '0.45rem 0.9rem' }}
                    >
                      <span className="status-dot" />
                      {p.name}: {locked ? 'Wager Locked' : 'Thinking...'}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* FINAL JEOPARDY: CLUE & 30s TIMER */}
        {room.phase === 'final_clue' && (
          <div className="tv-clue-screen">
            <div className="tv-clue-eyebrow">
              FINAL JEOPARDY &middot; {room.board.finalJeopardy.category}
            </div>
            <p className="tv-clue-text">{room.board.finalJeopardy.clue}</p>

            <div style={{ width: 'min(520px, 82%)', marginTop: '2.2rem' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  marginBottom: '0.45rem',
                  fontFamily: 'var(--font-display)',
                  fontSize: '1.35rem',
                  fontWeight: 700,
                  letterSpacing: '0.08em',
                  color: timeLeftSec <= 5 ? 'var(--crimson)' : 'var(--gold)',
                }}
              >
                <span>TIME REMAINING</span>
                <span>{timeLeftSec}s</span>
              </div>
              <div
                style={{
                  height: 12,
                  borderRadius: 999,
                  background: 'hsla(224, 65%, 8%, 0.7)',
                  overflow: 'hidden',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${Math.min(100, (timeLeftSec / 30) * 100)}%`,
                    background: timeLeftSec <= 5 ? 'var(--crimson)' : 'var(--gold)',
                    transition: 'width 0.25s linear',
                  }}
                />
              </div>
            </div>
          </div>
        )}

        {/* FINAL JEOPARDY: REVIEW */}
        {room.phase === 'final_review' && (
          <div className="tv-clue-screen">
            <div className="tv-clue-eyebrow">FINAL JEOPARDY RESULTS</div>
            <p
              style={{
                fontSize: 'clamp(1.2rem, 2vw, 1.8rem)',
                color: 'var(--gold-bright)',
                margin: '0 0 1.5rem',
                fontWeight: 700,
              }}
            >
              Correct Answer: {room.board.finalJeopardy.answer}
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', justifyContent: 'center', maxWidth: 960 }}>
              {players.map((p) => (
                <div key={p.id} className="panel" style={{ minWidth: 220, textAlign: 'center' }}>
                  <div style={{ fontWeight: 800, color: p.color, fontSize: '1.15rem' }}>{p.name}</div>
                  <div style={{ fontFamily: 'var(--font-clue)', fontSize: '1.1rem', margin: '0.4rem 0' }}>
                    &ldquo;{p.finalAnswer || 'No response'}&rdquo;
                  </div>
                  <div
                    style={{
                      fontFamily: 'var(--font-display)',
                      fontSize: '1.25rem',
                      color: p.finalJudged === 'correct' ? 'var(--emerald-bright)' : 'var(--crimson)',
                    }}
                  >
                    {p.finalJudged === 'correct' ? '+' : '-'}${(p.finalWager || 0).toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* FINISHED / WINNER CEREMONY */}
        {room.phase === 'finished' && (
          <div className="tv-clue-screen">
            <Trophy size={72} color="var(--gold)" style={{ marginBottom: '0.75rem' }} />
            <div className="tv-clue-eyebrow">TONIGHT&apos;S CHAMPION</div>
            <h2 className="tv-dd-title">
              {rankedPlayers[0] ? rankedPlayers[0].name : 'Game Complete'}
            </h2>
            {rankedPlayers[0] && (
              <p
                style={{
                  fontFamily: 'var(--font-display)',
                  fontSize: 'clamp(2rem, 4vw, 3.2rem)',
                  fontWeight: 800,
                  color: '#fff',
                  margin: '0.5rem 0 1.5rem',
                }}
              >
                {formatScore(rankedPlayers[0].score)}
              </p>
            )}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.9rem', justifyContent: 'center' }}>
              {rankedPlayers.slice(1).map((p, idx) => (
                <div key={p.id} className="tv-lobby-chip">
                  <span style={{ color: 'var(--gold)' }}>#{idx + 2}</span>
                  <span>{p.name}</span>
                  <strong>{formatScore(p.score)}</strong>
                </div>
              ))}
            </div>
            <p
              style={{
                marginTop: '1.75rem',
                marginBottom: 0,
                fontSize: '0.95rem',
                color: 'var(--text-muted)',
              }}
            >
              {closeCountdown > 0
                ? `Closing TV cast automatically in ${closeCountdown}s...`
                : 'Closing TV cast...'}
            </p>
          </div>
        )}
      </main>

      {/* Contestant Podium Scoreboard Bar */}
      {players.length > 0 && room.phase !== 'lobby' && (
        <footer className="tv-podiums" aria-label="Contestant Scores">
          {players.map((p) => {
            const isBuzzed = room.activeBuzzerPlayerId === p.id;
            const isControlling = room.controllingPlayerId === p.id;
            return (
              <div
                key={p.id}
                className={`tv-podium ${isBuzzed ? 'buzzed' : ''} ${isControlling ? 'controlling' : ''}`}
                style={{ ['--podium-color' as string]: p.color }}
              >
                <div className={`tv-podium-score ${p.score < 0 ? 'negative' : ''}`}>
                  {formatScore(p.score)}
                </div>
                <div className="tv-podium-name">
                  {isBuzzed ? '★ ' : isControlling && room.phase === 'board' ? '▸ ' : ''}
                  {p.name}
                </div>
              </div>
            );
          })}
        </footer>
      )}

      {/* Optional Mid-Game QR Overlay */}
      {room.showQrOnTv && room.phase !== 'lobby' && (
        <div className="tv-qr-modal">
          <div
            className="panel"
            style={{
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '1rem',
              padding: '2rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--gold)' }}>
              <QrCode size={22} />
              <span style={{ fontFamily: 'var(--font-display)', fontSize: '1.6rem', fontWeight: 800 }}>
                JOIN ROOM {room.roomCode}
              </span>
            </div>
            <QRCodeCard url={joinUrl} size={240} caption="Scan with Phone to Join Game" fluid />
          </div>
        </div>
      )}
    </div>
  );
}
