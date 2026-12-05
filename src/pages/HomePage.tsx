import { useEffect, useState } from 'react';
import {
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
} from 'lucide-react';
import { signOutUser } from '../services/authService';
import { loadAllBoards } from '../services/boardStorage';
import { getBackendMode } from '../services/firebaseConfig';
import { createRoom, roomExists } from '../services/gameBackend';
import { soundEngine } from '../services/soundEngine';
import { PLAYER_COLORS, type AuthUser, type JeopardyBoard } from '../types/game';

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
      const hostId = `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      const savedName = localStorage.getItem('jeopardy_player_name')?.trim();
      const hostName = savedName || user?.displayName || 'Host';
      const hostColor = localStorage.getItem('jeopardy_player_color') || PLAYER_COLORS[0];

      const room = await createRoom(board, { id: hostId, name: hostName, color: hostColor });
      // Auto-join the host's device into the room as a player!
      sessionStorage.setItem(`jeopardy_player_id_${room.roomCode}`, hostId);
      onNavigate(`/room/${room.roomCode}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to create room.';
      setHostError(
        `Firestore error: ${msg}. Make sure your Cloud Firestore rules are published, or switch to Local Demo Mode in settings.`
      );
    } finally {
      setCreatingId(null);
    }
  };

  const handleJoinSubmit = async (target: 'room' | 'tv') => {
    const code = joinCode.trim().toUpperCase();
    if (code.length < 3) {
      setJoinError('Enter the 4-letter room code.');
      return;
    }
    setJoinError('');
    setCheckingJoin(true);
    try {
      const exists = await roomExists(code);
      if (!exists) {
        setJoinError(
          backendMode === 'local'
            ? `Room "${code}" not found in this browser.`
            : `Room "${code}" not found. Double-check the code.`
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
      {/* CLEAN, SINGLE-ROW MOBILE-FRIENDLY TOPBAR */}
      <header className="topbar">
        <button type="button" className="brand-btn" onClick={() => onNavigate('/')}>
          <span className="brand-mark">
            <img src="pwa-192x192.png" alt="Jeopardy Live icon" />
          </span>
          <span className="brand-title">
            JEOPARDY <span>LIVE</span>
          </span>
        </button>

        <div className="topbar-actions" style={{ flexWrap: 'nowrap' }}>
          {installPromptEvent && (
            <button
              type="button"
              id="pwa-install-btn"
              className="btn btn-ghost btn-sm hide-xs"
              onClick={onTriggerInstall}
            >
              <Download size={14} /> Install
            </button>
          )}

          <button
            type="button"
            id="nav-studio-btn"
            className="btn btn-sm"
            onClick={() => onNavigate('/studio')}
            title="Board Studio"
          >
            <Layers size={15} />
            <span className="hide-xs">Studio</span>
          </button>

          {user ? (
            <button
              type="button"
              id="nav-signout-btn"
              className="btn btn-ghost btn-sm"
              onClick={() => signOutUser()}
              title={`Signed in as ${user.displayName || user.email} — Click to sign out`}
            >
              <LogOut size={14} />
              <span className="hide-xs">{user.displayName?.split(' ')[0] || 'Sign Out'}</span>
            </button>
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

          <button
            type="button"
            id="firebase-status-btn"
            className="btn btn-ghost btn-icon"
            style={{ width: 34, height: 34 }}
            onClick={onOpenFirebaseModal}
            title={backendMode === 'local' ? 'Local Demo Mode (Click to configure)' : 'Firestore Live'}
            aria-label="Firebase Sync Settings"
          >
            <Database size={16} color={backendMode === 'firebase' ? 'var(--emerald-bright)' : 'var(--gold)'} />
          </button>
        </div>
      </header>

      <main className="container">
        {/* COMPACT HERO + JOIN CARD */}
        <section className="hero-section">
          <div>
            <p className="hero-kicker">Play Together &middot; Cast to TV or Mobile-Only</p>
            <h1 className="hero-heading">Phone Buzzers. Big Screen Board.</h1>
            <p className="hero-lead">
              Host right from your phone and play alongside your friends—cast the board to a Smart
              TV or keep it mobile-only. Daily Doubles randomize automatically so nobody gets
              spoiled.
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
                  {creatingId ? 'Creating...' : 'Host a Game'}
                </button>
              )}
              <button
                type="button"
                id="hero-studio-btn"
                className="btn btn-lg"
                onClick={() => handleOpenStudio()}
              >
                <Plus size={18} /> {user ? 'Custom Board' : 'Create Boards'}
              </button>
            </div>
            {hostError && (
              <p
                style={{
                  margin: '0.85rem 0 0',
                  padding: '0.7rem 0.9rem',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--crimson-soft)',
                  border: '1px solid hsla(354, 76%, 54%, 0.45)',
                  color: '#ffd6da',
                  fontSize: '0.84rem',
                  lineHeight: 1.5,
                }}
              >
                {hostError}
              </p>
            )}
          </div>

          <div className="panel join-quick-panel">
            <div>
              <h2>Join a Room</h2>
              <p style={{ margin: '0.25rem 0 0', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                Enter the 4-letter room code on a phone or Smart TV.
              </p>
            </div>

            <input
              id="home-room-code"
              type="text"
              className="input input-code"
              maxLength={6}
              placeholder="ABCD"
              aria-label="Room Code"
              value={joinCode}
              onChange={(e) => {
                setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                setJoinError('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleJoinSubmit('room');
              }}
            />

            {joinError && (
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--crimson)' }}>{joinError}</p>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.55rem' }}>
              <button
                type="button"
                id="join-as-buzzer-btn"
                className="btn btn-gold"
                disabled={checkingJoin}
                onClick={() => handleJoinSubmit('room')}
              >
                <Smartphone size={16} /> Join Phone
              </button>
              <button
                type="button"
                id="join-as-tv-btn"
                className="btn"
                disabled={checkingJoin}
                onClick={() => handleJoinSubmit('tv')}
              >
                <Tv size={16} /> TV Board
              </button>
            </div>
          </div>
        </section>

        {/* BOARDS CATALOG */}
        <section aria-labelledby="boards-heading">
          <div className="section-header">
            <div>
              <h2 id="boards-heading">Pick a Board</h2>
              <p>
                {user
                  ? 'Host your boards, public community boards, or studio classics.'
                  : 'Play any public or studio board as a guest — sign in to make your own.'}
              </p>
            </div>

            <div className="filter-pill-row">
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
                  Mine ({myBoardsCount})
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
                Classics
              </button>
            </div>
          </div>

          {visibleBoards.length === 0 ? (
            <div className="panel" style={{ textAlign: 'center', padding: '2rem 1.25rem' }}>
              <p style={{ margin: '0 0 1rem', color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                {filter === 'mine'
                  ? "You haven't created any boards yet."
                  : 'No public community boards here yet.'}
              </p>
              <button type="button" className="btn btn-gold" onClick={() => handleOpenStudio()}>
                <Plus size={16} /> {user ? 'Create Board' : 'Sign In to Create'}
              </button>
            </div>
          ) : (
            <div className="boards-grid">
              {visibleBoards.map((board) => {
                const isMine = Boolean(user && board.ownerId === user.uid);
                const isPrivate = board.visibility === 'private';

                return (
                  <article key={board.id} className="board-card">
                    <div>
                      <div className="board-card-meta">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                          {board.isBuiltIn ? (
                            'Studio Classic'
                          ) : isPrivate ? (
                            <>
                              <Lock size={12} /> Private
                            </>
                          ) : (
                            <>
                              <Globe size={12} /> Public &middot; {board.ownerName || 'Community'}
                            </>
                          )}
                        </span>
                        <span style={{ color: 'var(--text-muted)' }}>
                          {board.categories.length} Categories
                        </span>
                      </div>
                      <h3>{board.title}</h3>
                      <p>{board.description}</p>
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
                        {creatingId === board.id ? 'Starting...' : 'Host & Play'}
                      </button>
                      {user && (
                        <button
                          type="button"
                          className="btn btn-ghost"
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
      </main>
    </div>
  );
}
