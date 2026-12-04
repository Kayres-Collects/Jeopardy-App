import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, Lock, Send, Trophy, Zap } from 'lucide-react';
import { requestScreenWakeLock, triggerHaptic } from '../services/castHelper';
import { getServerNow } from '../services/firebaseConfig';
import {
  buzzIn,
  joinRoom,
  submitDailyDoubleWager,
  submitFinalAnswer,
  submitFinalWager,
  subscribeRoom,
} from '../services/gameBackend';
import { PLAYER_COLORS, type RoomState } from '../types/game';

interface PlayerPageProps {
  roomCode: string;
  onNavigate: (path: string) => void;
}

function getOrCreatePlayerId(roomCode: string): string {
  const key = `jeopardy_player_id_${roomCode.toUpperCase()}`;
  const existing = sessionStorage.getItem(key);
  if (existing) return existing;
  const created = `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  sessionStorage.setItem(key, created);
  return created;
}

function formatScore(val: number): string {
  return val < 0 ? `-$${Math.abs(val).toLocaleString()}` : `$${val.toLocaleString()}`;
}

export function PlayerPage({ roomCode, onNavigate }: PlayerPageProps) {
  const code = roomCode.toUpperCase();
  const [room, setRoom] = useState<RoomState | null>(null);
  const [loading, setLoading] = useState(true);
  const [playerId] = useState(() => getOrCreatePlayerId(code));
  const [name, setName] = useState(() => localStorage.getItem('jeopardy_player_name') || '');
  const [color, setColor] = useState(() => {
    return localStorage.getItem('jeopardy_player_color') || PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)];
  });
  const [joined, setJoined] = useState(false);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState('');

  // Buzzer UX state
  const [lockoutUntil, setLockoutUntil] = useState<number>(0);
  const [lockoutActive, setLockoutActive] = useState(false);
  const lockoutTimerRef = useRef<number | null>(null);

  // Daily Double & Final Jeopardy inputs
  const [ddWagerInput, setDdWagerInput] = useState('400');
  const [finalWagerInput, setFinalWagerInput] = useState('0');
  const [finalAnswerInput, setFinalAnswerInput] = useState('');
  const [clockNow, setClockNow] = useState(() => getServerNow());

  useEffect(() => {
    const unsub = subscribeRoom(code, (next) => {
      setRoom(next);
      setLoading(false);
      if (next && next.players[playerId]) {
        setJoined(true);
      }
    });
    return unsub;
  }, [code, playerId]);

  useEffect(() => {
    if (!joined) return;
    let release: (() => void) | null = null;
    requestScreenWakeLock().then((fn) => {
      release = fn;
    });
    return () => {
      release?.();
    };
  }, [joined]);

  useEffect(() => {
    if (room?.phase !== 'final_clue' || !room.finalTimerEndsAt) return;
    const id = window.setInterval(() => setClockNow(getServerNow()), 250);
    return () => window.clearInterval(id);
  }, [room?.phase, room?.finalTimerEndsAt]);

  const finalTimeLeft =
    room?.phase === 'final_clue' && room.finalTimerEndsAt
      ? Math.ceil(Math.max(0, room.finalTimerEndsAt - clockNow) / 1000)
      : 0;
  const lastReactionMs = room?.buzzQueue[playerId]?.reactionMs ?? null;

  const me = room?.players[playerId] || null;

  const maxDailyDoubleWager = useMemo(() => {
    if (!room) return 1000;
    const highestBoardVal = Math.max(
      1000,
      ...room.board.categories.flatMap((c) => c.clues.map((cl) => cl.value))
    );
    return Math.max(highestBoardVal, me?.score || 0);
  }, [room, me?.score]);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setJoinError('Enter your name to claim a podium.');
      return;
    }
    setJoining(true);
    setJoinError('');
    try {
      localStorage.setItem('jeopardy_player_name', trimmed);
      localStorage.setItem('jeopardy_player_color', color);
      const ok = await joinRoom(code, { id: playerId, name: trimmed, color });
      if (!ok) {
        setJoinError(`Room "${code}" no longer exists.`);
        return;
      }
      triggerHaptic(30);
      setJoined(true);
    } finally {
      setJoining(false);
    }
  };

  const handleBuzzPointerDown = async () => {
    if (!room || !me) return;
    if (room.phase !== 'clue' || !room.activeClue || room.activeClue.isDailyDouble) return;

    const alreadyAttempted = room.activeClue.attemptedPlayerIds.includes(playerId);
    if (alreadyAttempted) return;

    // Early-buzz penalty if pressed while locked!
    if (room.buzzerState === 'locked') {
      const until = Date.now() + 260;
      setLockoutUntil(until);
      setLockoutActive(true);
      triggerHaptic([40, 30, 40]);
      if (lockoutTimerRef.current) window.clearTimeout(lockoutTimerRef.current);
      lockoutTimerRef.current = window.setTimeout(() => {
        setLockoutActive(false);
      }, 260);
      return;
    }

    // Ignore if currently serving early-buzz penalty
    if (Date.now() < lockoutUntil) {
      triggerHaptic(25);
      return;
    }

    if (room.buzzerState === 'open' || room.buzzerState === 'buzzed') {
      triggerHaptic(45);
      const res = await buzzIn(code, playerId, me.name);
      if (res.accepted) {
        triggerHaptic([50, 40, 90]);
      }
    }
  };

  const handleDdSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = Math.min(maxDailyDoubleWager, Math.max(5, Number(ddWagerInput) || 5));
    await submitDailyDoubleWager(code, val);
    triggerHaptic(40);
  };

  const handleFinalWagerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const maxWager = Math.max(0, me?.score || 0);
    const val = Math.min(maxWager, Math.max(0, Number(finalWagerInput) || 0));
    await submitFinalWager(code, playerId, val);
    triggerHaptic(35);
  };

  const handleFinalAnswerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!finalAnswerInput.trim()) return;
    await submitFinalAnswer(code, playerId, finalAnswerInput.trim());
    triggerHaptic(45);
  };

  if (loading) {
    return (
      <div className="buzzer-shell" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <p style={{ color: 'var(--text-secondary)' }}>Connecting to room {code}...</p>
      </div>
    );
  }

  if (!room) {
    return (
      <div className="buzzer-shell" style={{ alignItems: 'center', justifyContent: 'center', padding: '1.5rem', gap: '1rem', textAlign: 'center' }}>
        <h1 style={{ fontFamily: 'var(--font-display)', fontSize: '2rem', margin: 0 }}>
          Room &ldquo;{code}&rdquo; Not Found
        </h1>
        <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
          Check the 4-letter code on the TV or ask your Host to start the room.
        </p>
        <button type="button" className="btn btn-gold" onClick={() => onNavigate('/')}>
          <ArrowLeft size={16} /> Back to Lobby
        </button>
      </div>
    );
  }

  // JOIN SCREEN
  if (!joined || !me) {
    return (
      <div className="buzzer-shell">
        <header className="buzzer-topbar">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate('/')}>
            <ArrowLeft size={15} /> Lobby
          </button>
          <span style={{ fontFamily: 'var(--font-display)', fontSize: '1.2rem', fontWeight: 800, letterSpacing: '0.14em', color: 'var(--gold)' }}>
            ROOM {code}
          </span>
        </header>

        <main className="buzzer-main">
          <form onSubmit={handleJoin} className="panel" style={{ width: '100%', maxWidth: 420, display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
            <div>
              <p className="hero-kicker" style={{ marginBottom: '0.25rem' }}>
                {room.board.title}
              </p>
              <h1 style={{ fontFamily: 'var(--font-display)', fontSize: '2rem', fontWeight: 800, margin: 0, textTransform: 'uppercase' }}>
                Claim Your Podium
              </h1>
            </div>

            <div className="field">
              <label htmlFor="player-name-input">Contestant Name</label>
              <input
                id="player-name-input"
                type="text"
                className="input"
                maxLength={18}
                placeholder="e.g. Ken, Amy, Alex..."
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoFocus
              />
            </div>

            <div className="field">
              <label>Podium Color</label>
              <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                {PLAYER_COLORS.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    aria-label={`Select color ${swatch}`}
                    onClick={() => setColor(swatch)}
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: '50%',
                      background: swatch,
                      border: color === swatch ? '3px solid #fff' : '2px solid transparent',
                      boxShadow: color === swatch ? '0 0 0 2px var(--bg-deep), 0 0 0 4px var(--gold)' : 'none',
                    }}
                  />
                ))}
              </div>
            </div>

            {joinError && <p style={{ margin: 0, color: 'var(--crimson)', fontSize: '0.86rem' }}>{joinError}</p>}

            <button
              type="submit"
              id="join-game-submit-btn"
              className="btn btn-gold btn-lg"
              disabled={joining}
            >
              <Zap size={18} /> {joining ? 'Connecting...' : 'Join as Phone Buzzer'}
            </button>
          </form>
        </main>
      </div>
    );
  }

  // ACTIVE PLAYER BUZZER SCREEN
  const activeBuzzPlayer = room.activeBuzzerPlayerId ? room.players[room.activeBuzzerPlayerId] : null;
  const iBuzzedFirst = room.activeBuzzerPlayerId === playerId;
  const alreadyAttempted = Boolean(room.activeClue?.attemptedPlayerIds.includes(playerId));
  const isMyDailyDouble =
    room.phase === 'daily_double_wager' && room.activeClue?.dailyDoublePlayerId === playerId;

  // Determine dome visual state
  let domeClass = 'locked';
  let domeLabel = 'LOCKED';
  let domeSub = 'Wait for Host to open buzzers';

  if (room.phase === 'lobby') {
    domeLabel = 'READY';
    domeSub = 'Waiting for Host to start the game';
  } else if (room.phase === 'board') {
    domeLabel = 'SELECTING';
    domeSub =
      room.controllingPlayerId === playerId
        ? 'You control the board — call out a category!'
        : 'Look at the TV board for the next clue';
  } else if (room.phase === 'clue' && room.activeClue) {
    if (room.activeClue.isDailyDouble) {
      if (room.activeClue.dailyDoublePlayerId === playerId) {
        domeClass = 'winner';
        domeLabel = 'DAILY DOUBLE';
        domeSub = `Your clue for $${room.activeClue.value.toLocaleString()}!`;
      } else {
        domeClass = 'locked';
        domeLabel = 'DAILY DOUBLE';
        domeSub = 'Another contestant is answering';
      }
    } else if (lockoutActive) {
      domeClass = 'penalized';
      domeLabel = 'TOO EARLY';
      domeSub = '250ms early-buzz lockout!';
    } else if (iBuzzedFirst) {
      domeClass = 'winner';
      domeLabel = "YOU'RE UP!";
      domeSub = lastReactionMs !== null ? `Buzzed in ${lastReactionMs} ms!` : 'Give your answer!';
    } else if (alreadyAttempted) {
      domeClass = 'locked';
      domeLabel = 'LOCKED OUT';
      domeSub = 'You already attempted this clue';
    } else if (room.buzzerState === 'buzzed' && activeBuzzPlayer) {
      domeClass = 'locked';
      domeLabel = activeBuzzPlayer.name;
      const winnerBuzz = room.buzzQueue[activeBuzzPlayer.id];
      const myBuzz = room.buzzQueue[playerId];
      domeSub =
        winnerBuzz && myBuzz
          ? `Beat you by ${Math.max(1, myBuzz.timestamp - winnerBuzz.timestamp)} ms`
          : 'Buzzed in first';
    } else if (room.buzzerState === 'open') {
      domeClass = 'open';
      domeLabel = 'BUZZ IN!';
      domeSub = 'TAP NOW';
    } else {
      domeClass = 'locked';
      domeLabel = 'WAIT';
      domeSub = 'Wait for the TV lights before tapping';
    }
  }

  return (
    <div className="buzzer-shell">
      <header className="buzzer-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
          <span className="player-swatch" style={{ background: me.color }} />
          <strong style={{ fontSize: '0.98rem' }}>{me.name}</strong>
        </div>
        <span
          style={{
            fontFamily: 'var(--font-display)',
            fontSize: '1.1rem',
            fontWeight: 800,
            letterSpacing: '0.14em',
            color: 'var(--gold)',
          }}
        >
          {code}
        </span>
      </header>

      <div className="buzzer-score-strip">
        <div>
          <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)' }}>
            Your Score
          </div>
          <div
            style={{
              fontFamily: 'var(--font-display)',
              fontSize: '2rem',
              fontWeight: 800,
              lineHeight: 1.05,
              color: me.score < 0 ? 'var(--crimson)' : '#fff',
            }}
          >
            {formatScore(me.score)}
          </div>
        </div>

        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)' }}>
            Status
          </div>
          <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--gold-bright)' }}>
            {room.phase === 'clue' && room.activeClue
              ? `${room.activeClue.categoryTitle} · $${room.activeClue.value}`
              : room.phase.replace(/_/g, ' ').toUpperCase()}
          </div>
        </div>
      </div>

      <main className="buzzer-main">
        {/* DAILY DOUBLE WAGER PAD */}
        {isMyDailyDouble && room.activeClue ? (
          <form onSubmit={handleDdSubmit} className="panel" style={{ width: '100%', maxWidth: 420, display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={{ textAlign: 'center' }}>
              <div className="hero-kicker" style={{ marginBottom: '0.2rem' }}>
                {room.activeClue.categoryTitle}
              </div>
              <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '2.4rem', margin: 0, color: 'var(--gold)' }}>
                DAILY DOUBLE!
              </h2>
              <p style={{ margin: '0.35rem 0 0', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                Wager from $5 up to ${maxDailyDoubleWager.toLocaleString()}
              </p>
            </div>

            <div className="field">
              <label htmlFor="dd-wager-input">Your Wager ($)</label>
              <input
                id="dd-wager-input"
                type="number"
                className="input input-code"
                min={5}
                max={maxDailyDoubleWager}
                value={ddWagerInput}
                onChange={(e) => setDdWagerInput(e.target.value)}
              />
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              {[200, Math.round(maxDailyDoubleWager / 2), maxDailyDoubleWager].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className="btn btn-sm"
                  style={{ flex: 1 }}
                  onClick={() => setDdWagerInput(String(preset))}
                >
                  {preset === maxDailyDoubleWager ? `True DD ($${preset})` : `$${preset}`}
                </button>
              ))}
            </div>

            <button type="submit" id="submit-dd-wager-btn" className="btn btn-gold btn-lg">
              Lock In Wager
            </button>
          </form>
        ) : room.phase === 'final_wager' ? (
          /* FINAL JEOPARDY WAGER PAD */
          <form onSubmit={handleFinalWagerSubmit} className="panel" style={{ width: '100%', maxWidth: 420, display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={{ textAlign: 'center' }}>
              <div className="hero-kicker" style={{ marginBottom: '0.2rem' }}>Final Jeopardy Category</div>
              <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '2rem', margin: 0, color: 'var(--gold)' }}>
                {room.board.finalJeopardy.category}
              </h2>
            </div>

            {me.finalWager !== null && me.finalWager !== undefined ? (
              <div style={{ textAlign: 'center', padding: '1rem 0' }}>
                <CheckCircle2 size={44} color="var(--emerald-bright)" />
                <p style={{ fontSize: '1.1rem', fontWeight: 700, margin: '0.6rem 0 0.25rem' }}>
                  Secret Wager Locked: ${me.finalWager.toLocaleString()}
                </p>
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', margin: 0 }}>
                  Waiting for the Host to reveal the Final Clue...
                </p>
              </div>
            ) : (
              <>
                <div className="field">
                  <label htmlFor="final-wager-input">
                    Secret Wager ($0 – ${Math.max(0, me.score).toLocaleString()})
                  </label>
                  <input
                    id="final-wager-input"
                    type="number"
                    className="input input-code"
                    min={0}
                    max={Math.max(0, me.score)}
                    value={finalWagerInput}
                    onChange={(e) => setFinalWagerInput(e.target.value)}
                  />
                </div>
                <button type="submit" id="submit-final-wager-btn" className="btn btn-gold btn-lg">
                  Submit Secret Wager
                </button>
              </>
            )}
          </form>
        ) : room.phase === 'final_clue' ? (
          /* FINAL JEOPARDY ANSWER PAD */
          <form onSubmit={handleFinalAnswerSubmit} className="panel" style={{ width: '100%', maxWidth: 440, display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="hero-kicker" style={{ margin: 0 }}>Final Response</span>
              <span
                style={{
                  fontFamily: 'var(--font-display)',
                  fontSize: '1.5rem',
                  fontWeight: 800,
                  color: finalTimeLeft <= 5 ? 'var(--crimson)' : 'var(--gold)',
                }}
              >
                {finalTimeLeft}s
              </span>
            </div>

            <p style={{ fontFamily: 'var(--font-clue)', fontSize: '1.05rem', lineHeight: 1.5, margin: 0 }}>
              {room.board.finalJeopardy.clue}
            </p>

            {me.finalAnswer ? (
              <div style={{ textAlign: 'center', padding: '0.75rem 0' }}>
                <CheckCircle2 size={38} color="var(--emerald-bright)" />
                <p style={{ fontWeight: 700, margin: '0.4rem 0 0' }}>Submitted: “{me.finalAnswer}”</p>
              </div>
            ) : (
              <>
                <div className="field">
                  <label htmlFor="final-answer-input">Your Response</label>
                  <input
                    id="final-answer-input"
                    type="text"
                    className="input"
                    placeholder="What is...?"
                    value={finalAnswerInput}
                    onChange={(e) => setFinalAnswerInput(e.target.value)}
                  />
                </div>
                <button type="submit" id="submit-final-answer-btn" className="btn btn-gold btn-lg">
                  <Send size={17} /> Lock In Response
                </button>
              </>
            )}
          </form>
        ) : room.phase === 'finished' ? (
          <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem' }}>
            <Trophy size={60} color="var(--gold)" />
            <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '2.4rem', margin: 0 }}>
              GAME COMPLETE!
            </h2>
            <p style={{ fontSize: '1.25rem', color: 'var(--gold-bright)', fontWeight: 700, margin: 0 }}>
              Final Score: {formatScore(me.score)}
            </p>
            <button type="button" className="btn" onClick={() => onNavigate('/')}>
              Return to Lobby
            </button>
          </div>
        ) : (
          /* STANDARD TACTILE PHONE DOME BUZZER */
          <>
            {room.phase === 'clue' && room.activeClue && (
              <div
                style={{
                  maxWidth: 420,
                  textAlign: 'center',
                  fontSize: '0.9rem',
                  color: 'var(--text-secondary)',
                  lineHeight: 1.45,
                }}
              >
                {room.activeClue.clue}
              </div>
            )}

            <button
              type="button"
              id="player-buzzer-btn"
              className={`buzzer-dome ${domeClass}`}
              onPointerDown={handleBuzzPointerDown}
              aria-label={`Buzzer: ${domeLabel}`}
            >
              {domeClass === 'locked' && <Lock size={28} style={{ opacity: 0.65 }} />}
              {domeClass === 'open' && <Zap size={34} />}
              <span className="buzzer-dome-label">{domeLabel}</span>
              <span className="buzzer-dome-sub">{domeSub}</span>
            </button>
          </>
        )}
      </main>
    </div>
  );
}
