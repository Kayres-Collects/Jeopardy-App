export interface Clue {
  id: string;
  value: number;
  clue: string;
  answer: string;
  requiredAnswerCount?: number;
  isDailyDouble?: boolean;
  imageUrl?: string;
}

export interface Category {
  id: string;
  title: string;
  clues: Clue[];
}

export interface FinalJeopardyData {
  category: string;
  clue: string;
  answer: string;
}

export type BoardVisibility = 'public' | 'private';

export interface AuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}

export interface JeopardyBoard {
  id: string;
  title: string;
  description: string;
  author?: string;
  ownerId?: string;
  ownerName?: string;
  visibility?: BoardVisibility;
  isBuiltIn?: boolean;
  updatedAt: number;
  categories: Category[];
  finalJeopardy: FinalJeopardyData;
}

export type GamePhase =
  | 'lobby'
  | 'board'
  | 'daily_double_wager'
  | 'clue'
  | 'final_category'
  | 'final_wager'
  | 'final_clue'
  | 'final_review'
  | 'finished';

export type BuzzerState = 'reading' | 'open' | 'answering' | 'revealed' | 'locked';

export interface Player {
  id: string;
  name: string;
  color: string;
  score: number;
  connected: boolean;
  joinedAt: number;
  finalWager?: number | null;
  finalAnswer?: string | null;
  finalJudged?: 'correct' | 'incorrect' | null;
}

export interface BuzzEntry {
  playerId: string;
  playerName: string;
  timestamp: number;
  reactionMs: number;
}

export interface AnswerAttempt {
  playerId: string;
  playerName: string;
  text: string;
  correct: boolean;
  value: number;
  at: number;
}

export interface ActiveClueState {
  categoryIndex: number;
  clueIndex: number;
  clueId: string;
  categoryTitle: string;
  value: number;
  clue: string;
  answer: string;
  requiredAnswerCount?: number;
  imageUrl?: string;
  isDailyDouble: boolean;
  dailyDoublePlayerId?: string | null;
  dailyDoubleWager?: number | null;
  answerRevealed: boolean;
  attemptedPlayerIds: string[];
  attempts?: AnswerAttempt[];
  lastAttempt?: AnswerAttempt | null;
}

export interface SoundCue {
  id: string;
  type:
    | 'board_start'
    | 'clue_open'
    | 'daily_double'
    | 'buzz_in'
    | 'correct'
    | 'incorrect'
    | 'times_up'
    | 'final_start';
  at: number;
}

export interface RoomState {
  roomCode: string;
  createdAt: number;
  lastActivityAt?: number;
  hostPlayerId: string | null;
  tvConnected: boolean;
  tvHeartbeatAt: number | null;
  boardId: string;
  board: JeopardyBoard;
  dailyDoubleClueIds: Record<string, boolean>;
  phase: GamePhase;
  usedClueIds: Record<string, boolean>;
  activeClue: ActiveClueState | null;
  buzzerState: BuzzerState;
  clueReadingEndsAt: number | null;
  buzzerOpenedAt: number | null;
  answerEndsAt: number | null;
  buzzQueue: Record<string, BuzzEntry>;
  activeBuzzerPlayerId: string | null;
  controllingPlayerId: string | null;
  firstPickerNotice: string | null;
  players: Record<string, Player>;
  showQrOnTv: boolean;
  finalTimerEndsAt: number | null;
  finalRevealPlayerId: string | null;
  finalRevealStage: 'wager' | 'answer' | 'graded' | null;
  lastSound: SoundCue | null;
}

export interface FirebaseConfigData {
  apiKey: string;
  authDomain: string;
  databaseURL?: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
  measurementId?: string;
}

export const PLAYER_COLORS = [
  '#e0a426', // Championship Gold
  '#2f80ed', // Studio Azure
  '#27ae60', // Emerald
  '#e05252', // Crimson
  '#00a896', // Broadcast Teal
  '#eb7f35', // Amber Coral
  '#c96480', // Rose
  '#56ccf2', // Sky Cyan
];
