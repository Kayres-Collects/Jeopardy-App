import { collection, deleteDoc, doc, getDocs, query, setDoc, where } from 'firebase/firestore';
import { SAMPLE_BOARDS } from '../data/sampleBoards';
import type { AuthUser, JeopardyBoard } from '../types/game';
import { getFirebaseFirestore } from './firebaseConfig';

const CUSTOM_BOARDS_KEY = 'jeopardy_custom_boards_v1';

function stripUndefined<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function readLocalCustomBoards(): JeopardyBoard[] {
  try {
    const raw = localStorage.getItem(CUSTOM_BOARDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalCustomBoards(boards: JeopardyBoard[]): void {
  try {
    localStorage.setItem(CUSTOM_BOARDS_KEY, JSON.stringify(boards));
  } catch {
    // ignore storage quota errors
  }
}

export async function loadAllBoards(user: AuthUser | null = null): Promise<JeopardyBoard[]> {
  const byId = new Map<string, JeopardyBoard>();

  for (const b of SAMPLE_BOARDS) {
    byId.set(b.id, { ...b, visibility: 'public', isBuiltIn: true });
  }

  const db = getFirebaseFirestore();
  if (db) {
    // 1. Always load all Public Community boards (allowed for guests & signed-in users)
    try {
      const publicQuery = query(collection(db, 'boards'), where('visibility', '==', 'public'));
      const publicSnap = await getDocs(publicQuery);
      publicSnap.forEach((docSnap) => {
        const b = docSnap.data() as JeopardyBoard;
        if (b && b.id && Array.isArray(b.categories)) {
          byId.set(b.id, { ...b, visibility: 'public', isBuiltIn: false });
        }
      });
    } catch (err) {
      console.warn('Could not load public boards from Firestore:', err);
    }

    // 2. When signed in, also load all boards owned by this user (including Private boards)
    if (user) {
      try {
        const mineQuery = query(collection(db, 'boards'), where('ownerId', '==', user.uid));
        const mineSnap = await getDocs(mineQuery);
        mineSnap.forEach((docSnap) => {
          const b = docSnap.data() as JeopardyBoard;
          if (b && b.id && Array.isArray(b.categories)) {
            byId.set(b.id, {
              ...b,
              visibility: b.visibility === 'public' ? 'public' : 'private',
              isBuiltIn: false,
            });
          }
        });
      } catch (err) {
        console.warn('Could not load your private boards from Firestore:', err);
      }
    }
  } else {
    // Local Demo Mode fallback
    const localCustom = readLocalCustomBoards();
    for (const b of localCustom) {
      const vis = b.visibility === 'private' ? 'private' : 'public';
      if (vis === 'public' || (user && b.ownerId === user.uid)) {
        byId.set(b.id, { ...b, visibility: vis, isBuiltIn: false });
      }
    }
  }

  return Array.from(byId.values()).sort((a, b) => {
    const aMine = Boolean(user && a.ownerId === user.uid);
    const bMine = Boolean(user && b.ownerId === user.uid);
    if (aMine !== bMine) return aMine ? -1 : 1; // Show user's own boards first
    if (Boolean(a.isBuiltIn) !== Boolean(b.isBuiltIn)) {
      return a.isBuiltIn ? 1 : -1; // Community boards before built-ins
    }
    return (b.updatedAt || 0) - (a.updatedAt || 0);
  });
}

export async function saveCustomBoard(
  board: JeopardyBoard,
  user: AuthUser | null
): Promise<JeopardyBoard> {
  if (!user) {
    throw new Error('Sign in with Google or Email to create and save custom boards.');
  }

  const creatorName = user.displayName || (user.email ? user.email.split('@')[0] : 'Creator');
  const clean: JeopardyBoard = stripUndefined({
    ...board,
    ownerId: user.uid,
    ownerName: creatorName,
    author: creatorName,
    visibility: board.visibility === 'public' ? 'public' : 'private',
    isBuiltIn: false,
    updatedAt: Date.now(),
  });

  const db = getFirebaseFirestore();
  if (db) {
    await setDoc(doc(db, 'boards', clean.id), clean);
  } else {
    const local = readLocalCustomBoards().filter((b) => b.id !== clean.id);
    local.unshift(clean);
    writeLocalCustomBoards(local);
  }

  return clean;
}

export async function deleteCustomBoard(boardId: string, user: AuthUser | null): Promise<void> {
  if (!user) {
    throw new Error('Sign in to delete your custom boards.');
  }

  const db = getFirebaseFirestore();
  if (db) {
    await deleteDoc(doc(db, 'boards', boardId));
  } else {
    const local = readLocalCustomBoards().filter((b) => b.id !== boardId);
    writeLocalCustomBoards(local);
  }
}

export function exportBoardJson(board: JeopardyBoard): void {
  const exportCopy = { ...board, isBuiltIn: false };
  const blob = new Blob([JSON.stringify(exportCopy, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const slug = board.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  a.href = url;
  a.download = `${slug || 'jeopardy-board'}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function validateImportedBoard(raw: unknown, user?: AuthUser | null): JeopardyBoard | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<JeopardyBoard>;
  if (!obj.title || !Array.isArray(obj.categories) || obj.categories.length === 0) {
    return null;
  }

  const newId = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const categories = obj.categories.slice(0, 6).map((cat, cIdx) => ({
    id: `${newId}-cat-${cIdx}`,
    title: String(cat.title || `CATEGORY ${cIdx + 1}`).toUpperCase(),
    clues: Array.isArray(cat.clues)
      ? cat.clues.slice(0, 5).map((clue, rIdx) => ({
          id: `${newId}-${cIdx}-${rIdx}`,
          value: Number(clue.value) || (rIdx + 1) * 200,
          clue: String(clue.clue || ''),
          answer: String(clue.answer || ''),
          isDailyDouble: Boolean(clue.isDailyDouble),
          ...(typeof clue.requiredAnswerCount === 'number' && clue.requiredAnswerCount >= 1
            ? { requiredAnswerCount: Math.floor(clue.requiredAnswerCount) }
            : {}),
          ...(clue.imageUrl ? { imageUrl: String(clue.imageUrl) } : {}),
        }))
      : [],
  }));

  const creatorName = user?.displayName || (user?.email ? user.email.split('@')[0] : 'Imported');

  return {
    id: newId,
    title: String(obj.title),
    description: String(obj.description || 'Imported custom Jeopardy board'),
    author: creatorName,
    ownerId: user?.uid,
    ownerName: creatorName,
    visibility: obj.visibility === 'public' ? 'public' : 'private',
    isBuiltIn: false,
    updatedAt: Date.now(),
    categories,
    finalJeopardy: {
      category: String(obj.finalJeopardy?.category || 'FINAL JEOPARDY'),
      clue: String(obj.finalJeopardy?.clue || ''),
      answer: String(obj.finalJeopardy?.answer || ''),
    },
  };
}
