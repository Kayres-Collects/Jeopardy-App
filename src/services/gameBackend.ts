import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import type {
  ActiveClueState,
  AnswerAttempt,
  BuzzEntry,
  JeopardyBoard,
  Player,
  RoomState,
  SoundCue,
} from '../types/game';
import { isAnswerCorrect } from './answerMatcher';
import { getFirebaseFirestore, getServerNow } from './firebaseConfig';

const LOCAL_ROOM_PREFIX = 'jeopardy_room_v1_';
const CHANNEL_NAME = 'jeopardy_live_sync_v1';
const ROOM_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export const READING_BEAT_MS = 5000;
export const ANSWER_TIMEOUT_MS = 16000;
export const DD_ANSWER_TIMEOUT_MS = 22000;

let broadcastChannel: BroadcastChannel | null = null;
function getLocalChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  if (!broadcastChannel) {
    broadcastChannel = new BroadcastChannel(CHANNEL_NAME);
  }
  return broadcastChannel;
}

function stripUndefined<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)];
  }
  return code;
}

function makeSoundCue(type: SoundCue['type']): SoundCue {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    type,
    at: getServerNow(),
  };
}

/**
 * Randomly generates hidden Daily Double locations right when the game starts,
 * weighted realistically toward rows 2–5 (just like authentic Jeopardy) so even the
 * playing Host never knows where they are!
 */
function generateRandomDailyDoubles(board: JeopardyBoard): Record<string, boolean> {
  const candidates: { id: string; catIdx: number; weight: number }[] = [];
  board.categories.forEach((cat, catIdx) => {
    cat.clues.forEach((clue, rowIdx) => {
      if (clue.clue.trim() || clue.answer.trim()) {
        // Weight deeper rows more heavily (row 0 = 1, row 1 = 2, row 2 = 4, row 3 = 5, row 4 = 4)
        const weights = [1, 2, 4, 5, 4];
        candidates.push({ id: clue.id, catIdx, weight: weights[rowIdx] ?? 3 });
      }
    });
  });

  if (candidates.length === 0) return {};

  const targetCount = candidates.length >= 20 ? 2 : 1;
  const chosen: Record<string, boolean> = {};
  const usedCats = new Set<number>();

  for (let pick = 0; pick < targetCount; pick++) {
    const pool = candidates.filter((c) => !chosen[c.id] && (usedCats.size < board.categories.length ? !usedCats.has(c.catIdx) : true));
    if (pool.length === 0) break;
    const totalWeight = pool.reduce((sum, c) => sum + c.weight, 0);
    let r = Math.random() * totalWeight;
    let selected = pool[pool.length - 1];
    for (const item of pool) {
      r -= item.weight;
      if (r <= 0) {
        selected = item;
        break;
      }
    }
    chosen[selected.id] = true;
    usedCats.add(selected.catIdx);
  }

  return chosen;
}

function normalizeRoom(raw: RoomState | null): RoomState | null {
  if (!raw) return null;
  return {
    ...raw,
    hostPlayerId: raw.hostPlayerId ?? null,
    tvConnected: Boolean(raw.tvConnected),
    tvHeartbeatAt: raw.tvHeartbeatAt ?? null,
    dailyDoubleClueIds: raw.dailyDoubleClueIds || {},
    usedClueIds: raw.usedClueIds || {},
    buzzQueue: raw.buzzQueue || {},
    players: raw.players || {},
    clueReadingEndsAt: raw.clueReadingEndsAt ?? null,
    answerEndsAt: raw.answerEndsAt ?? null,
    firstPickerNotice: raw.firstPickerNotice ?? null,
    activeClue: raw.activeClue
      ? {
          ...raw.activeClue,
          attemptedPlayerIds: raw.activeClue.attemptedPlayerIds || [],
          attempts: Array.isArray(raw.activeClue.attempts) ? raw.activeClue.attempts : [],
          lastAttempt: raw.activeClue.lastAttempt ?? null,
        }
      : null,
  };
}

function readLocalRoom(roomCode: string): RoomState | null {
  try {
    const raw = localStorage.getItem(LOCAL_ROOM_PREFIX + roomCode.toUpperCase());
    if (!raw) return null;
    return normalizeRoom(JSON.parse(raw) as RoomState);
  } catch {
    return null;
  }
}

const localListeners = new Map<string, Set<(room: RoomState | null) => void>>();

function notifyLocalListeners(roomCode: string, room: RoomState | null): void {
  const listeners = localListeners.get(roomCode.toUpperCase());
  if (!listeners) return;
  listeners.forEach((cb) => cb(room));
}

function writeLocalRoom(room: RoomState): void {
  const code = room.roomCode.toUpperCase();
  localStorage.setItem(LOCAL_ROOM_PREFIX + code, JSON.stringify(room));
  notifyLocalListeners(code, normalizeRoom(room));
  getLocalChannel()?.postMessage({ type: 'room_update', roomCode: code, room });
}

function updateLocalRoom(roomCode: string, updater: (room: RoomState) => RoomState | null): RoomState | null {
  const current = readLocalRoom(roomCode);
  if (!current) return null;
  const next = updater(current);
  if (!next) return current;
  writeLocalRoom(next);
  return next;
}

async function mutateRoom(
  roomCode: string,
  updater: (room: RoomState) => RoomState | null
): Promise<RoomState | null> {
  const code = roomCode.toUpperCase();
  const db = getFirebaseFirestore();
  if (db) {
    const roomRef = doc(db, 'rooms', code);
    let result: RoomState | null = null;
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return;
      const current = normalizeRoom(snap.data() as RoomState)!;
      const next = updater(current);
      if (next) {
        const clean = stripUndefined({ ...next, lastActivityAt: getServerNow() });
        tx.set(roomRef, clean);
        result = clean;
      } else {
        result = current;
      }
    });
    return result;
  }
  return updateLocalRoom(code, (r) => {
    const next = updater(r);
    return next ? { ...next, lastActivityAt: getServerNow() } : null;
  });
}

export async function deleteRoom(roomCode: string): Promise<void> {
  const code = roomCode.trim().toUpperCase();
  if (!code) return;
  const db = getFirebaseFirestore();
  if (db) {
    try {
      await deleteDoc(doc(db, 'rooms', code));
    } catch {
      // ignore if already deleted
    }
    return;
  }
  localStorage.removeItem(LOCAL_ROOM_PREFIX + code);
  notifyLocalListeners(code, null);
  getLocalChannel()?.postMessage({ type: 'room_update', roomCode: code, room: null });
}

/**
 * Background garbage collector: deletes abandoned rooms inactive for >4 hours
 * (or legacy rooms created >12 hours ago) so Firestore stays clean even if everyone
 * closes their browser tabs without clicking Leave.
 */
export async function cleanupStaleRooms(): Promise<void> {
  const db = getFirebaseFirestore();
  if (!db) return;

  const now = getServerNow();
  const inactiveCutoff = now - 4 * 60 * 60 * 1000; // 4 hours inactive
  const legacyCutoff = now - 12 * 60 * 60 * 1000; // 12 hours old

  try {
    const staleSnap = await getDocs(
      query(collection(db, 'rooms'), where('lastActivityAt', '<', inactiveCutoff), limit(20))
    );
    const deletions: Promise<void>[] = [];
    staleSnap.forEach((d) => {
      deletions.push(deleteDoc(d.ref).catch(() => {}));
    });

    const legacySnap = await getDocs(
      query(collection(db, 'rooms'), where('createdAt', '<', legacyCutoff), limit(20))
    );
    legacySnap.forEach((d) => {
      deletions.push(deleteDoc(d.ref).catch(() => {}));
    });

    if (deletions.length > 0) {
      await Promise.all(deletions);
    }
  } catch {
    // non-fatal background cleanup
  }
}

export async function createRoom(
  board: JeopardyBoard,
  hostPlayer: { id: string; name: string; color: string }
): Promise<RoomState> {
  const roomCode = generateRoomCode();
  const now = getServerNow();

  const hostAsPlayer: Player = {
    id: hostPlayer.id,
    name: hostPlayer.name.trim() || 'Host',
    color: hostPlayer.color,
    score: 0,
    connected: true,
    joinedAt: now,
    finalWager: null,
    finalAnswer: null,
    finalJudged: null,
  };

  const initialRoom: RoomState = stripUndefined({
    roomCode,
    createdAt: now,
    lastActivityAt: now,
    hostPlayerId: hostPlayer.id,
    tvConnected: false,
    tvHeartbeatAt: null,
    boardId: board.id,
    board,
    dailyDoubleClueIds: {},
    phase: 'lobby',
    usedClueIds: {},
    activeClue: null,
    buzzerState: 'locked',
    clueReadingEndsAt: null,
    buzzerOpenedAt: null,
    answerEndsAt: null,
    buzzQueue: {},
    activeBuzzerPlayerId: null,
    controllingPlayerId: hostPlayer.id,
    firstPickerNotice: null,
    players: {
      [hostPlayer.id]: hostAsPlayer,
    },
    showQrOnTv: true,
    finalTimerEndsAt: null,
    finalRevealPlayerId: null,
    finalRevealStage: null,
    lastSound: null,
  });

  const db = getFirebaseFirestore();
  if (db) {
    await setDoc(doc(db, 'rooms', roomCode), initialRoom);
    // Fire-and-forget cleanup of old abandoned rooms in Firestore
    cleanupStaleRooms();
  } else {
    writeLocalRoom(initialRoom);
  }
  return initialRoom;
}

export async function setTvConnected(roomCode: string, connected: boolean): Promise<void> {
  const code = roomCode.toUpperCase();
  const now = getServerNow();
  const db = getFirebaseFirestore();
  if (db) {
    try {
      await updateDoc(doc(db, 'rooms', code), {
        tvConnected: connected,
        tvHeartbeatAt: connected ? now : null,
        lastActivityAt: now,
      });
    } catch {
      // ignore if room does not exist
    }
    return;
  }
  updateLocalRoom(code, (r) => ({
    ...r,
    tvConnected: connected,
    tvHeartbeatAt: connected ? now : null,
    lastActivityAt: now,
  }));
}

export async function roomExists(roomCode: string): Promise<boolean> {
  const code = roomCode.trim().toUpperCase();
  if (!code) return false;
  const db = getFirebaseFirestore();
  if (db) {
    const snap = await getDoc(doc(db, 'rooms', code));
    return snap.exists();
  }
  return readLocalRoom(code) !== null;
}

export function subscribeRoom(
  roomCode: string,
  callback: (room: RoomState | null) => void
): () => void {
  const code = roomCode.trim().toUpperCase();
  const db = getFirebaseFirestore();

  if (db) {
    const roomRef = doc(db, 'rooms', code);
    return onSnapshot(
      roomRef,
      (snap) => {
        callback(snap.exists() ? normalizeRoom(snap.data() as RoomState) : null);
      },
      (err) => {
        console.error('Firestore room subscription error:', err);
        callback(null);
      }
    );
  }

  let setForCode = localListeners.get(code);
  if (!setForCode) {
    setForCode = new Set();
    localListeners.set(code, setForCode);
  }
  setForCode.add(callback);

  callback(readLocalRoom(code));

  const ch = getLocalChannel();
  const onMessage = (ev: MessageEvent) => {
    if (ev.data?.type === 'room_update' && ev.data?.roomCode === code) {
      callback(normalizeRoom(ev.data.room as RoomState));
    }
  };
  ch?.addEventListener('message', onMessage);

  const onStorage = (ev: StorageEvent) => {
    if (ev.key === LOCAL_ROOM_PREFIX + code) {
      callback(readLocalRoom(code));
    }
  };
  window.addEventListener('storage', onStorage);

  return () => {
    localListeners.get(code)?.delete(callback);
    ch?.removeEventListener('message', onMessage);
    window.removeEventListener('storage', onStorage);
  };
}

export async function joinRoom(
  roomCode: string,
  playerInfo: { id: string; name: string; color: string }
): Promise<boolean> {
  const code = roomCode.trim().toUpperCase();
  let joined = false;

  await mutateRoom(code, (r) => {
    joined = true;
    const existing = r.players[playerInfo.id];
    const playerData: Player = {
      id: playerInfo.id,
      name: playerInfo.name.trim(),
      color: playerInfo.color,
      score: existing ? existing.score : 0,
      connected: true,
      joinedAt: existing ? existing.joinedAt : getServerNow(),
      finalWager: existing?.finalWager ?? null,
      finalAnswer: existing?.finalAnswer ?? null,
      finalJudged: existing?.finalJudged ?? null,
    };
    return {
      ...r,
      players: {
        ...r.players,
        [playerInfo.id]: playerData,
      },
    };
  });

  return joined;
}

export async function updatePlayerProfile(
  roomCode: string,
  playerId: string,
  name: string,
  color: string
): Promise<void> {
  await mutateRoom(roomCode, (r) => {
    const p = r.players[playerId];
    if (!p) return null;
    return {
      ...r,
      players: {
        ...r.players,
        [playerId]: { ...p, name: name.trim() || p.name, color },
      },
    };
  });
}

/**
 * Removes a player from the room, and deletes the entire room document immediately
 * if no players remain in the room!
 */
export async function removePlayer(roomCode: string, playerId: string): Promise<void> {
  const code = roomCode.toUpperCase();
  const db = getFirebaseFirestore();
  if (db) {
    const roomRef = doc(db, 'rooms', code);
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) return;
      const current = normalizeRoom(snap.data() as RoomState)!;
      const players = { ...current.players };
      delete players[playerId];
      const remainingIds = Object.keys(players);
      if (remainingIds.length === 0) {
        tx.delete(roomRef);
      } else {
        const nextHost =
          current.hostPlayerId === playerId ? remainingIds[0] : current.hostPlayerId;
        const nextControl =
          current.controllingPlayerId === playerId ? remainingIds[0] : current.controllingPlayerId;
        tx.set(
          roomRef,
          stripUndefined({
            ...current,
            players,
            hostPlayerId: nextHost,
            controllingPlayerId: nextControl,
            lastActivityAt: getServerNow(),
          })
        );
      }
    });
    return;
  }

  const current = readLocalRoom(code);
  if (!current) return;
  const players = { ...current.players };
  delete players[playerId];
  const remainingIds = Object.keys(players);
  if (remainingIds.length === 0) {
    await deleteRoom(code);
  } else {
    writeLocalRoom({
      ...current,
      players,
      hostPlayerId: current.hostPlayerId === playerId ? remainingIds[0] : current.hostPlayerId,
      controllingPlayerId:
        current.controllingPlayerId === playerId ? remainingIds[0] : current.controllingPlayerId,
      lastActivityAt: getServerNow(),
    });
  }
}

export async function leaveRoom(roomCode: string, playerId: string): Promise<void> {
  await removePlayer(roomCode, playerId);
}

export async function adjustPlayerScore(roomCode: string, playerId: string, delta: number): Promise<void> {
  await mutateRoom(roomCode, (r) => {
    const p = r.players[playerId];
    if (!p) return null;
    return {
      ...r,
      players: {
        ...r.players,
        [playerId]: { ...p, score: p.score + delta },
      },
    };
  });
}

/**
 * Starts the game:
 * 1. Randomly generates hidden Daily Double locations across the board.
 * 2. Randomly chooses the first player to pick a square from everyone in the lobby!
 */
export async function startGame(roomCode: string): Promise<void> {
  const sound = makeSoundCue('board_start');
  await mutateRoom(roomCode, (r) => {
    const playerList = Object.values(r.players);
    const randomStarter =
      playerList.length > 0
        ? playerList[Math.floor(Math.random() * playerList.length)]
        : null;
    const dailyDoubleClueIds = generateRandomDailyDoubles(r.board);

    return {
      ...r,
      phase: 'board',
      showQrOnTv: false,
      dailyDoubleClueIds,
      controllingPlayerId: randomStarter?.id || null,
      firstPickerNotice: randomStarter ? `${randomStarter.name} was randomly chosen to pick first!` : null,
      lastSound: sound,
    };
  });
}

export async function selectClue(
  roomCode: string,
  categoryIndex: number,
  clueIndex: number,
  selectorPlayerId?: string
): Promise<void> {
  const now = getServerNow();
  await mutateRoom(roomCode, (r) => {
    if (r.phase !== 'board') return null;
    const cat = r.board.categories[categoryIndex];
    const clue = cat?.clues[clueIndex];
    if (!cat || !clue || r.usedClueIds[clue.id]) return null;

    // Enforce turn-based picking (only controlling player or host fallback can pick)
    if (
      selectorPlayerId &&
      r.controllingPlayerId &&
      selectorPlayerId !== r.controllingPlayerId &&
      selectorPlayerId !== r.hostPlayerId
    ) {
      return null;
    }

    const isDD = Boolean(r.dailyDoubleClueIds[clue.id]);
    const ddPlayerId =
      r.controllingPlayerId && r.players[r.controllingPlayerId]
        ? r.controllingPlayerId
        : selectorPlayerId || Object.keys(r.players)[0] || null;

    const activeClue: ActiveClueState = {
      categoryIndex,
      clueIndex,
      clueId: clue.id,
      categoryTitle: cat.title,
      value: clue.value,
      clue: clue.clue,
      answer: clue.answer,
      ...(clue.requiredAnswerCount ? { requiredAnswerCount: clue.requiredAnswerCount } : {}),
      ...(clue.imageUrl ? { imageUrl: clue.imageUrl } : {}),
      isDailyDouble: isDD,
      dailyDoublePlayerId: isDD ? ddPlayerId : null,
      dailyDoubleWager: null,
      answerRevealed: false,
      attemptedPlayerIds: [],
      attempts: [],
      lastAttempt: null,
    };

    return {
      ...r,
      phase: isDD ? 'daily_double_wager' : 'clue',
      firstPickerNotice: null,
      activeClue,
      buzzerState: isDD ? 'locked' : 'reading',
      clueReadingEndsAt: isDD ? null : now + READING_BEAT_MS,
      buzzerOpenedAt: isDD ? null : now + READING_BEAT_MS,
      answerEndsAt: null,
      buzzQueue: {},
      activeBuzzerPlayerId: isDD ? ddPlayerId : null,
      lastSound: makeSoundCue(isDD ? 'daily_double' : 'clue_open'),
    };
  });
}

export async function submitDailyDoubleWager(roomCode: string, wager: number): Promise<void> {
  const cleanWager = Math.max(5, Math.floor(wager));
  const now = getServerNow();
  await mutateRoom(roomCode, (r) => {
    if (!r.activeClue || r.phase !== 'daily_double_wager') return null;
    return {
      ...r,
      phase: 'clue',
      buzzerState: 'answering',
      answerEndsAt: now + DD_ANSWER_TIMEOUT_MS,
      lastSound: makeSoundCue('clue_open'),
      activeClue: {
        ...r.activeClue,
        dailyDoubleWager: cleanWager,
        value: cleanWager,
      },
    };
  });
}

/**
 * Opens buzzers via a server-authoritative Firestore transaction so Host, all player phones,
 * and the TV receive the `buzzerState: 'open'` snapshot simultaneously (zero device clock skew,
 * and no optimistic local head-start for the Host).
 */
export async function openBuzzers(roomCode: string, clueId: string): Promise<void> {
  const now = getServerNow();
  await mutateRoom(roomCode, (r) => {
    if (
      r.phase !== 'clue' ||
      !r.activeClue ||
      r.activeClue.clueId !== clueId ||
      r.activeClue.isDailyDouble ||
      r.buzzerState !== 'reading'
    ) {
      return null;
    }
    return {
      ...r,
      buzzerState: 'open',
      clueReadingEndsAt: null,
      buzzerOpenedAt: now,
      buzzQueue: {},
    };
  });
}

export async function buzzIn(
  roomCode: string,
  playerId: string,
  playerName: string,
  localReactionMs?: number
): Promise<{ accepted: boolean; reactionMs: number }> {
  const now = getServerNow();
  let accepted = false;
  let reactionMs = 0;

  await mutateRoom(roomCode, (r) => {
    if (r.phase !== 'clue' || !r.activeClue || r.activeClue.isDailyDouble) return null;
    const attempted = r.activeClue.attemptedPlayerIds || [];
    if (attempted.includes(playerId)) return null;

    // Strictly require server-synced 'open' state — never allow local clock skew to buzz early!
    if (r.buzzerState !== 'open') return null;

    const openedAt = r.buzzerOpenedAt || now;
    reactionMs =
      typeof localReactionMs === 'number' && Number.isFinite(localReactionMs) && localReactionMs >= 0
        ? Math.round(localReactionMs)
        : Math.max(0, Math.round(now - openedAt));
    const entry: BuzzEntry = r.buzzQueue[playerId] || {
      playerId,
      playerName,
      timestamp: now,
      reactionMs,
    };

    const nextQueue = {
      ...r.buzzQueue,
      [playerId]: entry,
    };

    if (!r.activeBuzzerPlayerId) {
      accepted = true;
      return {
        ...r,
        buzzerState: 'answering',
        activeBuzzerPlayerId: playerId,
        answerEndsAt: now + ANSWER_TIMEOUT_MS,
        buzzQueue: nextQueue,
        lastSound: makeSoundCue('buzz_in'),
      };
    }

    return {
      ...r,
      buzzQueue: nextQueue,
    };
  });

  return { accepted, reactionMs };
}

export async function submitTypedAnswer(
  roomCode: string,
  playerId: string,
  answerText: string
): Promise<{ correct: boolean }> {
  const now = getServerNow();
  let wasCorrect = false;

  await mutateRoom(roomCode, (r) => {
    if (r.phase !== 'clue' || !r.activeClue || r.buzzerState !== 'answering') return null;
    const active = r.activeClue;
    const answeringId = active.isDailyDouble ? active.dailyDoublePlayerId : r.activeBuzzerPlayerId;
    if (!answeringId || answeringId !== playerId || !r.players[playerId]) return null;

    const player = r.players[playerId];
    const trimmed = answerText.trim();
    const correct =
      trimmed.length > 0 && isAnswerCorrect(trimmed, active.answer, active.requiredAnswerCount);
    wasCorrect = correct;

    const delta = correct ? active.value : -active.value;
    const updatedPlayer: Player = {
      ...player,
      score: player.score + delta,
    };
    const players = { ...r.players, [playerId]: updatedPlayer };

    const attempt: AnswerAttempt = {
      playerId,
      playerName: player.name,
      text: trimmed || '(No answer)',
      correct,
      value: active.value,
      at: now,
    };

    const nextAttempts = [...(active.attempts || []), attempt];

    if (correct) {
      return {
        ...r,
        players,
        controllingPlayerId: playerId, // Winner picks next (or goes again!)
        buzzerState: 'revealed',
        activeBuzzerPlayerId: null,
        answerEndsAt: null,
        activeClue: {
          ...active,
          answerRevealed: true,
          attempts: nextAttempts,
          lastAttempt: attempt,
        },
        usedClueIds: { ...r.usedClueIds, [active.clueId]: true },
        lastSound: makeSoundCue('correct'),
      };
    }

    // Incorrect response -> deduct & check if remaining players can steal!
    const attempted = Array.from(new Set([...(active.attemptedPlayerIds || []), playerId]));
    const remainingIds = Object.keys(players).filter((id) => !attempted.includes(id));

    if (active.isDailyDouble || remainingIds.length === 0) {
      return {
        ...r,
        players,
        buzzerState: 'revealed',
        activeBuzzerPlayerId: null,
        answerEndsAt: null,
        activeClue: {
          ...active,
          attemptedPlayerIds: attempted,
          attempts: nextAttempts,
          answerRevealed: true,
          lastAttempt: attempt,
        },
        usedClueIds: { ...r.usedClueIds, [active.clueId]: true },
        lastSound: makeSoundCue('incorrect'),
      };
    }

    // Open immediately for a STEAL by remaining players!
    return {
      ...r,
      players,
      buzzerState: 'open',
      clueReadingEndsAt: null,
      buzzerOpenedAt: now,
      answerEndsAt: null,
      buzzQueue: {},
      activeBuzzerPlayerId: null,
      activeClue: {
        ...active,
        attemptedPlayerIds: attempted,
        attempts: nextAttempts,
        lastAttempt: attempt,
      },
      lastSound: makeSoundCue('incorrect'),
    };
  });

  return { correct: wasCorrect };
}

/**
 * Fairness override: lets the Host award the active clue to ANY player (not just the last
 * person who guessed). If that player previously missed, their penalty is refunded + full value
 * awarded, AND anyone who guessed wrong AFTER them is automatically refunded since the clue
 * should have ended on the winner's answer!
 */
export async function overrideClueWinner(roomCode: string, winnerPlayerId: string): Promise<void> {
  const now = getServerNow();
  await mutateRoom(roomCode, (r) => {
    const active = r.activeClue;
    if (!active || active.lastAttempt?.correct) return null;
    const winner = r.players[winnerPlayerId];
    if (!winner) return null;

    const existingAttempts: AnswerAttempt[] =
      active.attempts && active.attempts.length > 0
        ? active.attempts
        : active.lastAttempt
          ? [active.lastAttempt]
          : [];

    const winnerAttemptIdx = existingAttempts.findIndex(
      (a) => a.playerId === winnerPlayerId && !a.correct
    );

    const nextPlayers: Record<string, Player> = { ...r.players };

    if (winnerAttemptIdx >= 0) {
      const winAttempt = existingAttempts[winnerAttemptIdx];
      // Undo winner's -value penalty and grant +value
      nextPlayers[winnerPlayerId] = {
        ...nextPlayers[winnerPlayerId],
        score: nextPlayers[winnerPlayerId].score + winAttempt.value * 2,
      };

      // Refund any subsequent players who only guessed wrong because the clue stayed open
      for (let i = winnerAttemptIdx + 1; i < existingAttempts.length; i++) {
        const later = existingAttempts[i];
        if (!later.correct && nextPlayers[later.playerId]) {
          nextPlayers[later.playerId] = {
            ...nextPlayers[later.playerId],
            score: nextPlayers[later.playerId].score + later.value,
          };
        }
      }
    } else {
      // Awarded directly to a player who hadn't attempted yet
      nextPlayers[winnerPlayerId] = {
        ...nextPlayers[winnerPlayerId],
        score: nextPlayers[winnerPlayerId].score + active.value,
      };
    }

    const winningAttempt: AnswerAttempt =
      winnerAttemptIdx >= 0
        ? { ...existingAttempts[winnerAttemptIdx], correct: true }
        : {
            playerId: winner.id,
            playerName: winner.name,
            text: '(Host Override)',
            correct: true,
            value: active.value,
            at: now,
          };

    const updatedAttempts: AnswerAttempt[] =
      winnerAttemptIdx >= 0
        ? existingAttempts.map((a, idx) => (idx === winnerAttemptIdx ? winningAttempt : a))
        : [...existingAttempts, winningAttempt];

    return {
      ...r,
      players: nextPlayers,
      controllingPlayerId: winner.id,
      buzzerState: 'revealed',
      activeBuzzerPlayerId: null,
      answerEndsAt: null,
      activeClue: {
        ...active,
        answerRevealed: true,
        attempts: updatedAttempts,
        lastAttempt: winningAttempt,
      },
      usedClueIds: { ...r.usedClueIds, [active.clueId]: true },
      lastSound: makeSoundCue('correct'),
    };
  });
}

export async function skipAndRevealClue(roomCode: string): Promise<void> {
  await mutateRoom(roomCode, (r) => {
    if (!r.activeClue) return null;
    return {
      ...r,
      buzzerState: 'revealed',
      activeBuzzerPlayerId: null,
      answerEndsAt: null,
      activeClue: { ...r.activeClue, answerRevealed: true },
      usedClueIds: { ...r.usedClueIds, [r.activeClue.clueId]: true },
      lastSound: makeSoundCue('times_up'),
    };
  });
}

export function hasFinalJeopardy(board: JeopardyBoard): boolean {
  return Boolean(board.finalJeopardy?.clue?.trim() && board.finalJeopardy?.answer?.trim());
}

export async function closeClueToBoard(roomCode: string, markUsed = true): Promise<void> {
  await mutateRoom(roomCode, (r) => {
    const nextUsed =
      markUsed && r.activeClue ? { ...r.usedClueIds, [r.activeClue.clueId]: true } : r.usedClueIds;

    const playableClues = r.board.categories.flatMap((c) =>
      c.clues.filter((cl) => Boolean(cl.clue.trim()))
    );
    const allPlayableDone =
      playableClues.length > 0 && playableClues.every((cl) => Boolean(nextUsed[cl.id]));

    // If all playable clues are done and Final Jeopardy was left blank, go straight to Champion screen!
    if (allPlayableDone && !hasFinalJeopardy(r.board)) {
      return {
        ...r,
        phase: 'finished',
        usedClueIds: nextUsed,
        activeClue: null,
        buzzerState: 'locked',
        clueReadingEndsAt: null,
        answerEndsAt: null,
        activeBuzzerPlayerId: null,
        buzzQueue: {},
        lastSound: makeSoundCue('board_start'),
      };
    }

    return {
      ...r,
      phase: 'board',
      usedClueIds: nextUsed,
      activeClue: null,
      buzzerState: 'locked',
      clueReadingEndsAt: null,
      answerEndsAt: null,
      activeBuzzerPlayerId: null,
      buzzQueue: {},
    };
  });
}

export async function toggleTvQr(roomCode: string): Promise<void> {
  await mutateRoom(roomCode, (r) => ({ ...r, showQrOnTv: !r.showQrOnTv }));
}

export async function startFinalJeopardy(roomCode: string): Promise<void> {
  await mutateRoom(roomCode, (r) => {
    if (!hasFinalJeopardy(r.board)) {
      return {
        ...r,
        phase: 'finished',
        activeClue: null,
        buzzerState: 'locked',
        activeBuzzerPlayerId: null,
        lastSound: makeSoundCue('board_start'),
      };
    }

    const resetPlayers: Record<string, Player> = {};
    Object.values(r.players).forEach((p) => {
      resetPlayers[p.id] = {
        ...p,
        finalWager: null,
        finalAnswer: null,
        finalJudged: null,
      };
    });
    return {
      ...r,
      phase: 'final_wager',
      activeClue: null,
      buzzerState: 'locked',
      activeBuzzerPlayerId: null,
      players: resetPlayers,
      finalTimerEndsAt: null,
      finalRevealPlayerId: null,
      finalRevealStage: null,
      lastSound: makeSoundCue('board_start'),
    };
  });
}

export async function advanceFinalPhase(
  roomCode: string,
  phase: 'final_wager' | 'final_clue' | 'final_review' | 'finished'
): Promise<void> {
  await mutateRoom(roomCode, (r) => {
    if (phase === 'final_clue') {
      return {
        ...r,
        phase,
        finalTimerEndsAt: getServerNow() + 30000,
        lastSound: makeSoundCue('final_start'),
      };
    }

    if (phase === 'final_review') {
      // Auto-grade every submitted Final Jeopardy answer!
      const gradedPlayers: Record<string, Player> = {};
      Object.values(r.players).forEach((p) => {
        if (p.finalJudged) {
          gradedPlayers[p.id] = p;
          return;
        }
        const wager = p.finalWager || 0;
        const correct = Boolean(
          p.finalAnswer && isAnswerCorrect(p.finalAnswer, r.board.finalJeopardy.answer)
        );
        gradedPlayers[p.id] = {
          ...p,
          score: p.score + (correct ? wager : -wager),
          finalJudged: correct ? 'correct' : 'incorrect',
        };
      });

      return {
        ...r,
        phase,
        players: gradedPlayers,
        finalTimerEndsAt: null,
        lastSound: makeSoundCue('times_up'),
      };
    }

    if (phase === 'finished') {
      return {
        ...r,
        phase,
        lastSound: makeSoundCue('board_start'),
      };
    }

    return { ...r, phase };
  });
}

export async function submitFinalWager(
  roomCode: string,
  playerId: string,
  wager: number
): Promise<void> {
  const clean = Math.max(0, Math.floor(wager));
  await mutateRoom(roomCode, (r) => {
    const p = r.players[playerId];
    if (!p) return null;
    const nextPlayers = { ...r.players, [playerId]: { ...p, finalWager: clean } };

    // If every player has locked in their wager, auto-reveal the Final Clue!
    const allLocked = Object.values(nextPlayers).every(
      (pl) => pl.finalWager !== null && pl.finalWager !== undefined
    );
    if (allLocked && r.phase === 'final_wager') {
      return {
        ...r,
        players: nextPlayers,
        phase: 'final_clue',
        finalTimerEndsAt: getServerNow() + 30000,
        lastSound: makeSoundCue('final_start'),
      };
    }

    return { ...r, players: nextPlayers };
  });
}

export async function submitFinalAnswer(
  roomCode: string,
  playerId: string,
  answer: string
): Promise<void> {
  await mutateRoom(roomCode, (r) => {
    const p = r.players[playerId];
    if (!p) return null;
    return {
      ...r,
      players: { ...r.players, [playerId]: { ...p, finalAnswer: answer.trim() } },
    };
  });
}

export async function toggleFinalPlayerJudgment(
  roomCode: string,
  playerId: string
): Promise<void> {
  await mutateRoom(roomCode, (r) => {
    const p = r.players[playerId];
    if (!p || !p.finalJudged) return null;
    const wager = p.finalWager || 0;
    const nowCorrect = p.finalJudged !== 'correct';
    const scoreDelta = nowCorrect ? wager * 2 : -wager * 2;
    return {
      ...r,
      players: {
        ...r.players,
        [playerId]: {
          ...p,
          score: p.score + scoreDelta,
          finalJudged: nowCorrect ? 'correct' : 'incorrect',
        },
      },
    };
  });
}
