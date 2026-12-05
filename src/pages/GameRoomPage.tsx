import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Cast,
  CheckCircle2,
  Copy,
  Crown,
  Flag,
  Lock,
  LogOut,
  MoreHorizontal,
  Play,
  QrCode,
  Send,
  SkipForward,
  Smartphone,
  Trash2,
  Trophy,
  Tv,
  X,
  Zap,
} from 'lucide-react';
import { CastModal } from '../components/CastModal';
import { QRCodeCard } from '../components/QRCodeCard';
import {
  buildRouteUrl,
  requestScreenWakeLock,
  stopGoogleCastSession,
  triggerHaptic,
} from '../services/castHelper';
import { getServerNow } from '../services/firebaseConfig';
import {
  ANSWER_TIMEOUT_MS,
  DD_ANSWER_TIMEOUT_MS,
  READING_BEAT_MS,
  adjustPlayerScore,
  advanceFinalPhase,
  buzzIn,
  closeClueToBoard,
  deleteRoom,
  hasFinalJeopardy,
  joinRoom,
  leaveRoom,
  openBuzzers,
  overrideClueWinner,
  removePlayer,
  selectClue,
  setTvConnected,
  skipAndRevealClue,
  startFinalJeopardy,
  startGame,
  submitDailyDoubleWager,
  submitFinalAnswer,
  submitFinalWager,
  submitTypedAnswer,
  subscribeRoom,
  toggleFinalPlayerJudgment,
  toggleTvQr,
  updatePlayerProfile,
} from '../services/gameBackend';
import { soundEngine } from '../services/soundEngine';
import { PLAYER_COLORS, type AuthUser, type RoomState } from '../types/game';

interface GameRoomPageProps {
  roomCode: string;
  user: AuthUser | null;
  onNavigate: (path: string) => void;
}

function getOrCreateRoomPlayerId(roomCode: string): string {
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

export function GameRoomPage({ roomCode, user, onNavigate }: GameRoomPageProps) {
  const code = roomCode.toUpperCase();
  const [room, setRoom] = useState<RoomState | null>(null);
  const [loading, setLoading] = useState(true);
  const [playerId] = useState(() => getOrCreateRoomPlayerId(code));

  // Join / profile editing state
  const [nameInput, setNameInput] = useState(
    () => localStorage.getItem('jeopardy_player_name') || user?.displayName || ''
  );
  const [colorInput, setColorInput] = useState(
    () => localStorage.getItem('jeopardy_player_color') || PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)]
  );
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState('');
  const [editingProfile, setEditingProfile] = useState(false);

  // Modals / Popovers
  const [showCastModal, setShowCastModal] = useState(false);
  const [showHostMenu, setShowHostMenu] = useState(false);
  const [showQrSheet, setShowQrSheet] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  // Buzzer & Answer State
  const [lockoutUntil, setLockoutUntil] = useState(0);
  const [lockoutActive, setLockoutActive] = useState(false);
  const [answerText, setAnswerText] = useState('');
  const [submittingAnswer, setSubmittingAnswer] = useState(false);
  const [clockNow, setClockNow] = useState(() => getServerNow());
  const lockoutTimerRef = useRef<number | null>(null);
  const autoTimeoutFiredRef = useRef<string | null>(null);
  const localBuzzerOpenedAtRef = useRef<number>(0);
  const lastOpenKeyRef = useRef<string | null>(null);
  const lastAnswerKeyRef = useRef<string | null>(null);
  const wasFinalClueRef = useRef(false);
  const [localAnswerDeadline, setLocalAnswerDeadline] = useState<number | null>(null);
  const [localFinalDeadline, setLocalFinalDeadline] = useState<number | null>(null);
  const [wasEverInRoom, setWasEverInRoom] = useState(false);

  // Daily Double & Final Jeopardy Inputs
  const [ddWagerInput, setDdWagerInput] = useState('400');
  const [finalWagerInput, setFinalWagerInput] = useState('0');
  const [finalAnswerInput, setFinalAnswerInput] = useState('');

  useEffect(() => {
    const unsub = subscribeRoom(code, (next) => {
      const now = getServerNow();
      setRoom(next);
      setClockNow(now);
      if (next) setWasEverInRoom(true);
      setLoading(false);

      // Track exact arrival time when server pushes `buzzerState: 'open'`
      const nextOpenKey =
        next?.phase === 'clue' && next.buzzerState === 'open' && next.activeClue
          ? `${next.activeClue.clueId}-${next.activeClue.attemptedPlayerIds.length}`
          : null;
      if (nextOpenKey && nextOpenKey !== lastOpenKeyRef.current) {
        localBuzzerOpenedAtRef.current = performance.now();
      }
      lastOpenKeyRef.current = nextOpenKey;

      // Anchor answer countdown locally on arrival so device clock skew never shortens/extends it
      const nextAnsweringKey =
        next?.phase === 'clue' && next.buzzerState === 'answering' && next.activeClue
          ? `${next.activeClue.clueId}-${next.activeClue.isDailyDouble ? next.activeClue.dailyDoublePlayerId : next.activeBuzzerPlayerId}-${next.answerEndsAt}`
          : null;
      if (nextAnsweringKey !== lastAnswerKeyRef.current) {
        lastAnswerKeyRef.current = nextAnsweringKey;
        if (nextAnsweringKey && next?.activeClue) {
          setLocalAnswerDeadline(
            now + (next.activeClue.isDailyDouble ? DD_ANSWER_TIMEOUT_MS : ANSWER_TIMEOUT_MS)
          );
        } else {
          setLocalAnswerDeadline(null);
        }
      }

      // Anchor Final Jeopardy 30s countdown locally on arrival
      const nextIsFinal = next?.phase === 'final_clue';
      if (nextIsFinal !== wasFinalClueRef.current) {
        wasFinalClueRef.current = nextIsFinal;
        setLocalFinalDeadline(nextIsFinal ? now + 30000 : null);
      }
    });
    return unsub;
  }, [code]);

  // Keep phone awake while inside a room
  useEffect(() => {
    let release: (() => void) | null = null;
    requestScreenWakeLock().then((fn) => {
      release = fn;
    });
    return () => {
      release?.();
    };
  }, []);

  // Tick timer smoothly during answer countdown or Final Jeopardy countdown
  const needsTicker =
    (room?.phase === 'clue' && room.buzzerState === 'answering') ||
    room?.phase === 'final_clue';

  useEffect(() => {
    if (!needsTicker) return;
    const id = window.setInterval(() => setClockNow(getServerNow()), 120);
    return () => window.clearInterval(id);
  }, [needsTicker]);

  const me = room?.players[playerId] || null;
  const isHost = Boolean(room && room.hostPlayerId === playerId);
  const players = useMemo(
    () => (room ? Object.values(room.players).sort((a, b) => a.joinedAt - b.joinedAt) : []),
    [room]
  );
  const rankedPlayers = useMemo(() => [...players].sort((a, b) => b.score - a.score), [players]);

  const isAnsweringPlayer = Boolean(
    room?.phase === 'clue' &&
      room.buzzerState === 'answering' &&
      room.activeClue &&
      (room.activeClue.isDailyDouble
        ? room.activeClue.dailyDoublePlayerId === playerId
        : room.activeBuzzerPlayerId === playerId)
  );

  // Server-synced buzzer opening: after READING_BEAT_MS, Host commits `buzzerState: 'open'`
  // via Firestore transaction so ALL phones (Host included!) and the TV flash gold together!
  // Non-Host clients schedule a +1.5s resilience fallback in case the Host phone temporarily sleeps.
  const readingClueId =
    room?.phase === 'clue' &&
    room.buzzerState === 'reading' &&
    room.activeClue &&
    !room.activeClue.isDailyDouble
      ? room.activeClue.clueId
      : null;

  useEffect(() => {
    if (!readingClueId) return;
    const delayMs = isHost ? READING_BEAT_MS : READING_BEAT_MS + 1500;
    const timer = window.setTimeout(() => {
      openBuzzers(code, readingClueId);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [readingClueId, isHost, code]);

  const answeringKey =
    room?.phase === 'clue' && room.buzzerState === 'answering' && room.activeClue
      ? `${room.activeClue.clueId}-${room.activeClue.isDailyDouble ? room.activeClue.dailyDoublePlayerId : room.activeBuzzerPlayerId}-${room.answerEndsAt}`
      : null;

  // Auto-submit timeout when answering player's clock hits 0
  const answerTimeLeftMs =
    room?.phase === 'clue' && room.buzzerState === 'answering' && localAnswerDeadline
      ? Math.max(0, localAnswerDeadline - clockNow)
      : 0;

  useEffect(() => {
    if (!isAnsweringPlayer || !answeringKey || !localAnswerDeadline) return;
    if (answerTimeLeftMs <= 0 && autoTimeoutFiredRef.current !== answeringKey) {
      autoTimeoutFiredRef.current = answeringKey;
      submitTypedAnswer(code, playerId, answerText);
    }
  }, [isAnsweringPlayer, answerTimeLeftMs, answeringKey, localAnswerDeadline, code, playerId, answerText]);

  // Auto-stop Google Cast & delete finished room from Firestore 15s after game finishes
  useEffect(() => {
    if (!isHost || room?.phase !== 'finished') return;
    const timer = window.setTimeout(() => {
      stopGoogleCastSession();
      deleteRoom(code);
    }, 15000);
    return () => window.clearTimeout(timer);
  }, [isHost, room?.phase, code]);

  const maxDailyDoubleWager = useMemo(() => {
    if (!room) return 1000;
    const highestBoardVal = Math.max(
      1000,
      ...room.board.categories.flatMap((c) => c.clues.map((cl) => cl.value))
    );
    return Math.max(highestBoardVal, me?.score || 0);
  }, [room, me?.score]);

  // Strictly driven by server-committed buzzerState === 'open' so every phone lights up together!
  const isBuzzerLiveNow = Boolean(
    room?.phase === 'clue' &&
      room.activeClue &&
      !room.activeClue.isDailyDouble &&
      room.buzzerState === 'open'
  );

  const finalTimeLeftSec =
    room?.phase === 'final_clue' && localFinalDeadline
      ? Math.ceil(Math.max(0, localFinalDeadline - clockNow) / 1000)
      : 0;

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (!trimmed) {
      setJoinError('Enter your name to join the game.');
      return;
    }
    setJoining(true);
    setJoinError('');
    try {
      localStorage.setItem('jeopardy_player_name', trimmed);
      localStorage.setItem('jeopardy_player_color', colorInput);
      const ok = await joinRoom(code, { id: playerId, name: trimmed, color: colorInput });
      if (!ok) {
        setJoinError(`Room "${code}" no longer exists.`);
        return;
      }
      soundEngine.unlock();
      triggerHaptic(30);
    } finally {
      setJoining(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (!trimmed) return;
    localStorage.setItem('jeopardy_player_name', trimmed);
    localStorage.setItem('jeopardy_player_color', colorInput);
    await updatePlayerProfile(code, playerId, trimmed, colorInput);
    setEditingProfile(false);
  };

  const handleCopyInvite = async () => {
    const url = buildRouteUrl(`/room/${code}`);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleBuzzPointerDown = async () => {
    if (!room || !me || room.phase !== 'clue' || !room.activeClue || room.activeClue.isDailyDouble) {
      return;
    }
    if (room.activeClue.attemptedPlayerIds.includes(playerId)) return;

    // Early-buzz 250ms penalty if pressed during the reading beat!
    if (!isBuzzerLiveNow && room.buzzerState === 'reading') {
      const until = Date.now() + 260;
      setLockoutUntil(until);
      setLockoutActive(true);
      triggerHaptic([35, 25, 35]);
      if (lockoutTimerRef.current) window.clearTimeout(lockoutTimerRef.current);
      lockoutTimerRef.current = window.setTimeout(() => setLockoutActive(false), 260);
      return;
    }

    if (Date.now() < lockoutUntil) {
      triggerHaptic(20);
      return;
    }

    if (isBuzzerLiveNow) {
      setAnswerText('');
      triggerHaptic(45);
      const localReaction =
        localBuzzerOpenedAtRef.current > 0
          ? Math.max(0, performance.now() - localBuzzerOpenedAtRef.current)
          : undefined;
      const res = await buzzIn(code, playerId, me.name, localReaction);
      if (res.accepted) {
        triggerHaptic([50, 35, 80]);
        if (!room.tvConnected) soundEngine.playBuzzIn();
      }
    }
  };

  const handleSubmitAnswer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingAnswer || !answerText.trim()) return;
    setSubmittingAnswer(true);
    try {
      const res = await submitTypedAnswer(code, playerId, answerText);
      setAnswerText('');
      triggerHaptic(res.correct ? [40, 40, 80] : [70, 40, 70]);
      if (!room?.tvConnected) {
        if (res.correct) soundEngine.playCorrect();
        else soundEngine.playIncorrect();
      }
    } finally {
      setSubmittingAnswer(false);
    }
  };

  const handleDdSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = Math.min(maxDailyDoubleWager, Math.max(5, Number(ddWagerInput) || 5));
    setAnswerText('');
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
      <div className="room-shell" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <p style={{ color: 'var(--text-secondary)' }}>Connecting to room {code}...</p>
      </div>
    );
  }

  if (!room) {
    return (
      <div className="room-shell" style={{ alignItems: 'center', justifyContent: 'center', padding: '1.5rem', gap: '1rem', textAlign: 'center' }}>
        <h1 style={{ fontFamily: 'var(--font-display)', fontSize: '2rem', margin: 0 }}>
          {wasEverInRoom ? 'Game Ended' : `Room "${code}" Not Found`}
        </h1>
        <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
          {wasEverInRoom
            ? 'This game room has finished and been cleaned up.'
            : "Check the 4-letter code on the TV or start a new game."}
        </p>
        <button type="button" className="btn btn-gold" onClick={() => onNavigate('/')}>
          <ArrowLeft size={16} /> Back to Home
        </button>
      </div>
    );
  }

  // JOIN SCREEN FOR NON-HOST GUESTS WHO HAVEN'T JOINED YET
  if (!me) {
    return (
      <div className="room-shell">
        <header className="room-topbar">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate('/')}>
            <ArrowLeft size={15} /> Home
          </button>
          <span className="room-code-badge">{code}</span>
        </header>

        <main className="room-main">
          <form onSubmit={handleJoin} className="panel" style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
            <div>
              <p className="hero-kicker" style={{ marginBottom: '0.2rem' }}>{room.board.title}</p>
              <h1 style={{ fontFamily: 'var(--font-display)', fontSize: '2rem', fontWeight: 800, margin: 0, textTransform: 'uppercase' }}>
                Join the Game
              </h1>
            </div>

            <div className="field">
              <label htmlFor="player-name-input">Your Name</label>
              <input
                id="player-name-input"
                type="text"
                className="input"
                maxLength={18}
                placeholder="Enter your name..."
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                autoFocus
              />
            </div>

            <div className="field">
              <label>Podium Color</label>
              <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
                {PLAYER_COLORS.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    aria-label={`Select color ${swatch}`}
                    onClick={() => setColorInput(swatch)}
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: '50%',
                      background: swatch,
                      border: colorInput === swatch ? '3px solid #fff' : '2px solid transparent',
                      boxShadow: colorInput === swatch ? '0 0 0 2px var(--bg-deep), 0 0 0 4px var(--gold)' : 'none',
                    }}
                  />
                ))}
              </div>
            </div>

            {joinError && <p style={{ margin: 0, color: 'var(--crimson)', fontSize: '0.86rem' }}>{joinError}</p>}

            <button type="submit" id="join-game-submit-btn" className="btn btn-gold btn-lg" disabled={joining}>
              <Zap size={18} /> {joining ? 'Joining...' : 'Join Game'}
            </button>
          </form>
        </main>
      </div>
    );
  }

  const joinUrl = buildRouteUrl(`/room/${code}`);
  const controllingPlayer = room.controllingPlayerId ? room.players[room.controllingPlayerId] : null;
  const isMyTurnToPick = room.controllingPlayerId === playerId;
  const activeBuzzPlayer = room.activeBuzzerPlayerId ? room.players[room.activeBuzzerPlayerId] : null;
  const alreadyAttempted = Boolean(room.activeClue?.attemptedPlayerIds.includes(playerId));
  const isMyDailyDouble =
    room.phase === 'daily_double_wager' && room.activeClue?.dailyDoublePlayerId === playerId;
  const playableClues = room.board.categories.flatMap((c) =>
    c.clues.filter((cl) => Boolean(cl.clue.trim()))
  );
  const allBoardCluesDone =
    playableClues.length > 0 && playableClues.every((cl) => Boolean(room.usedClueIds[cl.id]));
  const boardHasFinal = hasFinalJeopardy(room.board);

  return (
    <div className="room-shell">
      {/* CLEAN, SINGLE-ROW MOBILE TOPBAR */}
      <header className="room-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0 }}>
          <span className="player-swatch" style={{ background: me.color }} />
          <strong style={{ fontSize: '0.94rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {me.name}
          </strong>
          {isHost && (
            <span
              title="Game Host (Playing)"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.2rem',
                fontSize: '0.66rem',
                fontWeight: 800,
                letterSpacing: '0.06em',
                textTransform: 'uppercase',
                padding: '2px 6px',
                borderRadius: 4,
                background: 'var(--gold-soft)',
                color: 'var(--gold)',
              }}
            >
              <Crown size={11} /> Host
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <span className="room-code-badge">{code}</span>

          {isHost ? (
            <>
              <button
                type="button"
                id="room-cast-btn"
                className={`btn btn-sm ${room.tvConnected ? 'btn-emerald' : 'btn-gold'}`}
                onClick={() => setShowCastModal(true)}
                title={room.tvConnected ? 'TV Connected' : 'Cast Board to TV'}
              >
                {room.tvConnected ? <Tv size={15} /> : <Cast size={15} />}
                <span className="hide-xs">{room.tvConnected ? 'TV Live' : 'Cast'}</span>
              </button>

              <button
                type="button"
                id="room-host-menu-btn"
                className="btn btn-ghost btn-icon"
                style={{ width: 34, height: 34 }}
                onClick={() => setShowHostMenu(true)}
                aria-label="Game controls"
              >
                <MoreHorizontal size={18} />
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              style={{ width: 34, height: 34 }}
              title="Leave Room"
              aria-label="Leave Room"
              onClick={async () => {
                await leaveRoom(code, playerId);
                onNavigate('/');
              }}
            >
              <LogOut size={16} />
            </button>
          )}
        </div>
      </header>

      {/* COMPACT SCORE & MODE STRIP */}
      {room.phase !== 'lobby' && (
        <div className="room-score-strip">
          <div>
            <div style={{ fontSize: '0.68rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)' }}>
              Your Score
            </div>
            <div
              style={{
                fontFamily: 'var(--font-display)',
                fontSize: '1.85rem',
                fontWeight: 800,
                lineHeight: 1.05,
                color: me.score < 0 ? 'var(--crimson)' : '#fff',
              }}
            >
              {formatScore(me.score)}
            </div>
          </div>

          <div style={{ textAlign: 'right' }}>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                fontSize: '0.72rem',
                fontWeight: 700,
                color: room.tvConnected ? 'var(--emerald-bright)' : 'var(--text-muted)',
              }}
            >
              {room.tvConnected ? <Tv size={13} /> : <Smartphone size={13} />}
              {room.tvConnected ? 'Board on TV' : 'Mobile Mode'}
            </div>
            <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--gold-bright)', marginTop: 2 }}>
              {room.phase === 'board'
                ? isMyTurnToPick
                  ? 'Your Turn to Pick'
                  : `${controllingPlayer?.name || 'Player'}'s Turn`
                : room.phase === 'clue' && room.activeClue
                  ? `${room.activeClue.categoryTitle} · $${room.activeClue.value}`
                  : room.phase.replace(/_/g, ' ').toUpperCase()}
            </div>
          </div>
        </div>
      )}

      {/* MAIN PHASE STAGE */}
      <main className="room-main">
        {/* ==================== LOBBY PHASE ==================== */}
        {room.phase === 'lobby' && (
          <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div className="panel" style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <div>
                <div className="hero-kicker" style={{ marginBottom: '0.2rem' }}>{room.board.title}</div>
                <div
                  style={{
                    fontFamily: 'var(--font-display)',
                    fontSize: '3.2rem',
                    fontWeight: 800,
                    letterSpacing: '0.2em',
                    color: 'var(--gold)',
                    lineHeight: 1,
                  }}
                >
                  {code}
                </div>
                <p style={{ margin: '0.35rem 0 0', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                  Share this code or cast to a TV for a scannable QR code
                </p>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.55rem' }}>
                <button type="button" className="btn btn-sm" onClick={handleCopyInvite}>
                  <Copy size={14} /> {copiedCode ? 'Link Copied!' : 'Copy Invite'}
                </button>
                <button type="button" className="btn btn-sm" onClick={() => setShowQrSheet(true)}>
                  <QrCode size={14} /> Show QR
                </button>
              </div>

              {/* TV Cast Status Bar (Host only) */}
              {isHost && (
                <button
                  type="button"
                  id="lobby-cast-tv-btn"
                  className={`btn ${room.tvConnected ? 'btn-emerald' : ''}`}
                  style={{ width: '100%' }}
                  onClick={() => setShowCastModal(true)}
                >
                  {room.tvConnected ? <Tv size={17} /> : <Cast size={17} />}
                  {room.tvConnected ? 'TV Connected — QR Code Live on TV!' : 'Cast Game Board to a TV (Optional)'}
                </button>
              )}
            </div>

            {/* Inline Quick Name Edit for Auto-Joined Host */}
            {editingProfile ? (
              <form onSubmit={handleSaveProfile} className="panel" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                <div className="field">
                  <label htmlFor="edit-my-name">Your Display Name</label>
                  <input
                    id="edit-my-name"
                    type="text"
                    className="input"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    maxLength={18}
                    autoFocus
                  />
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  {PLAYER_COLORS.map((sw) => (
                    <button
                      key={sw}
                      type="button"
                      onClick={() => setColorInput(sw)}
                      style={{
                        width: 30,
                        height: 30,
                        borderRadius: '50%',
                        background: sw,
                        border: colorInput === sw ? '3px solid #fff' : 'none',
                      }}
                    />
                  ))}
                </div>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button type="submit" className="btn btn-gold btn-sm" style={{ flex: 1 }}>Save</button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditingProfile(false)}>Cancel</button>
                </div>
              </form>
            ) : null}

            {/* Joined Players */}
            <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '1.25rem', margin: 0, textTransform: 'uppercase' }}>
                  Players Ready ({players.length})
                </h2>
                {!editingProfile && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setNameInput(me.name);
                      setColorInput(me.color);
                      setEditingProfile(true);
                    }}
                  >
                    Edit Name
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                {players.map((p) => (
                  <span
                    key={p.id}
                    className="status-chip"
                    style={{
                      color: 'var(--text-primary)',
                      padding: '0.4rem 0.75rem',
                      fontSize: '0.86rem',
                    }}
                  >
                    <span className="player-swatch" style={{ background: p.color }} />
                    {p.name}
                    {p.id === room.hostPlayerId && (
                      <Crown size={12} color="var(--gold)" />
                    )}
                  </span>
                ))}
              </div>
            </div>

            {isHost ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                <button
                  type="button"
                  id="room-start-game-btn"
                  className="btn btn-gold btn-lg"
                  style={{ width: '100%' }}
                  onClick={() => {
                    soundEngine.unlock();
                    startGame(code);
                  }}
                >
                  <Play size={18} /> Start Game
                </button>
                <p style={{ margin: 0, textAlign: 'center', fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                  Randomizes first turn &amp; Daily Double squares automatically
                </p>
              </div>
            ) : (
              <p style={{ textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.9rem', margin: '0.25rem 0 0' }}>
                You&apos;re in! Waiting for the Host to start the game...
              </p>
            )}
          </div>
        )}

        {/* ==================== BOARD PICKING PHASE ==================== */}
        {room.phase === 'board' && (
          <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            {room.firstPickerNotice && (
              <div
                style={{
                  padding: '0.7rem 0.95rem',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--gold-soft)',
                  border: '1px solid var(--border-gold)',
                  color: 'var(--gold-bright)',
                  textAlign: 'center',
                  fontSize: '0.88rem',
                  fontWeight: 700,
                }}
              >
                {room.firstPickerNotice}
              </div>
            )}

            {allBoardCluesDone ? (
              <div className="panel" style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
                <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '1.9rem', margin: 0, color: 'var(--gold)' }}>
                  BOARD COMPLETE!
                </h2>
                <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                  {boardHasFinal
                    ? 'Every square has been played. Time for Final Jeopardy!'
                    : 'Every square has been played!'}
                </p>
                {isHost && (
                  <button
                    type="button"
                    className="btn btn-gold btn-lg"
                    onClick={() =>
                      boardHasFinal
                        ? startFinalJeopardy(code)
                        : advanceFinalPhase(code, 'finished')
                    }
                  >
                    {boardHasFinal ? (
                      <>
                        <Flag size={17} /> Start Final Jeopardy
                      </>
                    ) : (
                      <>
                        <Trophy size={17} /> Crown Champion!
                      </>
                    )}
                  </button>
                )}
              </div>
            ) : isMyTurnToPick ? (
              /* SIMPLIFIED MOBILE BOARD PICKER FOR THE CONTROLLING PLAYER */
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
                <div style={{ textAlign: 'center' }}>
                  <div className="hero-kicker" style={{ marginBottom: '0.1rem' }}>Your Turn</div>
                  <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '1.65rem', margin: 0, textTransform: 'uppercase' }}>
                    Pick a Category &amp; Value
                  </h2>
                </div>

                {room.board.categories.map((cat, catIdx) => {
                  const hasRemaining = cat.clues.some(
                    (cl) => Boolean(cl.clue.trim()) && !room.usedClueIds[cl.id]
                  );
                  return (
                    <div key={cat.id} className="mobile-cat-card" style={{ opacity: hasRemaining ? 1 : 0.45 }}>
                      <div className="mobile-cat-title">{cat.title}</div>
                      <div className="mobile-cat-values">
                        {cat.clues.map((clue, clueIdx) => {
                          const used = Boolean(room.usedClueIds[clue.id]) || !clue.clue.trim();
                          return (
                            <button
                              key={clue.id}
                              type="button"
                              id={`pick-clue-${catIdx}-${clueIdx}`}
                              className={`mobile-val-btn ${used ? 'used' : ''}`}
                              disabled={used}
                              onClick={() => {
                                triggerHaptic(25);
                                selectClue(code, catIdx, clueIdx, playerId);
                              }}
                            >
                              {used ? '—' : `$${clue.value}`}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              /* WAITING SCREEN FOR OTHER PLAYERS WHILE CONTROLLING PLAYER PICKS */
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
                <div className="panel" style={{ textAlign: 'center', padding: '1.75rem 1.25rem' }}>
                  <div className="hero-kicker" style={{ marginBottom: '0.25rem' }}>
                    {room.tvConnected ? 'Watch the TV Board' : 'Choosing Next Clue'}
                  </div>
                  <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '1.9rem', margin: '0 0 0.45rem', textTransform: 'uppercase' }}>
                    {controllingPlayer ? `${controllingPlayer.name} is picking...` : 'Picking next clue...'}
                  </h2>
                  <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
                    Get your thumb ready — once they tap a square, your buzzer will appear!
                  </p>
                </div>

                {/* Live Standings */}
                <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)' }}>
                    Standings
                  </div>
                  {rankedPlayers.map((p, idx) => (
                    <div key={p.id} className="host-player-row">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <span style={{ color: 'var(--gold)', fontWeight: 800, fontSize: '0.82rem', width: 20 }}>
                          #{idx + 1}
                        </span>
                        <span className="player-swatch" style={{ background: p.color }} />
                        <strong style={{ fontSize: '0.9rem' }}>{p.name}</strong>
                      </div>
                      <strong
                        style={{
                          fontFamily: 'var(--font-display)',
                          fontSize: '1.25rem',
                          color: p.score < 0 ? 'var(--crimson)' : 'var(--gold)',
                        }}
                      >
                        {formatScore(p.score)}
                      </strong>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ==================== DAILY DOUBLE WAGER PHASE ==================== */}
        {room.phase === 'daily_double_wager' && room.activeClue && (
          <div style={{ width: '100%' }}>
            {isMyDailyDouble ? (
              <form onSubmit={handleDdSubmit} className="panel" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div style={{ textAlign: 'center' }}>
                  <div className="hero-kicker" style={{ marginBottom: '0.2rem' }}>{room.activeClue.categoryTitle}</div>
                  <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '2.5rem', margin: 0, color: 'var(--gold)' }}>
                    DAILY DOUBLE!
                  </h2>
                  <p style={{ margin: '0.35rem 0 0', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                    Wager $5 up to ${maxDailyDoubleWager.toLocaleString()}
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

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.45rem' }}>
                  {[200, Math.round(maxDailyDoubleWager / 2), maxDailyDoubleWager].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setDdWagerInput(String(preset))}
                    >
                      {preset === maxDailyDoubleWager ? 'True DD' : `$${preset}`}
                    </button>
                  ))}
                </div>

                <button type="submit" id="submit-dd-wager-btn" className="btn btn-gold btn-lg">
                  Lock In Wager
                </button>
              </form>
            ) : (
              <div className="panel" style={{ textAlign: 'center', padding: '2rem 1.25rem' }}>
                <div className="hero-kicker">{room.activeClue.categoryTitle}</div>
                <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '2.4rem', margin: '0.25rem 0', color: 'var(--gold)' }}>
                  DAILY DOUBLE!
                </h2>
                <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
                  {room.activeClue.dailyDoublePlayerId && room.players[room.activeClue.dailyDoublePlayerId]
                    ? `${room.players[room.activeClue.dailyDoublePlayerId].name} is placing a wager...`
                    : 'Waiting for Daily Double wager...'}
                </p>
              </div>
            )}
          </div>
        )}

        {/* ==================== ACTIVE CLUE / BUZZER / ANSWER / STEAL PHASE ==================== */}
        {room.phase === 'clue' && room.activeClue && (
          <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1rem' }}>
            {/* Show Clue on Phone ONLY when NO TV is connected (Mobile-Only Mode)! */}
            {!room.tvConnected ? (
              <div className="mobile-clue-card">
                <div className="mobile-clue-eyebrow">
                  {room.activeClue.categoryTitle} &middot;{' '}
                  {room.activeClue.isDailyDouble ? 'DAILY DOUBLE — ' : ''}$
                  {room.activeClue.value.toLocaleString()}
                </div>
                {room.activeClue.imageUrl && (
                  <img
                    src={room.activeClue.imageUrl}
                    alt="Clue visual"
                    style={{ maxHeight: 160, maxWidth: '100%', borderRadius: 8, marginBottom: '0.65rem' }}
                  />
                )}
                <p className="mobile-clue-text">{room.activeClue.clue}</p>
              </div>
            ) : (
              <div
                style={{
                  width: '100%',
                  textAlign: 'center',
                  padding: '0.65rem 1rem',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--surface-1)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: '0.84rem',
                  color: 'var(--text-secondary)',
                }}
              >
                Clue is live on the TV &mdash;{' '}
                <strong style={{ color: 'var(--gold)' }}>
                  {room.activeClue.categoryTitle} · ${room.activeClue.value.toLocaleString()}
                </strong>
              </div>
            )}

            {/* Steal / Wrong Attempt Notice */}
            {room.activeClue.lastAttempt && !room.activeClue.lastAttempt.correct && room.buzzerState !== 'revealed' && (
              <div
                style={{
                  width: '100%',
                  padding: '0.7rem 0.9rem',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--crimson-soft)',
                  border: '1px solid hsla(354, 76%, 54%, 0.4)',
                  fontSize: '0.84rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.6rem',
                  flexWrap: 'wrap',
                }}
              >
                <span>
                  <strong>{room.activeClue.lastAttempt.playerName}</strong> answered &ldquo;
                  {room.activeClue.lastAttempt.text}&rdquo; &mdash; Wrong! <strong>Open for a steal!</strong>
                </span>
                {isHost && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => overrideClueWinner(code, room.activeClue!.lastAttempt!.playerId)}
                  >
                    Accept {room.activeClue.lastAttempt.playerName}&apos;s Answer
                  </button>
                )}
              </div>
            )}

            {/* SUB-STATE: ANSWERING (TEXT BOX FOR BUZZED-IN PLAYER, WAITING FOR OTHERS) */}
            {room.buzzerState === 'answering' ? (
              isAnsweringPlayer ? (
                <form
                  onSubmit={handleSubmitAnswer}
                  className="panel"
                  style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: 'var(--emerald-bright)', fontWeight: 800, fontSize: '0.92rem', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                      {room.activeClue.isDailyDouble ? 'Your Daily Double!' : "You're Up! Type Your Answer"}
                    </span>
                    <span
                      style={{
                        fontFamily: 'var(--font-display)',
                        fontSize: '1.5rem',
                        fontWeight: 800,
                        color: answerTimeLeftMs <= 5000 ? 'var(--crimson)' : 'var(--gold)',
                      }}
                    >
                      {Math.ceil(answerTimeLeftMs / 1000)}s
                    </span>
                  </div>

                  {/* Countdown Bar */}
                  <div style={{ height: 6, borderRadius: 999, background: 'hsl(224, 52%, 9%)', overflow: 'hidden' }}>
                    <div
                      style={{
                        height: '100%',
                        width: `${Math.min(100, (answerTimeLeftMs / (room.activeClue.isDailyDouble ? 22000 : 16000)) * 100)}%`,
                        background: answerTimeLeftMs <= 5000 ? 'var(--crimson)' : 'var(--emerald-bright)',
                        transition: 'width 0.12s linear',
                      }}
                    />
                  </div>

                  {room.activeClue.requiredAnswerCount && room.activeClue.requiredAnswerCount >= 2 && (
                    <div
                      style={{
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        color: 'var(--gold-bright)',
                        padding: '0.4rem 0.65rem',
                        borderRadius: 6,
                        background: 'var(--gold-soft)',
                        border: '1px solid var(--border-gold)',
                      }}
                    >
                      Requires at least {room.activeClue.requiredAnswerCount} answers &mdash; separate
                      with commas
                    </div>
                  )}

                  <input
                    id="typed-answer-input"
                    type="text"
                    className="input"
                    style={{ fontSize: '1.08rem', padding: '0.85rem 1rem' }}
                    placeholder={
                      room.activeClue.requiredAnswerCount && room.activeClue.requiredAnswerCount >= 2
                        ? `Type ${room.activeClue.requiredAnswerCount} answers separated by commas...`
                        : 'Type your answer (e.g. Tokyo)...'
                    }
                    value={answerText}
                    onChange={(e) => setAnswerText(e.target.value)}
                    autoFocus
                    autoComplete="off"
                  />

                  <button
                    type="submit"
                    id="submit-typed-answer-btn"
                    className="btn btn-gold btn-lg"
                    disabled={submittingAnswer || !answerText.trim()}
                  >
                    <Send size={17} /> {submittingAnswer ? 'Checking...' : 'Submit Answer'}
                  </button>
                </form>
              ) : (
                <div className="panel" style={{ width: '100%', textAlign: 'center', padding: '1.75rem 1.25rem' }}>
                  <div style={{ fontSize: '0.78rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--emerald-bright)' }}>
                    Buzzed In First
                  </div>
                  <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '2.1rem', margin: '0.25rem 0 0.45rem' }}>
                    {activeBuzzPlayer?.name ||
                      (room.activeClue.dailyDoublePlayerId
                        ? room.players[room.activeClue.dailyDoublePlayerId]?.name
                        : 'Player')}{' '}
                    is answering...
                  </h2>
                  <div style={{ fontFamily: 'var(--font-display)', fontSize: '1.5rem', color: 'var(--gold)' }}>
                    {Math.ceil(answerTimeLeftMs / 1000)}s left
                  </div>
                </div>
              )
            ) : room.buzzerState === 'revealed' || room.activeClue.answerRevealed ? (
              /* SUB-STATE: REVEALED ANSWER */
              (() => {
                const clueAttempts =
                  room.activeClue.attempts && room.activeClue.attempts.length > 0
                    ? room.activeClue.attempts
                    : room.activeClue.lastAttempt
                      ? [room.activeClue.lastAttempt]
                      : [];
                const attemptedIds = new Set(clueAttempts.map((a) => a.playerId));
                const otherPlayers = players.filter((p) => !attemptedIds.has(p.id));

                return (
                  <div className="panel" style={{ width: '100%', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
                    {room.activeClue.lastAttempt?.correct ? (
                      <div style={{ color: 'var(--emerald-bright)', fontWeight: 800, fontSize: '1.05rem' }}>
                        {room.activeClue.lastAttempt.playerName} got it right! (+$
                        {room.activeClue.lastAttempt.value.toLocaleString()})
                      </div>
                    ) : clueAttempts.length > 0 ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                        <div style={{ color: 'var(--crimson)', fontWeight: 700, fontSize: '0.9rem' }}>
                          No automatic match
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                          {clueAttempts.map((att, idx) => (
                            <div key={`${att.playerId}-${att.at}`}>
                              <strong style={{ color: 'var(--text-primary)' }}>
                                #{idx + 1} {att.playerName}:
                              </strong>{' '}
                              &ldquo;{att.text}&rdquo;
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div style={{ color: 'var(--text-secondary)', fontWeight: 700, fontSize: '0.92rem' }}>
                        Time&apos;s up — nobody buzzed in
                      </div>
                    )}

                    <div className="host-answer-box" style={{ textAlign: 'center' }}>
                      <div className="host-answer-label">Correct Answer</div>
                      <div className="host-answer-text">{room.activeClue.answer}</div>
                    </div>

                    {isHost && !room.activeClue.lastAttempt?.correct && players.length > 0 && (
                      <div
                        style={{
                          padding: '0.75rem',
                          borderRadius: 'var(--radius-sm)',
                          background: 'hsl(224, 52%, 9%)',
                          border: '1px solid var(--border-subtle)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.5rem',
                          textAlign: 'left',
                        }}
                      >
                        <div style={{ fontSize: '0.74rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--gold)' }}>
                          Host Override &mdash; Award Question To:
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                          {clueAttempts.map((att, idx) => {
                            const pObj = room.players[att.playerId];
                            if (!pObj) return null;
                            return (
                              <button
                                key={`${att.playerId}-${att.at}`}
                                type="button"
                                className="btn btn-sm"
                                style={{
                                  width: '100%',
                                  justifyContent: 'space-between',
                                  textAlign: 'left',
                                  padding: '0.48rem 0.7rem',
                                }}
                                onClick={() => overrideClueWinner(code, att.playerId)}
                              >
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', minWidth: 0 }}>
                                  <span style={{ color: 'var(--gold)', fontWeight: 800 }}>#{idx + 1}</span>
                                  <span className="player-swatch" style={{ background: pObj.color }} />
                                  <strong style={{ whiteSpace: 'nowrap' }}>{pObj.name}</strong>
                                  <span
                                    style={{
                                      color: 'var(--text-muted)',
                                      fontSize: '0.76rem',
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      whiteSpace: 'nowrap',
                                    }}
                                  >
                                    &ldquo;{att.text}&rdquo;
                                  </span>
                                </span>
                                <span style={{ color: 'var(--emerald-bright)', fontWeight: 800, fontSize: '0.76rem', flexShrink: 0 }}>
                                  Award
                                </span>
                              </button>
                            );
                          })}

                          {otherPlayers.length > 0 && (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginTop: clueAttempts.length > 0 ? '0.15rem' : 0 }}>
                              {otherPlayers.map((p) => (
                                <button
                                  key={p.id}
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  style={{ padding: '0.35rem 0.65rem', fontSize: '0.78rem' }}
                                  onClick={() => overrideClueWinner(code, p.id)}
                                >
                                  <span className="player-swatch" style={{ background: p.color }} />
                                  Award {p.name}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        {clueAttempts.length >= 2 && (
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                            Awarding an earlier guess automatically refunds misses after them.
                          </div>
                        )}
                      </div>
                    )}

                    {(isHost || room.controllingPlayerId === playerId) && (
                      <button
                        type="button"
                        id="room-next-clue-btn"
                        className="btn btn-gold btn-lg"
                        onClick={() => closeClueToBoard(code, true)}
                      >
                        Next Clue <ArrowRight size={17} />
                      </button>
                    )}
                  </div>
                );
              })()
            ) : (
              /* SUB-STATE: READING BEAT -> OPEN BUZZER DOME (OR STEAL!) */
              <>
                <button
                  type="button"
                  id="player-buzzer-btn"
                  className={`buzzer-dome ${
                    lockoutActive
                      ? 'penalized'
                      : alreadyAttempted
                        ? 'locked'
                        : isBuzzerLiveNow
                          ? 'open'
                          : 'locked'
                  }`}
                  onPointerDown={handleBuzzPointerDown}
                >
                  {alreadyAttempted ? (
                    <>
                      <Lock size={28} style={{ opacity: 0.65 }} />
                      <span className="buzzer-dome-label">TRIED</span>
                      <span className="buzzer-dome-sub">Waiting for steal</span>
                    </>
                  ) : lockoutActive ? (
                    <>
                      <span className="buzzer-dome-label">TOO EARLY</span>
                      <span className="buzzer-dome-sub">250ms penalty!</span>
                    </>
                  ) : isBuzzerLiveNow ? (
                    <>
                      <Zap size={34} />
                      <span className="buzzer-dome-label">
                        {room.activeClue.attemptedPlayerIds.length > 0 ? 'STEAL!' : 'BUZZ IN!'}
                      </span>
                      <span className="buzzer-dome-sub">TAP NOW</span>
                    </>
                  ) : (
                    <>
                      <Lock size={26} style={{ opacity: 0.65 }} />
                      <span className="buzzer-dome-label">GET READY</span>
                      <span className="buzzer-dome-sub">Wait for gold...</span>
                    </>
                  )}
                </button>

                {isHost && isBuzzerLiveNow && (
                  <button
                    type="button"
                    id="room-skip-clue-btn"
                    className="btn btn-ghost btn-sm"
                    onClick={() => skipAndRevealClue(code)}
                  >
                    <SkipForward size={14} /> Nobody knows — Reveal Answer
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {/* ==================== FINAL JEOPARDY: WAGER ==================== */}
        {room.phase === 'final_wager' && (
          <form onSubmit={handleFinalWagerSubmit} className="panel" style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={{ textAlign: 'center' }}>
              <div className="hero-kicker" style={{ marginBottom: '0.2rem' }}>Final Jeopardy Category</div>
              <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '2rem', margin: 0, color: 'var(--gold)' }}>
                {room.board.finalJeopardy.category}
              </h2>
            </div>

            {me.finalWager !== null && me.finalWager !== undefined ? (
              <div style={{ textAlign: 'center', padding: '0.75rem 0', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.65rem' }}>
                <CheckCircle2 size={40} color="var(--emerald-bright)" />
                <p style={{ fontWeight: 700, margin: 0 }}>
                  Secret Wager Locked: ${me.finalWager.toLocaleString()}
                </p>
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.86rem', margin: 0 }}>
                  Waiting for everyone else to lock in their wager...
                </p>
                {isHost && (
                  <button
                    type="button"
                    className="btn btn-gold btn-sm"
                    onClick={() => advanceFinalPhase(code, 'final_clue')}
                  >
                    Reveal Final Clue Now
                  </button>
                )}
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
                  Lock In Secret Wager
                </button>
              </>
            )}
          </form>
        )}

        {/* ==================== FINAL JEOPARDY: CLUE ==================== */}
        {room.phase === 'final_clue' && (
          <form onSubmit={handleFinalAnswerSubmit} className="panel" style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="hero-kicker" style={{ margin: 0 }}>Final Jeopardy</span>
              <span
                style={{
                  fontFamily: 'var(--font-display)',
                  fontSize: '1.55rem',
                  fontWeight: 800,
                  color: finalTimeLeftSec <= 5 ? 'var(--crimson)' : 'var(--gold)',
                }}
              >
                {finalTimeLeftSec}s
              </span>
            </div>

            {!room.tvConnected && (
              <p style={{ fontFamily: 'var(--font-clue)', fontSize: '1.05rem', lineHeight: 1.5, margin: 0 }}>
                {room.board.finalJeopardy.clue}
              </p>
            )}

            {me.finalAnswer ? (
              <div style={{ textAlign: 'center', padding: '0.5rem 0', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.65rem' }}>
                <CheckCircle2 size={36} color="var(--emerald-bright)" />
                <p style={{ fontWeight: 700, margin: 0 }}>Locked In: &ldquo;{me.finalAnswer}&rdquo;</p>
                {isHost && (
                  <button
                    type="button"
                    className="btn btn-gold"
                    onClick={() => advanceFinalPhase(code, 'final_review')}
                  >
                    Grade &amp; Reveal Final Results
                  </button>
                )}
              </div>
            ) : (
              <>
                <input
                  id="final-answer-input"
                  type="text"
                  className="input"
                  placeholder="Type your final response..."
                  value={finalAnswerInput}
                  onChange={(e) => setFinalAnswerInput(e.target.value)}
                  autoFocus
                />
                <button type="submit" id="submit-final-answer-btn" className="btn btn-gold btn-lg">
                  <Send size={17} /> Submit Final Response
                </button>
              </>
            )}
          </form>
        )}

        {/* ==================== FINAL JEOPARDY: REVIEW ==================== */}
        {room.phase === 'final_review' && (
          <div className="panel" style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <div className="host-answer-box" style={{ textAlign: 'center' }}>
              <div className="host-answer-label">Final Jeopardy Correct Answer</div>
              <div className="host-answer-text">{room.board.finalJeopardy.answer}</div>
            </div>

            {players.map((p) => (
              <div key={p.id} className="host-player-row" style={{ flexWrap: 'wrap' }}>
                <div>
                  <strong>{p.name}</strong> &middot; Wager ${(p.finalWager || 0).toLocaleString()}
                  <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                    &ldquo;{p.finalAnswer || 'No response'}&rdquo; &mdash;{' '}
                    <strong style={{ color: p.finalJudged === 'correct' ? 'var(--emerald-bright)' : 'var(--crimson)' }}>
                      {p.finalJudged === 'correct' ? 'Correct' : 'Incorrect'}
                    </strong>
                  </div>
                </div>
                {isHost && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => toggleFinalPlayerJudgment(code, p.id)}
                  >
                    Flip
                  </button>
                )}
              </div>
            ))}

            {isHost && (
              <button
                type="button"
                className="btn btn-gold btn-lg"
                onClick={() => advanceFinalPhase(code, 'finished')}
              >
                <Trophy size={17} /> Crown Champion!
              </button>
            )}
          </div>
        )}

        {/* ==================== FINISHED ==================== */}
        {room.phase === 'finished' && (
          <div className="panel" style={{ width: '100%', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.85rem', padding: '2rem 1.25rem' }}>
            <Trophy size={56} color="var(--gold)" />
            <div className="hero-kicker" style={{ margin: 0 }}>Champion</div>
            <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '2.4rem', margin: 0 }}>
              {rankedPlayers[0]?.name || 'Game Complete'}
            </h2>
            {rankedPlayers[0] && (
              <div style={{ fontFamily: 'var(--font-display)', fontSize: '2rem', color: 'var(--gold)' }}>
                {formatScore(rankedPlayers[0].score)}
              </div>
            )}
            <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '0.45rem', marginTop: '0.5rem' }}>
              {rankedPlayers.map((p, idx) => (
                <div key={p.id} className="host-player-row">
                  <span>
                    <strong>#{idx + 1}</strong> {p.name}
                  </span>
                  <strong style={{ color: 'var(--gold)' }}>{formatScore(p.score)}</strong>
                </div>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-gold"
              style={{ marginTop: '0.5rem' }}
              onClick={async () => {
                if (isHost) {
                  stopGoogleCastSession();
                  await deleteRoom(code);
                } else {
                  await leaveRoom(code, playerId);
                }
                onNavigate('/');
              }}
            >
              {isHost && room.tvConnected ? 'Close TV Cast & Return Home' : 'Back to Home'}
            </button>
          </div>
        )}
      </main>

      {/* CAST TO TV MODAL */}
      {showCastModal && (
        <CastModal
          roomCode={code}
          tvConnected={room.tvConnected}
          onClose={() => setShowCastModal(false)}
        />
      )}

      {/* QUICK QR SHARE SHEET */}
      {showQrSheet && (
        <div className="modal-backdrop" onClick={() => setShowQrSheet(false)}>
          <div
            className="modal-card"
            style={{ maxWidth: 360, textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.9rem' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header" style={{ width: '100%', marginBottom: 0 }}>
              <h3>Join Room {code}</h3>
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setShowQrSheet(false)}>
                <X size={18} />
              </button>
            </div>
            <QRCodeCard url={joinUrl} size={210} caption="Scan to Join Game" />
          </div>
        </div>
      )}

      {/* COMPACT HOST CONTROLS DRAWER (ZERO SPOILERS — NO ANSWERS SHOWN!) */}
      {showHostMenu && isHost && (
        <div className="modal-backdrop" onClick={() => setShowHostMenu(false)}>
          <div className="modal-card" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Host Controls</h3>
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setShowHostMenu(false)}>
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setShowHostMenu(false);
                  setShowCastModal(true);
                }}
              >
                <Cast size={16} /> Cast / TV Display Settings
              </button>

              {room.tvConnected && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    toggleTvQr(code);
                    setShowHostMenu(false);
                  }}
                >
                  <QrCode size={16} /> {room.showQrOnTv ? 'Hide QR Overlay on TV' : 'Show QR Overlay on TV'}
                </button>
              )}

              {room.phase === 'board' && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    if (boardHasFinal) {
                      startFinalJeopardy(code);
                    } else {
                      advanceFinalPhase(code, 'finished');
                    }
                    setShowHostMenu(false);
                  }}
                >
                  {boardHasFinal ? (
                    <>
                      <Flag size={16} /> Jump to Final Jeopardy
                    </>
                  ) : (
                    <>
                      <Trophy size={16} /> End Game &amp; Crown Champion
                    </>
                  )}
                </button>
              )}

              {/* Score Adjust & Manage Players */}
              <div style={{ marginTop: '0.5rem', borderTop: '1px solid var(--border-subtle)', paddingTop: '0.75rem' }}>
                <div style={{ fontSize: '0.74rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
                  Players &amp; Scores
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                  {players.map((p) => (
                    <div key={p.id} className="host-player-row">
                      <div style={{ minWidth: 0 }}>
                        <strong style={{ fontSize: '0.88rem' }}>{p.name}</strong>
                        <div style={{ fontSize: '0.8rem', color: 'var(--gold)' }}>{formatScore(p.score)}</div>
                      </div>
                      <div style={{ display: 'flex', gap: '0.25rem' }}>
                        <button type="button" className="btn btn-ghost btn-sm" style={{ padding: '0.25rem 0.45rem' }} onClick={() => adjustPlayerScore(code, p.id, 200)}>+200</button>
                        <button type="button" className="btn btn-ghost btn-sm" style={{ padding: '0.25rem 0.45rem' }} onClick={() => adjustPlayerScore(code, p.id, -200)}>-200</button>
                        {p.id !== playerId && (
                          <button type="button" className="btn btn-ghost btn-sm" style={{ padding: '0.25rem 0.4rem', color: 'var(--crimson)' }} onClick={() => removePlayer(code, p.id)}>
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <button
                type="button"
                className="btn btn-ghost"
                style={{ marginTop: '0.5rem' }}
                onClick={async () => {
                  stopGoogleCastSession();
                  await setTvConnected(code, false);
                  await leaveRoom(code, playerId);
                  onNavigate('/');
                }}
              >
                <ArrowLeft size={15} /> {room.tvConnected ? 'Stop TV Cast & Leave Room' : 'Leave Room'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
