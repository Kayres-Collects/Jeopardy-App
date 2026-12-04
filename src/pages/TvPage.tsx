import { useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2, QrCode, Trophy } from 'lucide-react';
import { JeopardyBoardGrid } from '../components/JeopardyBoardGrid';
import { QRCodeCard } from '../components/QRCodeCard';
import { SoundToggle } from '../components/SoundToggle';
import { buildRouteUrl, requestScreenWakeLock, toggleFullscreen } from '../services/castHelper';
import { getServerNow } from '../services/firebaseConfig';
import { subscribeRoom } from '../services/gameBackend';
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
  const [room, setRoom] = useState<RoomState | null>(null);
  const [loading, setLoading] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [clockNow, setClockNow] = useState(() => getServerNow());
  const stageRef = useRef<HTMLDivElement>(null);
  const lastSoundIdRef = useRef<string | null>(null);

  useEffect(() => {
    const unsub = subscribeRoom(roomCode, (next) => {
      setRoom(next);
      setLoading(false);
    });
    return unsub;
  }, [roomCode]);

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

  // Track fullscreen status
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Trigger broadcast studio sound cues automatically on TV
  useEffect(() => {
    if (!room?.lastSound) return;
    if (lastSoundIdRef.current === room.lastSound.id) return;
    const isInitial = lastSoundIdRef.current === null;
    lastSoundIdRef.current = room.lastSound.id;
    if (!isInitial) {
      soundEngine.playCue(room.lastSound.type);
    }
  }, [room?.lastSound]);

  // Stop Final Jeopardy music if phase changes away from final_clue
  useEffect(() => {
    if (room?.phase !== 'final_clue') {
      soundEngine.stopFinalThinkMusic();
    }
  }, [room?.phase]);

  // Final Jeopardy countdown ticker
  useEffect(() => {
    if (room?.phase !== 'final_clue' || !room.finalTimerEndsAt) return;
    const id = window.setInterval(() => setClockNow(getServerNow()), 200);
    return () => window.clearInterval(id);
  }, [room?.phase, room?.finalTimerEndsAt]);

  const timeLeftSec =
    room?.phase === 'final_clue' && room.finalTimerEndsAt
      ? Math.ceil(Math.max(0, room.finalTimerEndsAt - clockNow) / 1000)
      : 0;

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
          TUNING INTO STUDIO {roomCode.toUpperCase()}...
        </p>
      </div>
    );
  }

  if (!room) {
    return (
      <div className="tv-stage" style={{ alignItems: 'center', justifyContent: 'center', gap: '1rem' }}>
        <h1 className="tv-show-title">Room "{roomCode.toUpperCase()}" Not Found</h1>
        <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
          Verify the 4-letter code on the Host screen or start a new game.
        </p>
        <button type="button" className="btn btn-gold" onClick={() => onNavigate('/')}>
          Back to Studio Lobby
        </button>
      </div>
    );
  }

  const players = Object.values(room.players).sort((a, b) => a.joinedAt - b.joinedAt);
  const rankedPlayers = [...players].sort((a, b) => b.score - a.score);
  const joinUrl = buildRouteUrl(`/play/${room.roomCode}`);
  const activeBuzzPlayer = room.activeBuzzerPlayerId ? room.players[room.activeBuzzerPlayerId] : null;
  const ddPlayer = room.activeClue?.dailyDoublePlayerId
    ? room.players[room.activeClue.dailyDoublePlayerId]
    : null;
  const finalRevealPlayer = room.finalRevealPlayerId ? room.players[room.finalRevealPlayerId] : null;

  return (
    <div
      ref={stageRef}
      className={`tv-stage ${room.phase === 'clue' && room.buzzerState === 'open' ? 'buzzers-open' : ''}`}
      onClick={() => soundEngine.unlock()}
    >
      {/* Authentic studio perimeter buzzer lights */}
      <div className="tv-perimeter-light left" aria-hidden="true" />
      <div className="tv-perimeter-light right" aria-hidden="true" />

      <header className="tv-header">
        <div className="tv-title-group">
          <h1 className="tv-show-title">JEOPARDY LIVE</h1>
          <span className="tv-board-subtitle">{room.board.title}</span>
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
        {/* LOBBY PHASE */}
        {room.phase === 'lobby' && (
          <div className="tv-lobby">
            <div>
              <p className="hero-kicker" style={{ marginBottom: '0.4rem' }}>
                Scan QR Code or Enter Room Code on Your Phone
              </p>
              <div className="tv-lobby-code">{room.roomCode}</div>
              <p style={{ fontSize: '1.15rem', color: 'var(--text-secondary)', margin: 0, maxWidth: '42ch' }}>
                {room.board.title} &mdash; {room.board.categories.length} categories ready on the
                stage. Contestants join below:
              </p>

              <div className="tv-lobby-players">
                {players.length === 0 ? (
                  <div className="tv-lobby-chip" style={{ opacity: 0.72 }}>
                    Waiting for contestants to connect their phone buzzers...
                  </div>
                ) : (
                  players.map((p) => (
                    <div key={p.id} className="tv-lobby-chip">
                      <span className="player-swatch" style={{ background: p.color }} />
                      <span>{p.name}</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.8rem' }}>
              <QRCodeCard url={joinUrl} size={240} caption="Scan to Join Buzzer" />
            </div>
          </div>
        )}

        {/* BOARD PHASE */}
        {room.phase === 'board' && (
          <JeopardyBoardGrid board={room.board} usedClueIds={room.usedClueIds} mode="tv" />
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
            {!room.activeClue.isDailyDouble && (
              <div className={`tv-buzzer-status ${room.buzzerState}`}>
                {room.buzzerState === 'open' && 'BUZZERS OPEN'}
                {room.buzzerState === 'locked' && 'WAIT FOR HOST'}
                {room.buzzerState === 'buzzed' && activeBuzzPlayer && `BUZZED: ${activeBuzzPlayer.name}`}
              </div>
            )}

            <div className="tv-clue-eyebrow">
              {room.activeClue.categoryTitle} &middot;{' '}
              {room.activeClue.isDailyDouble
                ? `DAILY DOUBLE — $${room.activeClue.value.toLocaleString()}`
                : `$${room.activeClue.value.toLocaleString()}`}
            </div>

            {room.activeClue.imageUrl && (
              <img
                src={room.activeClue.imageUrl}
                alt="Clue visual"
                className="tv-clue-image"
              />
            )}

            <p className="tv-clue-text">{room.activeClue.clue}</p>

            {room.activeClue.answerRevealed && (
              <div className="tv-answer-banner">{room.activeClue.answer}</div>
            )}
          </div>
        )}

        {/* FINAL JEOPARDY: CATEGORY & WAGER */}
        {(room.phase === 'final_category' || room.phase === 'final_wager') && (
          <div className="tv-clue-screen">
            <div className="tv-clue-eyebrow">FINAL JEOPARDY CATEGORY</div>
            <h2 className="tv-dd-title" style={{ fontSize: 'clamp(2.6rem, 6vw, 5.2rem)' }}>
              {room.board.finalJeopardy.category}
            </h2>
            {room.phase === 'final_wager' && (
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
            )}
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

        {/* FINAL JEOPARDY: REVIEW REVEALS */}
        {room.phase === 'final_review' && (
          <div className="tv-clue-screen">
            <div className="tv-clue-eyebrow">FINAL JEOPARDY RESULTS</div>
            <p
              style={{
                fontSize: 'clamp(1.1rem, 1.8vw, 1.5rem)',
                color: 'var(--gold-bright)',
                margin: '0 0 1.5rem',
                fontWeight: 700,
              }}
            >
              Correct Response: {room.board.finalJeopardy.answer}
            </p>

            {finalRevealPlayer ? (
              <div
                className="panel"
                style={{
                  width: 'min(640px, 90%)',
                  textAlign: 'center',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.85rem',
                }}
              >
                <div
                  style={{
                    fontFamily: 'var(--font-display)',
                    fontSize: '2.1rem',
                    fontWeight: 800,
                    letterSpacing: '0.08em',
                    color: finalRevealPlayer.color,
                  }}
                >
                  {finalRevealPlayer.name}
                </div>
                <div style={{ fontFamily: 'var(--font-clue)', fontSize: '1.8rem' }}>
                  “{finalRevealPlayer.finalAnswer || 'No response submitted'}”
                </div>
                {(room.finalRevealStage === 'wager' || room.finalRevealStage === 'graded') && (
                  <div
                    style={{
                      fontFamily: 'var(--font-display)',
                      fontSize: '1.6rem',
                      color:
                        finalRevealPlayer.finalJudged === 'correct'
                          ? 'var(--emerald-bright)'
                          : finalRevealPlayer.finalJudged === 'incorrect'
                            ? 'var(--crimson)'
                            : 'var(--gold)',
                    }}
                  >
                    Wager: ${(finalRevealPlayer.finalWager || 0).toLocaleString()}
                    {finalRevealPlayer.finalJudged === 'correct' && ' — CORRECT!'}
                    {finalRevealPlayer.finalJudged === 'incorrect' && ' — INCORRECT'}
                  </div>
                )}
              </div>
            ) : (
              <p style={{ color: 'var(--text-secondary)', fontSize: '1.2rem' }}>
                Host is revealing contestant responses...
              </p>
            )}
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
                  {isBuzzed ? '★ ' : ''}
                  {p.name}
                </div>
              </div>
            );
          })}
        </footer>
      )}

      {/* Optional On-Demand QR Code Overlay (when host toggles QR mid-game so late players can join) */}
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
            <QRCodeCard url={joinUrl} size={240} caption="Scan with Phone to Join Buzzer" />
          </div>
        </div>
      )}
    </div>
  );
}
