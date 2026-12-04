import {
  doc,
  getDoc,
  onSnapshot,
  runTransaction,
  setDoc,
  updateDoc,
  deleteField,
} from 'firebase/firestore';
import type {
  ActiveClueState,
  BuzzEntry,
  JeopardyBoard,
  Player,
  RoomState,
  SoundCue,
} from '../types/game';
import { getFirebaseFirestore, getServerNow } from './firebaseConfig';

const LOCAL_ROOM_PREFIX = 'jeopardy_room_v1_';
const CHANNEL_NAME = 'jeopardy_live_sync_v1';
const ROOM_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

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

function normalizeRoom(raw: RoomState | null): RoomState | null {
  if (!raw) return null;
  return {
    ...raw,
    usedClueIds: raw.usedClueIds || {},
    buzzQueue: raw.buzzQueue || {},
    players: raw.players || {},
    activeClue: raw.activeClue
      ? {
          ...raw.activeClue,
          attemptedPlayerIds: raw.activeClue.attemptedPlayerIds || [],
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
        const clean = stripUndefined(next);
        tx.set(roomRef, clean);
        result = clean;
      } else {
        result = current;
      }
    });
    return result;
  }
  return updateLocalRoom(code, updater);
}

export async function createRoom(board: JeopardyBoard): Promise<RoomState> {
  const roomCode = generateRoomCode();
  const initialRoom: RoomState = stripUndefined({
    roomCode,
    createdAt: getServerNow(),
    boardId: board.id,
    board,
    phase: 'lobby',
    usedClueIds: {},
    activeClue: null,
    buzzerState: 'locked',
    buzzerOpenedAt: null,
    buzzQueue: {},
    activeBuzzerPlayerId: null,
    controllingPlayerId: null,
    players: {},
    showQrOnTv: true,
    finalTimerEndsAt: null,
    finalRevealPlayerId: null,
    finalRevealStage: null,
    lastSound: null,
  });

  const db = getFirebaseFirestore();
  if (db) {
    await setDoc(doc(db, 'rooms', roomCode), initialRoom);
  } else {
    writeLocalRoom(initialRoom);
  }
  return initialRoom;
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

  // Local Demo Mode: sync in same tab + across tabs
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

export async function removePlayer(roomCode: string, playerId: string): Promise<void> {
  const code = roomCode.toUpperCase();
  const db = getFirebaseFirestore();
  if (db) {
    await updateDoc(doc(db, 'rooms', code), {
      [`players.${playerId}`]: deleteField(),
    });
    return;
  }
  updateLocalRoom(code, (r) => {
    const players = { ...r.players };
    delete players[playerId];
    return { ...r, players };
  });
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

export async function setPlayerScore(roomCode: string, playerId: string, score: number): Promise<void> {
  await mutateRoom(roomCode, (r) => {
    const p = r.players[playerId];
    if (!p) return null;
    return {
      ...r,
      players: {
        ...r.players,
        [playerId]: { ...p, score },
      },
    };
  });
}

export async function startGame(roomCode: string): Promise<void> {
  const sound = makeSoundCue('board_start');
  await mutateRoom(roomCode, (r) => ({
    ...r,
    phase: 'board',
    showQrOnTv: false,
    controllingPlayerId: r.controllingPlayerId || Object.keys(r.players)[0] || null,
    lastSound: sound,
  }));
}

export async function selectClue(
  roomCode: string,
  categoryIndex: number,
  clueIndex: number
): Promise<void> {
  await mutateRoom(roomCode, (r) => {
    const cat = r.board.categories[categoryIndex];
    const clue = cat?.clues[clueIndex];
    if (!cat || !clue) return null;

    const isDD = Boolean(clue.isDailyDouble);
    const ddPlayerId =
      r.controllingPlayerId && r.players[r.controllingPlayerId]
        ? r.controllingPlayerId
        : Object.keys(r.players)[0] || null;

    const activeClue: ActiveClueState = {
      categoryIndex,
      clueIndex,
      clueId: clue.id,
      categoryTitle: cat.title,
      value: clue.value,
      clue: clue.clue,
      answer: clue.answer,
      ...(clue.imageUrl ? { imageUrl: clue.imageUrl } : {}),
      isDailyDouble: isDD,
      dailyDoublePlayerId: isDD ? ddPlayerId : null,
      dailyDoubleWager: null,
      answerRevealed: false,
      attemptedPlayerIds: [],
    };

    return {
      ...r,
      phase: isDD ? 'daily_double_wager' : 'clue',
      activeClue,
      buzzerState: 'locked',
      buzzerOpenedAt: null,
      buzzQueue: {},
      activeBuzzerPlayerId: isDD ? ddPlayerId : null,
      lastSound: makeSoundCue(isDD ? 'daily_double' : 'clue_open'),
    };
  });
}

export async function setDailyDoublePlayer(roomCode: string, playerId: string): Promise<void> {
  await mutateRoom(roomCode, (r) => {
    if (!r.activeClue) return null;
    return {
      ...r,
      controllingPlayerId: playerId,
      activeBuzzerPlayerId: playerId,
      activeClue: { ...r.activeClue, dailyDoublePlayerId: playerId },
    };
  });
}

export async function submitDailyDoubleWager(roomCode: string, wager: number): Promise<void> {
  const cleanWager = Math.max(5, Math.floor(wager));
  await mutateRoom(roomCode, (r) => {
    if (!r.activeClue) return null;
    return {
      ...r,
      phase: 'clue',
      buzzerState: 'buzzed',
      lastSound: makeSoundCue('clue_open'),
      activeClue: {
        ...r.activeClue,
        dailyDoubleWager: cleanWager,
        value: cleanWager,
      },
    };
  });
}

export async function openBuzzers(roomCode: string): Promise<void> {
  const now = getServerNow();
  const code = roomCode.toUpperCase();
  const db = getFirebaseFirestore();
  if (db) {
    await updateDoc(doc(db, 'rooms', code), {
      buzzerState: 'open',
      buzzerOpenedAt: now,
      buzzQueue: {},
      activeBuzzerPlayerId: null,
    });
    return;
  }
  updateLocalRoom(code, (r) => ({
    ...r,
    buzzerState: 'open',
    buzzerOpenedAt: now,
    buzzQueue: {},
    activeBuzzerPlayerId: null,
  }));
}

export async function lockBuzzers(roomCode: string): Promise<void> {
  const code = roomCode.toUpperCase();
  const db = getFirebaseFirestore();
  if (db) {
    await updateDoc(doc(db, 'rooms', code), {
      buzzerState: 'locked',
      activeBuzzerPlayerId: null,
    });
    return;
  }
  updateLocalRoom(code, (r) => ({
    ...r,
    buzzerState: 'locked',
    activeBuzzerPlayerId: null,
  }));
}

export async function buzzIn(
  roomCode: string,
  playerId: string,
  playerName: string
): Promise<{ accepted: boolean; reactionMs: number }> {
  const now = getServerNow();
  let accepted = false;
  let reactionMs = 0;

  await mutateRoom(roomCode, (r) => {
    const attempted = r.activeClue?.attemptedPlayerIds || [];
    if (attempted.includes(playerId)) return null;

    const openedAt = r.buzzerOpenedAt || now;
    reactionMs = Math.max(0, Math.round(now - openedAt));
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

    if (r.buzzerState === 'open' && !r.activeBuzzerPlayerId) {
      accepted = true;
      return {
        ...r,
        buzzerState: 'buzzed',
        activeBuzzerPlayerId: playerId,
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

export async function judgeBuzzer(roomCode: string, correct: boolean): Promise<void> {
  await mutateRoom(roomCode, (r) => {
    const active = r.activeClue;
    const playerId = r.activeBuzzerPlayerId || active?.dailyDoublePlayerId;
    if (!active || !playerId || !r.players[playerId]) return null;

    const delta = correct ? active.value : -active.value;
    const updatedPlayer: Player = {
      ...r.players[playerId],
      score: r.players[playerId].score + delta,
    };
    const players = { ...r.players, [playerId]: updatedPlayer };

    if (correct) {
      return {
        ...r,
        players,
        controllingPlayerId: playerId,
        buzzerState: 'locked',
        activeBuzzerPlayerId: null,
        activeClue: { ...active, answerRevealed: true },
        usedClueIds: { ...r.usedClueIds, [active.clueId]: true },
        lastSound: makeSoundCue('correct'),
      };
    }

    const attempted = Array.from(new Set([...(active.attemptedPlayerIds || []), playerId]));
    const allPlayerIds = Object.keys(players);
    const remaining = allPlayerIds.filter((id) => !attempted.includes(id));

    if (active.isDailyDouble || remaining.length === 0) {
      return {
        ...r,
        players,
        buzzerState: 'locked',
        activeBuzzerPlayerId: null,
        activeClue: { ...active, attemptedPlayerIds: attempted, answerRevealed: true },
        usedClueIds: { ...r.usedClueIds, [active.clueId]: true },
        lastSound: makeSoundCue('incorrect'),
      };
    }

    return {
      ...r,
      players,
      buzzerState: 'open',
      buzzerOpenedAt: getServerNow(),
      buzzQueue: {},
      activeBuzzerPlayerId: null,
      activeClue: { ...active, attemptedPlayerIds: attempted },
      lastSound: makeSoundCue('incorrect'),
    };
  });
}

export async function revealAnswer(roomCode: string): Promise<void> {
  await mutateRoom(roomCode, (r) => {
    if (!r.activeClue) return null;
    return {
      ...r,
      buzzerState: 'locked',
      activeBuzzerPlayerId: null,
      activeClue: { ...r.activeClue, answerRevealed: true },
      usedClueIds: { ...r.usedClueIds, [r.activeClue.clueId]: true },
      lastSound: makeSoundCue('times_up'),
    };
  });
}

export async function closeClueToBoard(roomCode: string, markUsed = true): Promise<void> {
  await mutateRoom(roomCode, (r) => ({
    ...r,
    phase: 'board',
    usedClueIds:
      markUsed && r.activeClue ? { ...r.usedClueIds, [r.activeClue.clueId]: true } : r.usedClueIds,
    activeClue: null,
    buzzerState: 'locked',
    activeBuzzerPlayerId: null,
    buzzQueue: {},
  }));
}

export async function toggleTvQr(roomCode: string): Promise<void> {
  await mutateRoom(roomCode, (r) => ({ ...r, showQrOnTv: !r.showQrOnTv }));
}

export async function triggerSound(roomCode: string, type: SoundCue['type']): Promise<void> {
  const sound = makeSoundCue(type);
  const code = roomCode.toUpperCase();
  const db = getFirebaseFirestore();
  if (db) {
    await updateDoc(doc(db, 'rooms', code), { lastSound: sound });
    return;
  }
  updateLocalRoom(code, (r) => ({ ...r, lastSound: sound }));
}

export async function startFinalJeopardy(roomCode: string): Promise<void> {
  await mutateRoom(roomCode, (r) => {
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
      phase: 'final_category',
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
  const patch: Partial<RoomState> = { phase };
  if (phase === 'final_clue') {
    patch.finalTimerEndsAt = getServerNow() + 30000;
    patch.lastSound = makeSoundCue('final_start');
  } else if (phase === 'final_review') {
    patch.finalTimerEndsAt = null;
  } else if (phase === 'finished') {
    patch.lastSound = makeSoundCue('board_start');
  }

  const code = roomCode.toUpperCase();
  const db = getFirebaseFirestore();
  if (db) {
    await updateDoc(doc(db, 'rooms', code), stripUndefined(patch));
    return;
  }
  updateLocalRoom(code, (r) => ({ ...r, ...patch }));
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
    return {
      ...r,
      players: { ...r.players, [playerId]: { ...p, finalWager: clean } },
    };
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

export async function revealFinalPlayer(
  roomCode: string,
  playerId: string,
  stage: 'wager' | 'answer' | 'graded'
): Promise<void> {
  const code = roomCode.toUpperCase();
  const db = getFirebaseFirestore();
  if (db) {
    await updateDoc(doc(db, 'rooms', code), {
      finalRevealPlayerId: playerId,
      finalRevealStage: stage,
    });
    return;
  }
  updateLocalRoom(code, (r) => ({
    ...r,
    finalRevealPlayerId: playerId,
    finalRevealStage: stage,
  }));
}

export async function judgeFinalPlayer(
  roomCode: string,
  playerId: string,
  correct: boolean
): Promise<void> {
  await mutateRoom(roomCode, (r) => {
    const p = r.players[playerId];
    if (!p || p.finalJudged) return null;
    const wager = p.finalWager || 0;
    const updated: Player = {
      ...p,
      score: p.score + (correct ? wager : -wager),
      finalJudged: correct ? 'correct' : 'incorrect',
    };
    return {
      ...r,
      players: { ...r.players, [playerId]: updated },
      finalRevealPlayerId: playerId,
      finalRevealStage: 'graded',
      lastSound: makeSoundCue(correct ? 'correct' : 'incorrect'),
    };
  });
}
