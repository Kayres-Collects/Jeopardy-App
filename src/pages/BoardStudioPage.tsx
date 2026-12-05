import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Flag,
  Globe,
  Lock,
  LogIn,
  Play,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { PdfImportModal } from '../components/PdfImportModal';
import { createBlankBoard } from '../data/sampleBoards';
import { splitMultiAnswers } from '../services/answerMatcher';
import {
  deleteCustomBoard,
  exportBoardJson,
  loadAllBoards,
  saveCustomBoard,
  validateImportedBoard,
} from '../services/boardStorage';
import { createRoom } from '../services/gameBackend';
import type { AuthUser, BoardVisibility, Clue, JeopardyBoard } from '../types/game';

interface BoardStudioPageProps {
  initialEditId?: string | null;
  user: AuthUser | null;
  authReady: boolean;
  onOpenAuthModal: () => void;
  onNavigate: (path: string) => void;
}

function cloneAsMyCustom(source: JeopardyBoard, user: AuthUser): JeopardyBoard {
  const newId = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const ownerName = user.displayName || (user.email ? user.email.split('@')[0] : 'Creator');
  return {
    ...structuredClone(source),
    id: newId,
    title: source.isBuiltIn || source.ownerId !== user.uid ? `${source.title} (Remix)` : `${source.title} (Copy)`,
    ownerId: user.uid,
    ownerName,
    author: ownerName,
    visibility: 'private',
    isBuiltIn: false,
    updatedAt: Date.now(),
  };
}

export function BoardStudioPage({
  initialEditId,
  user,
  authReady,
  onOpenAuthModal,
  onNavigate,
}: BoardStudioPageProps) {
  const [boards, setBoards] = useState<JeopardyBoard[]>([]);
  const [draft, setDraft] = useState<JeopardyBoard>(() => createBlankBoard());
  const [editingCell, setEditingCell] = useState<{ catIdx: number; clueIdx: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [showPdfModal, setShowPdfModal] = useState(false);
  const [showMultiFlagsModal, setShowMultiFlagsModal] = useState(false);
  const [flagPeekClueIds, setFlagPeekClueIds] = useState<Record<string, boolean>>({});
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const flashStatus = (msg: string) => {
    setErrorMsg('');
    setStatusMsg(msg);
    window.setTimeout(() => setStatusMsg((curr) => (curr === msg ? '' : curr)), 3200);
  };

  useEffect(() => {
    if (!user) return;
    const ownerName = user.displayName || (user.email ? user.email.split('@')[0] : 'Creator');
    loadAllBoards(user).then((list) => {
      setBoards(list);
      if (initialEditId) {
        const found = list.find((b) => b.id === initialEditId);
        if (found) {
          if (found.ownerId === user.uid && !found.isBuiltIn) {
            setDraft(structuredClone(found));
          } else {
            setDraft(cloneAsMyCustom(found, user));
          }
          return;
        }
      }
      const firstMine = list.find((b) => !b.isBuiltIn && b.ownerId === user.uid);
      if (firstMine) {
        setDraft(structuredClone(firstMine));
      } else {
        setDraft(createBlankBoard('My Custom Jeopardy Board', { uid: user.uid, name: ownerName }));
      }
    });
  }, [initialEditId, user]);

  // GUEST GATE — Guests can play public boards, but must sign in to create or edit custom boards
  if (!authReady) {
    return (
      <div className="app-shell">
        <main className="container" style={{ textAlign: 'center', paddingTop: '5rem' }}>
          <p style={{ color: 'var(--text-secondary)' }}>Checking account session...</p>
        </main>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="app-shell">
        <header className="topbar">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate('/')}>
            <ArrowLeft size={15} /> Back to Home
          </button>
          <span className="brand-title" style={{ fontSize: '1.35rem' }}>
            BOARD <span>STUDIO</span>
          </span>
        </header>

        <main className="container" style={{ display: 'flex', justifyContent: 'center', paddingTop: '4rem' }}>
          <div
            className="panel"
            style={{
              maxWidth: 500,
              width: '100%',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '1rem',
              padding: '2.25rem 1.75rem',
            }}
          >
            <div
              style={{
                width: 56,
                height: 56,
                borderRadius: '50%',
                background: 'var(--gold-soft)',
                border: '1px solid var(--border-gold)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--gold)',
              }}
            >
              <Lock size={26} />
            </div>

            <h1 style={{ fontFamily: 'var(--font-display)', fontSize: '2.1rem', margin: 0, textTransform: 'uppercase' }}>
              Sign In to Create Custom Boards
            </h1>

            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.94rem', lineHeight: 1.6 }}>
              Guests can host and play all built-in and public community boards right away. Sign in
              with <strong>Google</strong> or <strong>Email &amp; Password</strong> to create custom
              boards, save them to Cloud Firestore, and choose whether they are{' '}
              <strong>Public</strong> or <strong>Private</strong>.
            </p>

            <div style={{ display: 'flex', gap: '0.7rem', marginTop: '0.5rem', flexWrap: 'wrap', justifyContent: 'center' }}>
              <button
                type="button"
                id="studio-gate-signin-btn"
                className="btn btn-gold btn-lg"
                onClick={onOpenAuthModal}
              >
                <LogIn size={18} /> Sign In / Create Account
              </button>
              <button type="button" className="btn btn-lg" onClick={() => onNavigate('/')}>
                Browse Public Boards
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const ownerName = user.displayName || (user.email ? user.email.split('@')[0] : 'Creator');

  const handleSave = async (): Promise<JeopardyBoard | null> => {
    setSaving(true);
    setErrorMsg('');
    try {
      const toSave: JeopardyBoard =
        draft.isBuiltIn || (draft.ownerId && draft.ownerId !== user.uid)
          ? cloneAsMyCustom(draft, user)
          : { ...draft, ownerId: user.uid, ownerName, isBuiltIn: false };
      const saved = await saveCustomBoard(toSave, user);
      setDraft(structuredClone(saved));
      const refreshed = await loadAllBoards(user);
      setBoards(refreshed);
      flashStatus(
        saved.visibility === 'public'
          ? 'Saved to Firestore (Public)!'
          : 'Saved to Firestore (Private)!'
      );
      return saved;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save board to Firestore.');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleHostNow = async () => {
    const saved = await handleSave();
    if (!saved) return;
    const hostId = `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const hostColor = localStorage.getItem('jeopardy_player_color') || '#e0a426';
    const room = await createRoom(saved, { id: hostId, name: ownerName, color: hostColor });
    sessionStorage.setItem(`jeopardy_player_id_${room.roomCode}`, hostId);
    onNavigate(`/room/${room.roomCode}`);
  };

  const handleDeleteBoard = async (id: string) => {
    setErrorMsg('');
    try {
      await deleteCustomBoard(id, user);
      const refreshed = await loadAllBoards(user);
      setBoards(refreshed);
      if (draft.id === id) {
        setDraft(createBlankBoard('My Custom Jeopardy Board', { uid: user.uid, name: ownerName }));
      }
      flashStatus('Board deleted from Firestore.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not delete board.');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const valid = validateImportedBoard(parsed, user);
      if (!valid) {
        setErrorMsg('Invalid JSON board format.');
        return;
      }
      const saved = await saveCustomBoard(valid, user);
      setDraft(structuredClone(saved));
      setBoards(await loadAllBoards(user));
      flashStatus(`Imported "${saved.title}" to your account!`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not import JSON board.');
    } finally {
      e.target.value = '';
    }
  };

  const setVisibility = (visibility: BoardVisibility) => {
    setDraft((prev) => ({ ...prev, visibility }));
  };

  const updateCategoryTitle = (catIdx: number, title: string) => {
    setDraft((prev) => {
      const next = structuredClone(prev);
      next.categories[catIdx].title = title.toUpperCase();
      return next;
    });
  };

  const updateClue = (catIdx: number, clueIdx: number, patch: Partial<Clue>) => {
    setDraft((prev) => {
      const next = structuredClone(prev);
      next.categories[catIdx].clues[clueIdx] = {
        ...next.categories[catIdx].clues[clueIdx],
        ...patch,
      };
      return next;
    });
  };

  const applyValueScale = (base: number) => {
    setDraft((prev) => {
      const next = structuredClone(prev);
      next.categories.forEach((cat) => {
        cat.clues.forEach((cl, rIdx) => {
          cl.value = base * (rIdx + 1);
        });
      });
      return next;
    });
    flashStatus(`Updated clue values to $${base}–$${base * 5}.`);
  };

  const addCategory = () => {
    if (draft.categories.length >= 6) return;
    setDraft((prev) => {
      const next = structuredClone(prev);
      const rowCount = next.categories[0]?.clues.length || 5;
      const cIdx = next.categories.length;
      next.categories.push({
        id: `${next.id}-cat-${Date.now()}`,
        title: `CATEGORY ${cIdx + 1}`,
        clues: Array.from({ length: rowCount }, (_, rIdx) => ({
          id: `${next.id}-${Date.now()}-${rIdx}`,
          value: (rIdx + 1) * 200,
          clue: '',
          answer: '',
        })),
      });
      return next;
    });
  };

  const removeCategory = (catIdx: number) => {
    if (draft.categories.length <= 3) return;
    setDraft((prev) => {
      const next = structuredClone(prev);
      next.categories.splice(catIdx, 1);
      return next;
    });
  };

  const myBoards = boards.filter((b) => !b.isBuiltIn && b.ownerId === user.uid);
  const templateBoards = boards.filter((b) => b.isBuiltIn || b.ownerId !== user.uid);

  const totalClues = draft.categories.reduce((acc, c) => acc + c.clues.length, 0);
  const filledClues = draft.categories.reduce(
    (acc, c) => acc + c.clues.filter((cl) => cl.clue.trim() && cl.answer.trim()).length,
    0
  );

  const activeClueObj =
    editingCell && draft.categories[editingCell.catIdx]?.clues[editingCell.clueIdx]
      ? draft.categories[editingCell.catIdx].clues[editingCell.clueIdx]
      : null;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.8rem' }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onNavigate('/')}>
            <ArrowLeft size={15} /> Home
          </button>
          <span className="brand-title" style={{ fontSize: '1.35rem' }}>
            BOARD <span>STUDIO</span>
          </span>
        </div>

        <div className="topbar-actions">
          {statusMsg && (
            <span className="status-chip live">
              <CheckCircle2 size={14} /> {statusMsg}
            </span>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={handleImportFile}
          />
          <button
            type="button"
            id="studio-import-pdf-btn"
            className="btn btn-sm"
            onClick={() => setShowPdfModal(true)}
            title="Import a JeopardyLabs printable PDF"
          >
            <FileText size={14} /> Import PDF
          </button>
          <button type="button" className="btn btn-sm" onClick={() => fileInputRef.current?.click()}>
            <Upload size={14} /> JSON
          </button>
          <button type="button" className="btn btn-sm" onClick={() => exportBoardJson(draft)}>
            <Download size={14} /> Export JSON
          </button>
          <button type="button" id="studio-save-btn" className="btn btn-sm" disabled={saving} onClick={handleSave}>
            <Save size={14} /> {saving ? 'Saving...' : 'Save to Cloud'}
          </button>
          <button type="button" id="studio-host-btn" className="btn btn-gold btn-sm" disabled={saving} onClick={handleHostNow}>
            <Play size={14} /> Save &amp; Host
          </button>
        </div>
      </header>

      <main className="container">
        {errorMsg && (
          <div
            style={{
              marginBottom: '1rem',
              padding: '0.8rem 1rem',
              borderRadius: 'var(--radius-sm)',
              background: 'var(--crimson-soft)',
              border: '1px solid hsla(354, 76%, 54%, 0.45)',
              color: '#ffd6da',
              fontSize: '0.88rem',
            }}
          >
            {errorMsg}
          </div>
        )}

        <div className="studio-layout">
          {/* LEFT SIDEBAR: MY BOARDS + REMIXABLE TEMPLATES */}
          <aside className="panel" style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '1.35rem', margin: 0, textTransform: 'uppercase' }}>
                  My Boards ({myBoards.length})
                </h2>
                <button
                  type="button"
                  id="studio-new-board-btn"
                  className="btn btn-gold btn-sm"
                  onClick={() =>
                    setDraft(createBlankBoard('My Custom Jeopardy Board', { uid: user.uid, name: ownerName }))
                  }
                >
                  <Plus size={14} /> New
                </button>
              </div>

              <div className="studio-sidebar-list">
                {myBoards.length === 0 ? (
                  <p style={{ margin: '0.25rem 0 0', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    No saved boards yet. Edit on the right and click Save to Cloud!
                  </p>
                ) : (
                  myBoards.map((b) => {
                    const isSelected = draft.id === b.id;
                    return (
                      <div
                        key={b.id}
                        className={`studio-board-item ${isSelected ? 'active' : ''}`}
                        style={{ position: 'relative' }}
                      >
                        <button
                          type="button"
                          onClick={() => setDraft(structuredClone(b))}
                          style={{
                            background: 'none',
                            border: 'none',
                            padding: 0,
                            textAlign: 'left',
                            width: '100%',
                          }}
                        >
                          <div style={{ fontWeight: 700, fontSize: '0.9rem', paddingRight: '3.2rem' }}>
                            {b.title}
                          </div>
                          <div
                            style={{
                              fontSize: '0.73rem',
                              color: b.visibility === 'public' ? 'var(--emerald-bright)' : 'var(--gold)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.25rem',
                            }}
                          >
                            {b.visibility === 'public' ? <Globe size={11} /> : <Lock size={11} />}
                            {b.visibility === 'public' ? 'Public' : 'Private'}
                          </div>
                        </button>

                        <div style={{ position: 'absolute', top: '0.55rem', right: '0.5rem', display: 'flex', gap: '0.2rem' }}>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            style={{ padding: '0.25rem' }}
                            title="Duplicate board"
                            onClick={() => {
                              setDraft(cloneAsMyCustom(b, user));
                              flashStatus('Duplicated board into editor.');
                            }}
                          >
                            <Copy size={13} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            style={{ padding: '0.25rem', color: 'var(--crimson)' }}
                            title="Delete board"
                            onClick={() => handleDeleteBoard(b.id)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '0.95rem' }}>
              <h3 style={{ fontFamily: 'var(--font-display)', fontSize: '1.1rem', margin: 0, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-secondary)' }}>
                Remix Public &amp; Studio Boards
              </h3>
              <div className="studio-sidebar-list">
                {templateBoards.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    className="studio-board-item"
                    onClick={() => {
                      setDraft(cloneAsMyCustom(b, user));
                      flashStatus(`Loaded remix copy of "${b.title}".`);
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: '0.86rem' }}>{b.title}</div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                      {b.isBuiltIn ? 'Studio Classic' : `Public by ${b.ownerName || 'Community'}`} &middot; Click to Remix
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </aside>

          {/* RIGHT MAIN EDITOR */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
            <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                <div>
                  <h1 style={{ fontFamily: 'var(--font-display)', fontSize: '1.85rem', margin: 0, textTransform: 'uppercase' }}>
                    Custom Jeopardy Board Editor
                  </h1>
                  <p style={{ margin: '0.2rem 0 0', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                    {filledClues} of {totalClues} clues completed &middot; Signed in as <strong>{ownerName}</strong>
                  </p>
                </div>

                {/* PUBLIC vs PRIVATE VISIBILITY TOGGLE */}
                <div
                  style={{
                    display: 'inline-flex',
                    padding: '0.25rem',
                    borderRadius: 'var(--radius-sm)',
                    background: 'hsl(224, 54%, 9%)',
                    border: '1px solid var(--border-medium)',
                    gap: '0.25rem',
                  }}
                  role="group"
                  aria-label="Board visibility"
                >
                  <button
                    type="button"
                    id="visibility-private-btn"
                    className={`btn btn-sm ${draft.visibility !== 'public' ? 'btn-gold' : 'btn-ghost'}`}
                    style={{ border: 'none' }}
                    onClick={() => setVisibility('private')}
                    title="Only visible under your account"
                  >
                    <Lock size={14} /> Private
                  </button>
                  <button
                    type="button"
                    id="visibility-public-btn"
                    className={`btn btn-sm ${draft.visibility === 'public' ? 'btn-emerald' : 'btn-ghost'}`}
                    style={{ border: 'none' }}
                    onClick={() => setVisibility('public')}
                    title="Anyone (including guests) can play this board"
                  >
                    <Globe size={14} /> Public
                  </button>
                </div>
              </div>

              <div
                style={{
                  fontSize: '0.82rem',
                  color: 'var(--text-secondary)',
                  padding: '0.55rem 0.85rem',
                  borderRadius: 'var(--radius-sm)',
                  background: 'hsl(224, 52%, 9%)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '0.5rem',
                }}
              >
                <span>
                  {draft.visibility === 'public' ? (
                    <>
                      <strong style={{ color: 'var(--emerald-bright)' }}>Public Board:</strong> Anyone
                      (including guests) can browse and host this board. Only you can edit or delete it.
                    </>
                  ) : (
                    <>
                      <strong style={{ color: 'var(--gold)' }}>Private Board:</strong> Only visible
                      under your account. You can still host it live for friends via room code!
                    </>
                  )}
                </span>

                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                  {(() => {
                    const flaggedCount = draft.categories.reduce(
                      (acc, c) =>
                        acc + c.clues.filter((cl) => splitMultiAnswers(cl.answer).length >= 2).length,
                      0
                    );
                    return flaggedCount > 0 ? (
                      <button
                        type="button"
                        id="studio-multi-flags-btn"
                        className="btn btn-gold btn-sm"
                        onClick={() => setShowMultiFlagsModal(true)}
                        title="Configure required answer counts for comma-separated answers without seeing answers"
                      >
                        <Flag size={13} /> Multi-Answers ({flaggedCount})
                      </button>
                    ) : null;
                  })()}
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => applyValueScale(200)}>
                    $200–$1000
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => applyValueScale(400)}>
                    $400–$2000
                  </button>
                  {draft.categories.length < 6 && (
                    <button type="button" className="btn btn-sm" onClick={addCategory}>
                      <Plus size={14} /> Add Category
                    </button>
                  )}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.3fr)', gap: '0.85rem' }}>
                <div className="field">
                  <label htmlFor="studio-board-title">Board Title</label>
                  <input
                    id="studio-board-title"
                    type="text"
                    className="input"
                    value={draft.title}
                    onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                    placeholder="e.g. Friday Night Movie Trivia"
                  />
                </div>
                <div className="field">
                  <label htmlFor="studio-board-desc">Short Description</label>
                  <input
                    id="studio-board-desc"
                    type="text"
                    className="input"
                    value={draft.description}
                    onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                    placeholder="What makes this board fun?"
                  />
                </div>
              </div>

              {/* INTERACTIVE VISUAL BOARD GRID */}
              <div
                className="studio-editor-grid"
                style={{
                  gridTemplateColumns: `repeat(${draft.categories.length}, minmax(96px, 1fr))`,
                  paddingTop: '0.45rem',
                  paddingRight: '0.45rem',
                }}
              >
                {draft.categories.map((cat, catIdx) => (
                  <div key={cat.id} style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                    <div style={{ position: 'relative' }}>
                      <input
                        type="text"
                        className="input"
                        value={cat.title}
                        onChange={(e) => updateCategoryTitle(catIdx, e.target.value)}
                        aria-label={`Category ${catIdx + 1} title`}
                        style={{
                          textAlign: 'center',
                          fontFamily: 'var(--font-display)',
                          fontWeight: 800,
                          fontSize: '0.98rem',
                          letterSpacing: '0.05em',
                          padding: '0.55rem 0.45rem',
                          background: 'hsl(226, 68%, 17%)',
                        }}
                      />
                      {draft.categories.length > 3 && (
                        <button
                          type="button"
                          title="Remove category"
                          onClick={() => removeCategory(catIdx)}
                          style={{
                            position: 'absolute',
                            top: -6,
                            right: -6,
                            width: 20,
                            height: 20,
                            borderRadius: '50%',
                            background: 'hsl(224, 50%, 14%)',
                            border: '1px solid var(--border-medium)',
                            color: 'var(--text-secondary)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            padding: 0,
                          }}
                        >
                          <X size={11} />
                        </button>
                      )}
                    </div>

                    {cat.clues.map((clue, clueIdx) => {
                      const hasContent = Boolean(clue.clue.trim() && clue.answer.trim());
                      const multiItems = splitMultiAnswers(clue.answer);
                      const multiReq =
                        multiItems.length >= 2
                          ? Math.min(multiItems.length, Math.max(1, clue.requiredAnswerCount || 1))
                          : 0;
                      return (
                        <button
                          key={clue.id}
                          type="button"
                          id={`studio-cell-${catIdx}-${clueIdx}`}
                          className={`studio-cell-btn ${hasContent ? '' : 'empty'}`}
                          onClick={() => setEditingCell({ catIdx, clueIdx })}
                        >
                          {multiItems.length >= 2 && (
                            <span
                              title={`Multi-answer clue: requires ${multiReq} of ${multiItems.length} answers`}
                              style={{
                                position: 'absolute',
                                top: 4,
                                left: 5,
                                fontSize: '0.58rem',
                                fontWeight: 800,
                                padding: '1px 4px',
                                borderRadius: 4,
                                background: 'var(--emerald)',
                                color: 'hsl(156, 85%, 7%)',
                              }}
                            >
                              {multiReq}/{multiItems.length}
                            </span>
                          )}
                          <span className="studio-cell-val">${clue.value}</span>
                          <span className="studio-cell-preview">
                            {hasContent ? clue.clue : '+ Add clue'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            </section>

            {/* FINAL JEOPARDY EDITOR */}
            <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Sparkles size={18} color="var(--gold)" />
                <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '1.45rem', margin: 0, textTransform: 'uppercase' }}>
                  Final Jeopardy Clue
                </h2>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '0.85rem' }}>
                <div className="field">
                  <label htmlFor="final-cat-input">Final Category</label>
                  <input
                    id="final-cat-input"
                    type="text"
                    className="input"
                    value={draft.finalJeopardy.category}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        finalJeopardy: { ...draft.finalJeopardy, category: e.target.value.toUpperCase() },
                      })
                    }
                  />
                </div>
                <div className="field">
                  <label htmlFor="final-ans-input">Correct Response</label>
                  <input
                    id="final-ans-input"
                    type="text"
                    className="input"
                    value={draft.finalJeopardy.answer}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        finalJeopardy: { ...draft.finalJeopardy, answer: e.target.value },
                      })
                    }
                    placeholder="What is...?"
                  />
                </div>
              </div>

              <div className="field">
                <label htmlFor="final-clue-input">Final Clue Text</label>
                <textarea
                  id="final-clue-input"
                  className="textarea"
                  rows={2}
                  value={draft.finalJeopardy.clue}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      finalJeopardy: { ...draft.finalJeopardy, clue: e.target.value },
                    })
                  }
                  placeholder="Write a dramatic Final Jeopardy clue..."
                />
              </div>
            </section>
          </div>
        </div>
      </main>

      {/* CLUE EDITOR MODAL */}
      {editingCell && activeClueObj && (
        <div className="modal-backdrop" onClick={() => setEditingCell(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>
                {draft.categories[editingCell.catIdx].title} &middot; ${activeClueObj.value}
              </h3>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                onClick={() => setEditingCell(null)}
                aria-label="Close clue editor"
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '0.85rem', alignItems: 'end' }}>
                <div className="field">
                  <label htmlFor="edit-clue-value">Dollar Value ($)</label>
                  <input
                    id="edit-clue-value"
                    type="number"
                    className="input"
                    min={100}
                    step={100}
                    value={activeClueObj.value}
                    onChange={(e) =>
                      updateClue(editingCell.catIdx, editingCell.clueIdx, {
                        value: Math.max(100, Number(e.target.value) || 200),
                      })
                    }
                  />
                </div>

                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    padding: '0.72rem 0.95rem',
                    borderRadius: 'var(--radius-sm)',
                    background: activeClueObj.isDailyDouble ? 'var(--gold-soft)' : 'hsl(224, 52%, 9%)',
                    border: `1px solid ${activeClueObj.isDailyDouble ? 'var(--border-gold)' : 'var(--border-medium)'}`,
                    cursor: 'pointer',
                    fontSize: '0.86rem',
                    fontWeight: 700,
                    color: activeClueObj.isDailyDouble ? 'var(--gold-bright)' : 'var(--text-secondary)',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={Boolean(activeClueObj.isDailyDouble)}
                    onChange={(e) =>
                      updateClue(editingCell.catIdx, editingCell.clueIdx, {
                        isDailyDouble: e.target.checked,
                      })
                    }
                  />
                  Daily Double
                </label>
              </div>

              <div className="field">
                <label htmlFor="edit-clue-text">Clue (Shown on TV)</label>
                <textarea
                  id="edit-clue-text"
                  className="textarea"
                  rows={3}
                  value={activeClueObj.clue}
                  onChange={(e) =>
                    updateClue(editingCell.catIdx, editingCell.clueIdx, { clue: e.target.value })
                  }
                  placeholder="Write the clue players will see on the TV..."
                  autoFocus
                />
              </div>

              <div className="field">
                <label htmlFor="edit-clue-answer">
                  Correct Answer (separate multiple answers with commas)
                </label>
                <input
                  id="edit-clue-answer"
                  type="text"
                  className="input"
                  value={activeClueObj.answer}
                  onChange={(e) => {
                    const nextAns = e.target.value;
                    const parts = splitMultiAnswers(nextAns);
                    updateClue(editingCell.catIdx, editingCell.clueIdx, {
                      answer: nextAns,
                      requiredAnswerCount:
                        parts.length >= 2
                          ? Math.min(parts.length, Math.max(1, activeClueObj.requiredAnswerCount || 1))
                          : undefined,
                    });
                  }}
                  placeholder="e.g. Tokyo  or  Mercury, Venus, Earth"
                />
              </div>

              {/* AUTO POP-UP WHEN ANSWER HAS COMMAS SPLITTING MULTIPLE ANSWERS */}
              {(() => {
                const multiParts = splitMultiAnswers(activeClueObj.answer);
                if (multiParts.length < 2) return null;
                const currentReq = Math.min(
                  multiParts.length,
                  Math.max(1, activeClueObj.requiredAnswerCount || 1)
                );
                return (
                  <div
                    id="multi-answer-count-box"
                    style={{
                      padding: '0.75rem 0.9rem',
                      borderRadius: 'var(--radius-sm)',
                      background: 'var(--gold-soft)',
                      border: '1px solid var(--border-gold)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.5rem',
                    }}
                  >
                    <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--gold-bright)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                      {multiParts.length} Answers Detected &mdash; How many must a player get right?
                    </div>
                    <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                      {Array.from({ length: multiParts.length }, (_, idx) => idx + 1).map((n) => (
                        <button
                          key={n}
                          type="button"
                          className={`btn btn-sm ${currentReq === n ? 'btn-gold' : 'btn-ghost'}`}
                          onClick={() =>
                            updateClue(editingCell.catIdx, editingCell.clueIdx, {
                              requiredAnswerCount: n,
                            })
                          }
                        >
                          {n === 1 ? 'Any 1' : n === multiParts.length ? `All ${n}` : `At least ${n}`}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}

              <div className="field">
                <label htmlFor="edit-clue-image">Optional Image URL (Visual Clue on TV)</label>
                <input
                  id="edit-clue-image"
                  type="url"
                  className="input"
                  value={activeClueObj.imageUrl || ''}
                  onChange={(e) =>
                    updateClue(editingCell.catIdx, editingCell.clueIdx, {
                      imageUrl: e.target.value.trim() || undefined,
                    })
                  }
                  placeholder="https://example.com/photo.jpg"
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.4rem' }}>
                <button
                  type="button"
                  id="edit-clue-done-btn"
                  className="btn btn-gold"
                  onClick={() => setEditingCell(null)}
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SPOILER-FREE MULTI-ANSWER FLAGS MODAL */}
      {showMultiFlagsModal && (
        <div className="modal-backdrop" onClick={() => setShowMultiFlagsModal(false)}>
          <div className="modal-card" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Flag size={20} color="var(--gold)" />
                <h3>Multi-Answer Flags (Spoiler-Free)</h3>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                onClick={() => setShowMultiFlagsModal(false)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <p style={{ margin: '0 0 0.9rem', fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              These tiles have comma-separated answers. Pick how many answers a player must get right
              without revealing any answers!
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', maxHeight: '55dvh', overflowY: 'auto' }}>
              {draft.categories.flatMap((cat, catIdx) =>
                cat.clues.map((cl, clueIdx) => {
                  const parts = splitMultiAnswers(cl.answer);
                  if (parts.length < 2) return null;
                  const req = Math.min(parts.length, Math.max(1, cl.requiredAnswerCount || 1));
                  const peek = Boolean(flagPeekClueIds[cl.id]);
                  return (
                    <div
                      key={cl.id}
                      style={{
                        padding: '0.65rem 0.75rem',
                        borderRadius: 'var(--radius-sm)',
                        background: 'hsl(224, 52%, 9%)',
                        border: '1px solid var(--border-subtle)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.45rem',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.82rem', fontWeight: 700 }}>
                          <span style={{ color: 'var(--gold)' }}>{cat.title}</span> &middot; ${cl.value}{' '}
                          <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>
                            ({parts.length} answers)
                          </span>
                        </span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ padding: '0.18rem 0.45rem', fontSize: '0.72rem' }}
                          onClick={() =>
                            setFlagPeekClueIds((prev) => ({ ...prev, [cl.id]: !prev[cl.id] }))
                          }
                        >
                          {peek ? 'Hide Clue' : 'Peek Clue Only'}
                        </button>
                      </div>

                      {peek && (
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontStyle: 'italic' }}>
                          Clue: &ldquo;{cl.clue}&rdquo;
                        </div>
                      )}

                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>Need right:</span>
                        {Array.from({ length: parts.length }, (_, idx) => idx + 1).map((n) => (
                          <button
                            key={n}
                            type="button"
                            className={`btn btn-sm ${req === n ? 'btn-gold' : 'btn-ghost'}`}
                            style={{ padding: '0.22rem 0.55rem', fontSize: '0.74rem' }}
                            onClick={() => updateClue(catIdx, clueIdx, { requiredAnswerCount: n })}
                          >
                            {n === 1 ? 'Any 1' : n === parts.length ? `All ${n}` : n}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1rem' }}>
              <button
                type="button"
                className="btn btn-gold"
                onClick={() => setShowMultiFlagsModal(false)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {showPdfModal && (
        <PdfImportModal
          user={user}
          onImportBoard={(imported) => {
            setDraft(structuredClone(imported));
            flashStatus(`Imported "${imported.title}"! Review & click Save to Cloud.`);
          }}
          onClose={() => setShowPdfModal(false)}
        />
      )}
    </div>
  );
}
