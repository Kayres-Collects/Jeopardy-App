import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import type { AuthUser } from '../types/game';
import { getFirebaseAuth } from './firebaseConfig';

function mapUser(u: User | null): AuthUser | null {
  if (!u) return null;
  return {
    uid: u.uid,
    email: u.email,
    displayName: u.displayName || (u.email ? u.email.split('@')[0] : 'Player'),
    photoURL: u.photoURL,
  };
}

export function getCurrentUser(): AuthUser | null {
  const auth = getFirebaseAuth();
  return auth ? mapUser(auth.currentUser) : null;
}

export function subscribeAuth(callback: (user: AuthUser | null) => void): () => void {
  const auth = getFirebaseAuth();
  if (!auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, (u) => {
    callback(mapUser(u));
  });
}

export function formatAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password. Double-check your credentials and try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password should be at least 6 characters long.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before completing.';
    case 'auth/popup-blocked':
      return 'Pop-up blocked by your browser — allow pop-ups for this site or use Email & Password.';
    case 'auth/unauthorized-domain':
      return 'This domain is not yet authorized in Firebase Authentication → Settings → Authorized domains.';
    default:
      return err instanceof Error ? err.message : 'Authentication failed. Please try again.';
  }
}

export async function signInWithGoogle(): Promise<AuthUser> {
  const auth = getFirebaseAuth();
  if (!auth) {
    throw new Error('Firebase Auth is disabled in Local Demo Mode. Switch to Firestore Live first.');
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  return mapUser(cred.user)!;
}

export async function signInWithEmail(email: string, password: string): Promise<AuthUser> {
  const auth = getFirebaseAuth();
  if (!auth) {
    throw new Error('Firebase Auth is disabled in Local Demo Mode. Switch to Firestore Live first.');
  }
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return mapUser(cred.user)!;
}

export async function signUpWithEmail(
  email: string,
  password: string,
  displayName: string
): Promise<AuthUser> {
  const auth = getFirebaseAuth();
  if (!auth) {
    throw new Error('Firebase Auth is disabled in Local Demo Mode. Switch to Firestore Live first.');
  }
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const cleanName = displayName.trim();
  if (cleanName) {
    await updateProfile(cred.user, { displayName: cleanName });
  }
  return {
    uid: cred.user.uid,
    email: cred.user.email,
    displayName: cleanName || cred.user.email?.split('@')[0] || 'Creator',
    photoURL: cred.user.photoURL,
  };
}

export async function resetPassword(email: string): Promise<void> {
  const auth = getFirebaseAuth();
  if (!auth) {
    throw new Error('Firebase Auth is unavailable in Local Demo Mode.');
  }
  await sendPasswordResetEmail(auth, email.trim());
}

export async function signOutUser(): Promise<void> {
  const auth = getFirebaseAuth();
  if (!auth) return;
  await signOut(auth);
}
