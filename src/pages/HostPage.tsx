import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Cast,
  Check,
  Copy,
  Eye,
  Flag,
  Lock,
  Play,
  QrCode,
  Smartphone,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { JeopardyBoardGrid } from '../components/JeopardyBoardGrid';
import { QRCodeCard } from '../components/QRCodeCard';
import { SoundToggle } from '../components/SoundToggle';
import { buildRouteUrl, castTvDisplay } from '../services/castHelper';
import {
  adjustPlayerScore,
  advanceFinalPhase,
  closeClueToBoard,
  judgeBuzzer,
  judgeFinalPlayer,
  lockBuzzers,
  openBuzzers,
  removePlayer,
  revealAnswer,
  revealFinalPlayer,
  selectClue,
  setDailyDoublePlayer,
  startFinalJeopardy,
  startGame,
  submitDailyDoubleWager,
  subscribeRoom,
  toggleTvQr,
} from '../services/gameBackend';
import { soundEngine } from '../services/soundEngine';
import type { RoomState } from '../types/game';

interface HostPageProps {
  roomCode: string;
  onNavigate: (path: string) => void;
}

function formatScore(val: number): string {
  return val < 0 ? `-$${Math.abs(val).toLocaleString()}` : `$${val.toLocaleString()}`;
}

export function HostPage({ roomCode, onNavigate }: HostPageProps) {
  const code = roomCode.toUpperCase();
  const [room, setRoom] = useState<RoomState | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string>('');
  const [hostDdWager, setHostDdWager] = useState('600');

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((curr) => (curr === msg ? '' : curr)), 3200);
  };

  useEffect(() => {
    const unsub = subscribeRoom(code, (next) => {
      setRoom(next);
      setLoading(false);
    });
    return unsub;
  }, [code]);

  // Host Keyboard Shortcuts (Space: open/lock buzzers, C: correct, X: incorrect, R: reveal, Esc: board)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if (!room || room.phase !== 'clue') return;

      if (e.code === 'Space') {
        e.preventDefault();
        if (room.buzzerState === 'open') {
          lockBuzzers(code);
        } else if (room.buzzerState === 'locked' && !room.activeClue?.isDailyDouble) {
          openBuzzers(code);
        }
      } else if (e.key.toLowerCase() === 'c' && (room.activeBuzzerPlayerId || room.activeClue?.isDailyDouble)) {
        e.preventDefault();
        judgeBuzzer(code, true);
      } else if (e.key.toLowerCase() === 'x' && (room.activeBuzzerPlayerId || room.activeClue?.isDailyDouble)) {
        e.preventDefault();
        judgeBuzzer(code, false);
      } else if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        revealAnswer(code);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeClueToBoard(code, true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [room, code]);

  const handleCastTv = async () => {
    soundEngine.unlock();
    try {
      const res = await castTvDisplay(code);
      showToast(res.message);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not open TV display.');
    }
  };

  const handleCopyUrl = async (path: string, label: string) => {
    const url = buildRouteUrl(path);
    try {
      await navigator.clipboard.writeText(url);
      showToast(`${label} copied to clipboard!`);
    } catch {
      showToast(url);
    }
  };

  const openTestBuzzerTab = () => {
    window.open(buildRouteUrl(`/play/${code}`), '_blank');
  };

  if (loading) {
    return (
      <div className="app-shell">
        <main className="container" style={{ textAlign: 'center', paddingTop: '5rem' }}>
          <p style={{ color: 'var(--text-secondary)' }}>Loading Host Control Deck for {code}...</p>
        </main>
      </div>
    );
  }

  if (!room) {
    return (
      <div className="app-shell">
        <main className="container" style={{ textAlign: 'center', paddingTop: '5rem' }}>
          <h1>Room &ldquo;{code}&rdquo; Not Found</h1>
          <button type="button" className="btn btn-gold" onClick={() => onNavigate('/')}>
            <ArrowLeft size={16} /> Back to Home
          </button>
        </main>
      </div>
    );
  }

  const players = Object.values(room.players).sort((a, b) => a.joinedAt - b.joinedAt);
  const joinUrl = buildRouteUrl(`/play/${code}`);
  const activeBuzzPlayer = room.activeBuzzerPlayerId ? room.players[room.activeBuzzerPlayerId] : null;
  const sortedBuzzQueue = Object.values(room.buzzQueue).sort((a, b) => a.timestamp - b.timestamp);
  const totalClues = room.board.categories.reduce((acc, c) => acc + c.clues.length, 0);
  const usedCount = Object.keys(room.usedClueIds).length;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.8rem', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate('/')}>
            <ArrowLeft size={15} /> Home
          </button>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.6rem' }}>
            <span style={{ fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)' }}>
              Host Deck
            </span>
            <strong
              style={{
                fontFamily: 'var(--font-display)',
                fontSize: '1.55rem',
                letterSpacing: '0.16em',
                color: 'var(--gold)',
              }}
            >
              {code}
            </strong>
          </div>
        </div>

        <div className="topbar-actions">
          <button type="button" id="cast-tv-btn" className="btn btn-gold btn-sm" onClick={handleCastTv}>
            <Cast size={15} /> Cast / Open TV Board
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => handleCopyUrl(`/play/${code}`, 'Player buzzer link')}
          >
            <Copy size={14} /> Copy Buzzer Link
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={openTestBuzzerTab}
            title="Open a phone buzzer in a new tab to test locally"
          >
            <Smartphone size={14} /> Test Buzzer Tab
          </button>
          <button
            type="button"
            className={`btn btn-sm ${room.showQrOnTv ? 'btn-emerald' : 'btn-ghost'}`}
            onClick={() => toggleTvQr(code)}
            title="Show or hide join QR code overlay on the TV"
          >
            <QrCode size={14} /> {room.showQrOnTv ? 'Hide TV QR' : 'Show TV QR'}
          </button>
          <SoundToggle />
        </div>
      </header>

      {toast && (
        <div
          style={{
            position: 'fixed',
            bottom: '1.25rem',
            right: '1.25rem',
            zIndex: 90,
            padding: '0.75rem 1.1rem',
            borderRadius: 'var(--radius-sm)',
            background: 'hsl(224, 52%, 14%)',
            border: '1px solid var(--border-gold)',
            boxShadow: 'var(--shadow-md)',
            fontSize: '0.88rem',
            maxWidth: 380,
          }}
        >
          {toast}
        </div>
      )}

      <main className="container">
        <div className="host-layout">
          {/* LEFT PRIMARY STAGE */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {/* LOBBY VIEW */}
            {room.phase === 'lobby' && (
              <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: '1.35rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  <div style={{ flex: 1, minWidth: 240 }}>
                    <p className="hero-kicker" style={{ marginBottom: '0.25rem' }}>
                      Studio Lobby Ready
                    </p>
                    <h1 style={{ fontFamily: 'var(--font-display)', fontSize: '2.2rem', margin: '0 0 0.5rem', textTransform: 'uppercase' }}>
                      {room.board.title}
                    </h1>
                    <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.92rem', lineHeight: 1.55 }}>
                      Click <strong>Cast / Open TV Board</strong> to launch the 16:9 board on your
                      TV. Players scan the QR code or enter room code <strong>{code}</strong> on
                      their phones.
                    </p>

                    <div style={{ display: 'flex', gap: '0.65rem', marginTop: '1.25rem', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        id="host-start-game-btn"
                        className="btn btn-gold btn-lg"
                        onClick={() => startGame(code)}
                      >
                        <Play size={18} /> Start Jeopardy Board
                      </button>
                      <button type="button" className="btn btn-lg" onClick={handleCastTv}>
                        <Cast size={17} /> Cast to TV
                      </button>
                    </div>
                  </div>

                  <QRCodeCard url={joinUrl} size={170} caption={`Join ${code}`} />
                </div>
              </div>
            )}

            {/* BOARD SELECTION VIEW */}
            {room.phase === 'board' && (
              <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                  <div>
                    <h1 style={{ fontFamily: 'var(--font-display)', fontSize: '1.65rem', margin: 0, textTransform: 'uppercase' }}>
                      Select Next Clue ({usedCount}/{totalClues} Played)
                    </h1>
                    <p style={{ margin: '0.15rem 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                      Click any value tile to display it on the TV. Gold &ldquo;DD&rdquo; badges are visible only to you.
                    </p>
                  </div>
                  <button
                    type="button"
                    id="host-start-final-btn"
                    className="btn btn-sm"
                    onClick={() => startFinalJeopardy(code)}
                  >
                    <Flag size={14} /> Launch Final Jeopardy
                  </button>
                </div>

                <JeopardyBoardGrid
                  board={room.board}
                  usedClueIds={room.usedClueIds}
                  mode="host"
                  onSelectClue={(cIdx, rIdx) => selectClue(code, cIdx, rIdx)}
                />
              </div>
            )}

            {/* DAILY DOUBLE WAGER HOST VIEW */}
            {room.phase === 'daily_double_wager' && room.activeClue && (
              <div className="panel host-clue-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="hero-kicker" style={{ margin: 0 }}>
                    DAILY DOUBLE &middot; {room.activeClue.categoryTitle}
                  </span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => closeClueToBoard(code, false)}>
                    Cancel
                  </button>
                </div>

                <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '2.2rem', margin: 0, color: 'var(--gold)' }}>
                  Waiting for Daily Double Wager
                </h2>

                <div className="field">
                  <label htmlFor="dd-player-select">Contestant Answering Daily Double</label>
                  <select
                    id="dd-player-select"
                    className="select"
                    value={room.activeClue.dailyDoublePlayerId || ''}
                    onChange={(e) => setDailyDoublePlayer(code, e.target.value)}
                  >
                    {players.length === 0 && <option value="">No players joined yet</option>}
                    {players.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({formatScore(p.score)})
                      </option>
                    ))}
                  </select>
                </div>

                <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                  The selected contestant can submit their wager directly on their phone, or you can
                  enter it below:
                </p>

                <div style={{ display: 'flex', gap: '0.65rem', alignItems: 'flex-end' }}>
                  <div className="field" style={{ flex: 1 }}>
                    <label htmlFor="host-dd-wager">Host Override Wager ($)</label>
                    <input
                      id="host-dd-wager"
                      type="number"
                      className="input"
                      min={5}
                      value={hostDdWager}
                      onChange={(e) => setHostDdWager(e.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    id="host-lock-dd-wager-btn"
                    className="btn btn-gold"
                    onClick={() => submitDailyDoubleWager(code, Number(hostDdWager) || 400)}
                  >
                    Reveal Daily Double Clue
                  </button>
                </div>
              </div>
            )}

            {/* ACTIVE CLUE HOST VIEW */}
            {room.phase === 'clue' && room.activeClue && (
              <div className="panel host-clue-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                  <span className="hero-kicker" style={{ margin: 0 }}>
                    {room.activeClue.categoryTitle} &middot;{' '}
                    {room.activeClue.isDailyDouble ? 'DAILY DOUBLE — ' : ''}$
                    {room.activeClue.value.toLocaleString()}
                  </span>
                  <button
                    type="button"
                    id="host-back-board-btn"
                    className="btn btn-ghost btn-sm"
                    onClick={() => closeClueToBoard(code, true)}
                  >
                    Back to Board <span className="kbd-hint">Esc</span>
                  </button>
                </div>

                <div
                  style={{
                    fontFamily: 'var(--font-clue)',
                    fontSize: '1.35rem',
                    lineHeight: 1.5,
                    padding: '1rem 1.15rem',
                    borderRadius: 'var(--radius-md)',
                    background: 'hsl(226, 68%, 16%)',
                    border: '1px solid hsla(220, 72%, 65%, 0.25)',
                  }}
                >
                  {room.activeClue.clue}
                </div>

                {/* Host-Only Answer Box */}
                <div className="host-answer-box">
                  <div className="host-answer-label">Correct Answer (Host Only — Hidden on TV)</div>
                  <div className="host-answer-text">{room.activeClue.answer}</div>
                </div>

                {/* Buzzer Director Stage */}
                <div className="host-buzzer-stage">
                  {!room.activeClue.isDailyDouble && (
                    <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap' }}>
                      {room.buzzerState === 'open' ? (
                        <button
                          type="button"
                          id="host-lock-buzzers-btn"
                          className="btn btn-crimson btn-lg"
                          style={{ flex: 1 }}
                          onClick={() => lockBuzzers(code)}
                        >
                          <Lock size={18} /> Lock Buzzers <span className="kbd-hint">Space</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          id="host-open-buzzers-btn"
                          className="btn btn-gold btn-lg"
                          style={{ flex: 1 }}
                          onClick={() => openBuzzers(code)}
                        >
                          <Unlock size={18} /> Open Phone Buzzers <span className="kbd-hint">Space</span>
                        </button>
                      )}

                      <button
                        type="button"
                        id="host-reveal-answer-btn"
                        className="btn btn-lg"
                        onClick={() => revealAnswer(code)}
                      >
                        <Eye size={17} /> Reveal on TV <span className="kbd-hint">R</span>
                      </button>
                    </div>
                  )}

                  {/* Active Winner / Daily Double Judge Row */}
                  {(activeBuzzPlayer || room.activeClue.isDailyDouble) && (
                    <div className="host-winner-banner" style={{ flexWrap: 'wrap' }}>
                      <div>
                        <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--emerald-bright)' }}>
                          {room.activeClue.isDailyDouble ? 'Daily Double Contestant' : 'Buzzed In First'}
                        </div>
                        <div style={{ fontSize: '1.25rem', fontWeight: 800 }}>
                          {activeBuzzPlayer?.name ||
                            (room.activeClue.dailyDoublePlayerId
                              ? room.players[room.activeClue.dailyDoublePlayerId]?.name
                              : 'Contestant')}
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: '0.55rem' }}>
                        <button
                          type="button"
                          id="host-judge-correct-btn"
                          className="btn btn-emerald"
                          onClick={() => judgeBuzzer(code, true)}
                        >
                          <Check size={17} /> Correct (+${room.activeClue.value}) <span className="kbd-hint">C</span>
                        </button>
                        <button
                          type="button"
                          id="host-judge-incorrect-btn"
                          className="btn btn-crimson"
                          onClick={() => judgeBuzzer(code, false)}
                        >
                          <X size={17} /> Wrong (-${room.activeClue.value}) <span className="kbd-hint">X</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Reaction time queue */}
                  {sortedBuzzQueue.length > 0 && (
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                      <strong>Buzz Order: </strong>
                      {sortedBuzzQueue
                        .map((entry, idx) => `#${idx + 1} ${entry.playerName} (${entry.reactionMs}ms)`)
                        .join(' · ')}
                    </div>
                  )}

                  {room.activeClue.answerRevealed && (
                    <button
                      type="button"
                      id="host-next-clue-btn"
                      className="btn btn-gold"
                      onClick={() => closeClueToBoard(code, true)}
                    >
                      Return to Jeopardy Board
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* FINAL JEOPARDY DIRECTOR */}
            {(room.phase === 'final_category' ||
              room.phase === 'final_wager' ||
              room.phase === 'final_clue' ||
              room.phase === 'final_review' ||
              room.phase === 'finished') && (
              <div className="panel host-clue-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="hero-kicker" style={{ margin: 0 }}>
                    Final Jeopardy Director &middot; {room.board.finalJeopardy.category}
                  </span>
                  {room.phase !== 'finished' && (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => closeClueToBoard(code, false)}>
                      Back to Board
                    </button>
                  )}
                </div>

                <div style={{ fontFamily: 'var(--font-clue)', fontSize: '1.15rem', lineHeight: 1.5 }}>
                  {room.board.finalJeopardy.clue}
                </div>

                <div className="host-answer-box">
                  <div className="host-answer-label">Final Jeopardy Correct Answer</div>
                  <div className="host-answer-text">{room.board.finalJeopardy.answer}</div>
                </div>

                {room.phase === 'final_category' && (
                  <button
                    type="button"
                    className="btn btn-gold btn-lg"
                    onClick={() => advanceFinalPhase(code, 'final_wager')}
                  >
                    1. Open Secret Wagers on Phones
                  </button>
                )}

                {room.phase === 'final_wager' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                      {players.map((p) => (
                        <span
                          key={p.id}
                          className={`status-chip ${p.finalWager !== null && p.finalWager !== undefined ? 'live' : ''}`}
                        >
                          <span className="status-dot" />
                          {p.name}:{' '}
                          {p.finalWager !== null && p.finalWager !== undefined
                            ? `$${p.finalWager.toLocaleString()}`
                            : 'Pending'}
                        </span>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="btn btn-gold btn-lg"
                      onClick={() => advanceFinalPhase(code, 'final_clue')}
                    >
                      2. Reveal Final Clue &amp; Start 30s Timer
                    </button>
                  </div>
                )}

                {room.phase === 'final_clue' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                      {players.map((p) => (
                        <span key={p.id} className={`status-chip ${p.finalAnswer ? 'live' : ''}`}>
                          <span className="status-dot" />
                          {p.name}: {p.finalAnswer ? 'Answered' : 'Writing...'}
                        </span>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="btn btn-gold btn-lg"
                      onClick={() => advanceFinalPhase(code, 'final_review')}
                    >
                      3. End Timer &amp; Review Responses on TV
                    </button>
                  </div>
                )}

                {room.phase === 'final_review' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    {players.map((p) => (
                      <div key={p.id} className="host-player-row" style={{ flexWrap: 'wrap' }}>
                        <div>
                          <strong>{p.name}</strong> &mdash; Wager:{' '}
                          <span style={{ color: 'var(--gold)' }}>${(p.finalWager || 0).toLocaleString()}</span>
                          <div style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                            Response: “{p.finalAnswer || 'No response'}”
                          </div>
                        </div>

                        <div style={{ display: 'flex', gap: '0.4rem' }}>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => revealFinalPlayer(code, p.id, 'answer')}
                          >
                            Show on TV
                          </button>
                          {!p.finalJudged ? (
                            <>
                              <button
                                type="button"
                                className="btn btn-emerald btn-sm"
                                onClick={() => judgeFinalPlayer(code, p.id, true)}
                              >
                                <Check size={14} /> Correct
                              </button>
                              <button
                                type="button"
                                className="btn btn-crimson btn-sm"
                                onClick={() => judgeFinalPlayer(code, p.id, false)}
                              >
                                <X size={14} /> Wrong
                              </button>
                            </>
                          ) : (
                            <span className={`status-chip ${p.finalJudged === 'correct' ? 'live' : ''}`}>
                              {p.finalJudged.toUpperCase()}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}

                    <button
                      type="button"
                      className="btn btn-gold btn-lg"
                      onClick={() => advanceFinalPhase(code, 'finished')}
                    >
                      Crown Winner on TV!
                    </button>
                  </div>
                )}

                {room.phase === 'finished' && (
                  <div style={{ display: 'flex', gap: '0.75rem' }}>
                    <button type="button" className="btn btn-gold" onClick={() => onNavigate('/')}>
                      Host Another Board
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* RIGHT SIDEBAR: CONTESTANT SCOREBOARD */}
          <aside className="panel" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '1.35rem', margin: 0, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
                Contestants ({players.length})
              </h2>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => handleCopyUrl(`/tv/${code}`, 'TV Display link')}
              >
                TV Link
              </button>
            </div>

            {players.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                No phones connected yet. Share code <strong>{code}</strong> or click{' '}
                <strong>Test Buzzer Tab</strong> above to join right away.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                {players.map((p) => {
                  const isBuzzed = room.activeBuzzerPlayerId === p.id;
                  return (
                    <div key={p.id} className={`host-player-row ${isBuzzed ? 'buzzed' : ''}`}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', minWidth: 0 }}>
                        <span className="player-swatch" style={{ background: p.color }} />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: '0.92rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {p.name}
                          </div>
                          <div
                            style={{
                              fontFamily: 'var(--font-display)',
                              fontSize: '1.25rem',
                              fontWeight: 800,
                              color: p.score < 0 ? 'var(--crimson)' : 'var(--gold)',
                              lineHeight: 1,
                            }}
                          >
                            {formatScore(p.score)}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: '0.3rem', alignItems: 'center' }}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ padding: '0.3rem 0.5rem' }}
                          title="Add $200"
                          onClick={() => adjustPlayerScore(code, p.id, 200)}
                        >
                          +200
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ padding: '0.3rem 0.5rem' }}
                          title="Subtract $200"
                          onClick={() => adjustPlayerScore(code, p.id, -200)}
                        >
                          -200
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ padding: '0.3rem 0.4rem', color: 'var(--text-muted)' }}
                          title={`Remove ${p.name}`}
                          onClick={() => removePlayer(code, p.id)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </aside>
        </div>
      </main>
    </div>
  );
}
