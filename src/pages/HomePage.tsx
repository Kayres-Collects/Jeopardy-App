import { useEffect, useState } from 'react';
import {
  Cast,
  Database,
  Download,
  Edit3,
  Globe,
  Layers,
  Lock,
  LogIn,
  LogOut,
  Play,
  Plus,
  Smartphone,
  Tv,
  Zap,
} from 'lucide-react';
import { SoundToggle } from '../components/SoundToggle';
import { signOutUser } from '../services/authService';
import { loadAllBoards } from '../services/boardStorage';
import { getBackendMode } from '../services/firebaseConfig';
import { createRoom, roomExists } from '../services/gameBackend';
import { soundEngine } from '../services/soundEngine';
import type { AuthUser, JeopardyBoard } from '../types/game';

interface HomePageProps {
  user: AuthUser | null;
  onNavigate: (path: string) => void;
  onOpenAuthModal: () => void;
  onOpenFirebaseModal: () => void;
  backendVersion: number;
  installPromptEvent: BeforeInstallPromptEvent | null;
  onTriggerInstall: () => void;
}

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

type BoardFilter = 'all' | 'mine' | 'public' | 'builtin';

export function HomePage({
  user,
  onNavigate,
  onOpenAuthModal,
  onOpenFirebaseModal,
  backendVersion,
  installPromptEvent,
  onTriggerInstall,
}: HomePageProps) {
  const [boards, setBoards] = useState<JeopardyBoard[]>([]);
  const [filter, setFilter] = useState<BoardFilter>('all');
  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState('');
  const [hostError, setHostError] = useState('');
  const [creatingId, setCreatingId] = useState<string | null>(null);
  const [checkingJoin, setCheckingJoin] = useState(false);

  const backendMode = getBackendMode();

  useEffect(() => {
    loadAllBoards(user).then(setBoards);
  }, [backendVersion, user]);

  const handleHostBoard = async (board: JeopardyBoard) => {
    soundEngine.unlock();
    setHostError('');
    setCreatingId(board.id);
    try {
      const room = await createRoom(board);
      onNavigate(`/host/${room.roomCode}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to create room.';
      setHostError(
        `Firestore error: ${msg}. Make sure your Cloud Firestore rules in Firebase Console (project jeopardy-17699) are published, or switch to Local Demo Mode in Firebase Setup.`
      );
    } finally {
      setCreatingId(null);
    }
  };

  const handleJoinSubmit = async (target: 'play' | 'tv') => {
    const code = joinCode.trim().toUpperCase();
    if (code.length < 3) {
      setJoinError('Enter the 4-character room code shown on the TV.');
      return;
    }
    setJoinError('');
    setCheckingJoin(true);
    try {
      const exists = await roomExists(code);
      if (!exists) {
        setJoinError(
          backendMode === 'local'
            ? `Room "${code}" not found in this browser. Start a game in another tab or connect Firebase for multi-device play.`
            : `Room "${code}" was not found. Double-check the code with your host.`
        );
        return;
      }
      soundEngine.unlock();
      onNavigate(`/${target}/${code}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Connection failed.';
      setJoinError(`Could not reach Firestore: ${msg}`);
    } finally {
      setCheckingJoin(false);
    }
  };

  const handleOpenStudio = (editBoardId?: string) => {
    if (!user) {
      onOpenAuthModal();
      return;
    }
    onNavigate(editBoardId ? `/studio?edit=${encodeURIComponent(editBoardId)}` : '/studio');
  };

  const myBoardsCount = user ? boards.filter((b) => b.ownerId === user.uid).length : 0;
  const communityPublicCount = boards.filter((b) => !b.isBuiltIn && b.visibility === 'public').length;

  const visibleBoards = boards.filter((b) => {
    if (filter === 'mine') return Boolean(user && b.ownerId === user.uid);
    if (filter === 'public') return !b.isBuiltIn && b.visibility === 'public';
    if (filter === 'builtin') return Boolean(b.isBuiltIn);
    return true;
  });

  return (
    <div className="app-shell">
      <header className="topbar">
        <button type="button" className="brand-btn" onClick={() => onNavigate('/')}>
          <span className="brand-mark">
            <img src="pwa-192x192.png" alt="Jeopardy Live icon" />
          </span>
          <span className="brand-title">
            JEOPARDY <span>LIVE</span>
          </span>
        </button>

        <div className="topbar-actions">
          <button
            type="button"
            id="firebase-status-btn"
            className={`status-chip ${backendMode === 'firebase' ? 'live' : 'demo'}`}
            onClick={onOpenFirebaseModal}
            title="Configure Cloud Firestore Sync"
          >
            <span className="status-dot" />
            {backendMode === 'local' ? 'Local Demo Mode' : 'Firestore Live'}
          </button>

          {installPromptEvent && (
            <button type="button" id="pwa-install-btn" className="btn btn-sm" onClick={onTriggerInstall}>
              <Download size={15} /> Install App
            </button>
          )}

          <button
            type="button"
            id="nav-studio-btn"
            className="btn btn-sm"
            onClick={() => onNavigate('/studio')}
          >
            <Layers size={15} /> Board Studio
          </button>

          {user ? (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
              <span
                className="status-chip"
                style={{ color: 'var(--text-primary)', padding: '0.28rem 0.65rem' }}
                title={user.email || user.displayName || 'Signed in'}
              >
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt=""
                    width={18}
                    height={18}
                    style={{ borderRadius: '50%', objectFit: 'cover' }}
                  />
                ) : null}
                <span>{user.displayName || user.email}</span>
              </span>
              <button
                type="button"
                id="nav-signout-btn"
                className="btn btn-ghost btn-sm"
                onClick={() => signOutUser()}
                title="Sign out"
              >
                <LogOut size={14} /> Sign Out
              </button>
            </div>
          ) : (
            <button
              type="button"
              id="nav-signin-btn"
              className="btn btn-gold btn-sm"
              onClick={onOpenAuthModal}
            >
              <LogIn size={14} /> Sign In
            </button>
          )}

          <SoundToggle />
        </div>
      </header>

      <main className="container">
        <section className="hero-section">
          <div>
            <p className="hero-kicker">Living Room Broadcast Edition</p>
            <h1 className="hero-heading">Cast the Board. Buzz from Your Phone.</h1>
            <p className="hero-lead">
              Turn any TV into a full-screen Jeopardy studio stage while every contestant uses
              their phone as an ultra-responsive buzzer. Play public &amp; studio boards instantly
              as a guest, or sign in to build and save your own public or private boards.
            </p>
            <div className="hero-cta-row">
              {boards[0] && (
                <button
                  type="button"
                  id="hero-quick-host-btn"
                  className="btn btn-gold btn-lg"
                  disabled={creatingId !== null}
                  onClick={() => handleHostBoard(boards[0])}
                >
                  <Play size={18} />
                  {creatingId ? 'Starting Studio...' : 'Host Instant Game'}
                </button>
              )}
              <button
                type="button"
                id="hero-studio-btn"
                className="btn btn-lg"
                onClick={() => handleOpenStudio()}
              >
                <Plus size={18} /> {user ? 'Build Custom Board' : 'Sign In to Make Boards'}
              </button>
              <button
                type="button"
                id="hero-firebase-btn"
                className="btn btn-ghost btn-lg"
                onClick={onOpenFirebaseModal}
              >
                <Database size={17} /> Firebase
              </button>
            </div>
            {hostError && (
              <p
                style={{
                  margin: '1rem 0 0',
                  padding: '0.75rem 1rem',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--crimson-soft)',
                  border: '1px solid hsla(354, 76%, 54%, 0.45)',
                  color: '#ffd6da',
                  fontSize: '0.86rem',
                  lineHeight: 1.5,
                }}
              >
                {hostError}
              </p>
            )}
          </div>

          <div className="panel join-quick-panel">
            <div>
              <h2>Join a Live Room</h2>
              <p style={{ margin: '0.3rem 0 0', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                No account needed for players or TVs—enter the room code to jump straight in.
              </p>
            </div>

            <div className="field">
              <label htmlFor="home-room-code">Room Code</label>
              <input
                id="home-room-code"
                type="text"
                className="input input-code"
                maxLength={6}
                placeholder="ABCD"
                value={joinCode}
                onChange={(e) => {
                  setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                  setJoinError('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleJoinSubmit('play');
                }}
              />
            </div>

            {joinError && (
              <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--crimson)', lineHeight: 1.45 }}>
                {joinError}
              </p>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
              <button
                type="button"
                id="join-as-buzzer-btn"
                className="btn btn-gold"
                disabled={checkingJoin}
                onClick={() => handleJoinSubmit('play')}
              >
                <Smartphone size={17} /> Phone Buzzer
              </button>
              <button
                type="button"
                id="join-as-tv-btn"
                className="btn"
                disabled={checkingJoin}
                onClick={() => handleJoinSubmit('tv')}
              >
                <Tv size={17} /> TV Display
              </button>
            </div>
          </div>
        </section>

        <section aria-labelledby="boards-heading">
          <div className="section-header">
            <div>
              <h2 id="boards-heading">Choose a Jeopardy Board</h2>
              <p>
                {user
                  ? 'Host your private or public boards, community boards, or studio classics.'
                  : 'Play any built-in or public community board as a guest — sign in to create your own.'}
              </p>
            </div>

            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`btn btn-sm ${filter === 'all' ? 'btn-gold' : 'btn-ghost'}`}
                onClick={() => setFilter('all')}
              >
                All ({boards.length})
              </button>
              {user && (
                <button
                  type="button"
                  className={`btn btn-sm ${filter === 'mine' ? 'btn-gold' : 'btn-ghost'}`}
                  onClick={() => setFilter('mine')}
                >
                  My Boards ({myBoardsCount})
                </button>
              )}
              <button
                type="button"
                className={`btn btn-sm ${filter === 'public' ? 'btn-gold' : 'btn-ghost'}`}
                onClick={() => setFilter('public')}
              >
                Public ({communityPublicCount})
              </button>
              <button
                type="button"
                className={`btn btn-sm ${filter === 'builtin' ? 'btn-gold' : 'btn-ghost'}`}
                onClick={() => setFilter('builtin')}
              >
                Studio Classics
              </button>
            </div>
          </div>

          {visibleBoards.length === 0 ? (
            <div className="panel" style={{ textAlign: 'center', padding: '2.25rem 1.5rem' }}>
              <p style={{ margin: '0 0 1rem', color: 'var(--text-secondary)' }}>
                {filter === 'mine'
                  ? "You haven't created any custom boards yet."
                  : 'No boards in this category yet — be the first to publish a public board!'}
              </p>
              <button type="button" className="btn btn-gold" onClick={() => handleOpenStudio()}>
                <Plus size={16} /> {user ? 'Create Your First Board' : 'Sign In to Create a Board'}
              </button>
            </div>
          ) : (
            <div className="boards-grid">
              {visibleBoards.map((board) => {
                const totalClues = board.categories.reduce((acc, c) => acc + c.clues.length, 0);
                const isMine = Boolean(user && board.ownerId === user.uid);
                const isPrivate = board.visibility === 'private';

                return (
                  <article key={board.id} className="board-card">
                    <div>
                      <div className="board-card-meta">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                          {board.isBuiltIn ? (
                            'Studio Classic'
                          ) : isPrivate ? (
                            <>
                              <Lock size={12} /> Private (Only You)
                            </>
                          ) : (
                            <>
                              <Globe size={12} /> Public &middot; {board.ownerName || board.author || 'Community'}
                            </>
                          )}
                        </span>
                        <span style={{ color: 'var(--text-muted)' }}>
                          {board.categories.length} Cats &middot; {totalClues} Clues
                        </span>
                      </div>
                      <h3>{board.title}</h3>
                      <p>{board.description}</p>
                      <div className="board-cat-pills">
                        {board.categories.slice(0, 6).map((c) => (
                          <span key={c.id} className="board-cat-pill">
                            {c.title}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="board-card-actions">
                      <button
                        type="button"
                        id={`host-board-${board.id}`}
                        className="btn btn-gold"
                        disabled={creatingId !== null}
                        onClick={() => handleHostBoard(board)}
                      >
                        <Play size={16} />
                        {creatingId === board.id ? 'Creating...' : 'Host Game'}
                      </button>
                      {user && (
                        <button
                          type="button"
                          className="btn btn-ghost"
                          title={isMine ? 'Edit your board in Board Studio' : 'Remix a copy in Board Studio'}
                          onClick={() => onNavigate(`/studio?edit=${encodeURIComponent(board.id)}`)}
                        >
                          <Edit3 size={15} /> {isMine ? 'Edit' : 'Remix'}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <section className="how-it-works" aria-label="How Jeopardy Live Works">
          <div className="step-card">
            <div className="step-num">01 &middot; CAST TO TV</div>
            <h3 style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <Cast size={17} color="var(--gold)" /> Full-Screen Broadcast Stage
            </h3>
            <p>
              Launch the TV Board via Chrome Cast / Web Presentation API, HDMI pop-out window, or
              by entering the room code on any Smart TV browser.
            </p>
          </div>

          <div className="step-card">
            <div className="step-num">02 &middot; PHONE BUZZERS</div>
            <h3 style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <Zap size={17} color="var(--gold)" /> Instant Fair Lock-In
            </h3>
            <p>
              Guests scan the TV QR code to turn their phone into a haptic buzzer with authentic
              early-buzz lockout, Daily Double wagers, and Final Jeopardy answer pads.
            </p>
          </div>

          <div className="step-card">
            <div className="step-num">03 &middot; CLOUD BOARD STUDIO</div>
            <h3 style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <Layers size={17} color="var(--gold)" /> Public &amp; Private Boards
            </h3>
            <p>
              Sign in with Google or Email to build custom Jeopardy boards stored in Cloud
              Firestore—keep them Private under your account or mark them Public for everyone!
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
