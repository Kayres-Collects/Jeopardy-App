import { initializeApp, getApps, deleteApp, type FirebaseApp } from 'firebase/app';
import { getAnalytics, isSupported as isAnalyticsSupported } from 'firebase/analytics';
import { getAuth, type Auth } from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';
import type { FirebaseConfigData } from '../types/game';

const STORAGE_KEY = 'jeopardy_firebase_config_v1';
const FORCE_LOCAL_KEY = 'jeopardy_force_local_mode_v1';

// Project Firebase Web App configuration (jeopardy-17699 — Cloud Firestore + Auth)
// Overridden automatically if VITE_FIREBASE_* env vars or custom in-app config are provided.
export const DEFAULT_FIREBASE_CONFIG: FirebaseConfigData = {
  apiKey: 'AIzaSyADyTjCkcmSB-a9KMWBuRGMmSCnVRqNML4',
  authDomain: 'jeopardy-17699.firebaseapp.com',
  projectId: 'jeopardy-17699',
  storageBucket: 'jeopardy-17699.firebasestorage.app',
  messagingSenderId: '712956815438',
  appId: '1:712956815438:web:cd247831ccc573ef7afb1f',
  measurementId: 'G-ZNYS80XEGL',
};

let firebaseApp: FirebaseApp | null = null;
let firestoreDb: Firestore | null = null;
let firebaseAuth: Auth | null = null;
let initialized = false;

export function isLocalModeForced(): boolean {
  try {
    return localStorage.getItem(FORCE_LOCAL_KEY) === '1';
  } catch {
    return false;
  }
}

export function getEnvFirebaseConfig(): FirebaseConfigData | null {
  const apiKey = import.meta.env.VITE_FIREBASE_API_KEY?.trim();
  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim();
  const appId = import.meta.env.VITE_FIREBASE_APP_ID?.trim();
  const authDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim();

  if (apiKey && projectId) {
    return {
      apiKey,
      authDomain: authDomain || `${projectId}.firebaseapp.com`,
      projectId,
      storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET?.trim() || `${projectId}.firebasestorage.app`,
      messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() || '',
      appId: appId || '',
      measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID?.trim() || undefined,
    };
  }
  return null;
}

export function getSavedFirebaseConfig(): FirebaseConfigData | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FirebaseConfigData>;
    if (parsed.apiKey && parsed.projectId) {
      const projectId = parsed.projectId.trim();
      return {
        apiKey: parsed.apiKey.trim(),
        authDomain: parsed.authDomain?.trim() || `${projectId}.firebaseapp.com`,
        projectId,
        storageBucket: parsed.storageBucket?.trim() || `${projectId}.firebasestorage.app`,
        messagingSenderId: parsed.messagingSenderId?.trim() || '',
        appId: parsed.appId?.trim() || '',
        measurementId: parsed.measurementId?.trim() || undefined,
      };
    }
  } catch {
    // ignore invalid local config
  }
  return null;
}

export function getActiveFirebaseConfig(): {
  config: FirebaseConfigData | null;
  source: 'env' | 'localStorage' | 'default' | 'none';
} {
  if (isLocalModeForced()) {
    return { config: null, source: 'none' };
  }
  const saved = getSavedFirebaseConfig();
  if (saved) return { config: saved, source: 'localStorage' };
  const env = getEnvFirebaseConfig();
  if (env) return { config: env, source: 'env' };
  return { config: DEFAULT_FIREBASE_CONFIG, source: 'default' };
}

export function parseFirebaseSnippet(input: string): FirebaseConfigData | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  try {
    const parsed = JSON.parse(trimmed) as Partial<FirebaseConfigData>;
    if (parsed.apiKey && parsed.projectId) {
      const projectId = parsed.projectId.trim();
      return {
        apiKey: parsed.apiKey.trim(),
        authDomain: parsed.authDomain?.trim() || `${projectId}.firebaseapp.com`,
        projectId,
        storageBucket: parsed.storageBucket?.trim() || `${projectId}.firebasestorage.app`,
        messagingSenderId: parsed.messagingSenderId?.trim() || '',
        appId: parsed.appId?.trim() || '',
        measurementId: parsed.measurementId?.trim() || undefined,
      };
    }
  } catch {
    // Fall through to JS object literal regex extraction
  }

  const extract = (key: string): string => {
    const regex = new RegExp(`["']?${key}["']?\\s*:\\s*["']([^"']+)["']`);
    const match = trimmed.match(regex);
    return match ? match[1].trim() : '';
  };

  const apiKey = extract('apiKey');
  const projectId = extract('projectId');

  if (!apiKey || !projectId) {
    return null;
  }

  return {
    apiKey,
    authDomain: extract('authDomain') || `${projectId}.firebaseapp.com`,
    projectId,
    storageBucket: extract('storageBucket') || `${projectId}.firebasestorage.app`,
    messagingSenderId: extract('messagingSenderId'),
    appId: extract('appId'),
    measurementId: extract('measurementId') || undefined,
  };
}

export function initFirebaseIfConfigured(): Firestore | null {
  if (initialized) return firestoreDb;
  initialized = true;

  const { config } = getActiveFirebaseConfig();
  if (!config) {
    return null;
  }

  try {
    const existing = getApps();
    firebaseApp = existing.length > 0 ? existing[0] : initializeApp(config);
    firestoreDb = getFirestore(firebaseApp);
    firebaseAuth = getAuth(firebaseApp);

    if (config.measurementId && typeof window !== 'undefined') {
      isAnalyticsSupported()
        .then((supported) => {
          if (supported && firebaseApp) {
            getAnalytics(firebaseApp);
          }
        })
        .catch(() => {});
    }

    return firestoreDb;
  } catch (err) {
    console.error('Failed to initialize Firebase:', err);
    firestoreDb = null;
    firebaseAuth = null;
    return null;
  }
}

async function resetFirebaseInstance(): Promise<void> {
  if (firebaseApp) {
    try {
      await deleteApp(firebaseApp);
    } catch {
      // ignore
    }
  }
  firebaseApp = null;
  firestoreDb = null;
  firebaseAuth = null;
  initialized = false;
  initFirebaseIfConfigured();
}

export async function saveFirebaseConfig(config: FirebaseConfigData): Promise<void> {
  localStorage.removeItem(FORCE_LOCAL_KEY);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  await resetFirebaseInstance();
}

export async function setLocalDemoMode(enabled: boolean): Promise<void> {
  if (enabled) {
    localStorage.setItem(FORCE_LOCAL_KEY, '1');
  } else {
    localStorage.removeItem(FORCE_LOCAL_KEY);
  }
  await resetFirebaseInstance();
}

export async function clearFirebaseConfig(): Promise<void> {
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(FORCE_LOCAL_KEY);
  await resetFirebaseInstance();
}

export function getFirebaseFirestore(): Firestore | null {
  return initFirebaseIfConfigured();
}

export function getFirebaseAuth(): Auth | null {
  initFirebaseIfConfigured();
  return firebaseAuth;
}

export function getBackendMode(): 'firebase' | 'local' {
  return getFirebaseFirestore() ? 'firebase' : 'local';
}

export function getServerNow(): number {
  return Date.now();
}
