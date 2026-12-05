import { useRef, useState } from 'react';
import { ArrowLeftRight, CheckCircle2, Eye, EyeOff, FileText, Flag, Upload, X } from 'lucide-react';
import { splitMultiAnswers } from '../services/answerMatcher';
import {
  importBoardFromPastedText,
  importBoardFromPdfFile,
  swapBoardCluesAndAnswers,
  type PdfImportResult,
} from '../services/pdfBoardImporter';
import type { AuthUser, JeopardyBoard } from '../types/game';

interface PdfImportModalProps {
  user: AuthUser | null;
  onImportBoard: (board: JeopardyBoard) => void;
  onClose: () => void;
}

export function PdfImportModal({ user, onImportBoard, onClose }: PdfImportModalProps) {
  const [tab, setTab] = useState<'pdf' | 'paste'>('pdf');
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState('');
  const [pastedText, setPastedText] = useState('');
  const [result, setResult] = useState<PdfImportResult | null>(null);
  const [swapped, setSwapped] = useState(false);
  const [showSamples, setShowSamples] = useState(false);
  const [revealedClueIds, setRevealedClueIds] = useState<Record<string, boolean>>({});
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFile = async (file: File) => {
    setError('');
    setResult(null);
    setSwapped(false);
    setShowSamples(false);
    setRevealedClueIds({});
    setParsing(true);
    try {
      const parsed = await importBoardFromPdfFile(file, user);
      setResult(parsed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse PDF.');
    } finally {
      setParsing(false);
    }
  };

  const handleParsePaste = () => {
    setError('');
    setResult(null);
    setSwapped(false);
    setShowSamples(false);
    setRevealedClueIds({});
    try {
      const parsed = importBoardFromPastedText(pastedText, user);
      setResult(parsed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse text.');
    }
  };

  const handleSwap = () => {
    if (!result) return;
    setResult({
      ...result,
      board: swapBoardCluesAndAnswers(result.board),
    });
    setSwapped((s) => !s);
  };

  const setRequiredCount = (catIdx: number, clueIdx: number, count: number) => {
    if (!result) return;
    const nextBoard = structuredClone(result.board);
    nextBoard.categories[catIdx].clues[clueIdx].requiredAnswerCount = count;
    setResult({ ...result, board: nextBoard });
  };

  const handleConfirm = () => {
    if (!result) return;
    onImportBoard(result.board);
    onClose();
  };

  // Detect all comma-separated multi-answer clues (WITHOUT revealing the answers!)
  const multiAnswerFlags: Array<{
    catIdx: number;
    clueIdx: number;
    clueId: string;
    catTitle: string;
    value: number;
    clueText: string;
    optionCount: number;
    requiredCount: number;
  }> = [];

  if (result) {
    result.board.categories.forEach((cat, catIdx) => {
      cat.clues.forEach((cl, clueIdx) => {
        const parts = splitMultiAnswers(cl.answer);
        if (parts.length >= 2) {
          multiAnswerFlags.push({
            catIdx,
            clueIdx,
            clueId: cl.id,
            catTitle: cat.title,
            value: cl.value,
            clueText: cl.clue,
            optionCount: parts.length,
            requiredCount: Math.min(parts.length, Math.max(1, cl.requiredAnswerCount || 1)),
          });
        }
      });
    });
  }

  const sampleClues =
    result?.board.categories
      .flatMap((cat) =>
        cat.clues
          .filter((cl) => cl.clue.trim() || cl.answer.trim())
          .slice(0, 1)
          .map((cl) => ({ cat: cat.title, value: cl.value, clue: cl.clue, answer: cl.answer }))
      )
      .slice(0, 3) || [];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
            <FileText size={21} color="var(--gold)" />
            <h2>Import JeopardyLabs PDF</h2>
          </div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <p style={{ margin: '0 0 1rem', fontSize: '0.86rem', lineHeight: 1.55, color: 'var(--text-secondary)' }}>
          Upload any <strong>JeopardyLabs Print PDF</strong> (Grid or Answer Key) to build a board
          instantly. Answers stay <strong>hidden by default</strong> so you can play too!
        </p>

        {/* Tabs */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '0.4rem',
            padding: '0.25rem',
            borderRadius: 'var(--radius-sm)',
            background: 'hsl(224, 54%, 9%)',
            border: '1px solid var(--border-subtle)',
            marginBottom: '1rem',
          }}
        >
          <button
            type="button"
            className={`btn btn-sm ${tab === 'pdf' ? '' : 'btn-ghost'}`}
            style={{ border: 'none' }}
            onClick={() => {
              setTab('pdf');
              setError('');
            }}
          >
            Upload PDF File
          </button>
          <button
            type="button"
            className={`btn btn-sm ${tab === 'paste' ? '' : 'btn-ghost'}`}
            style={{ border: 'none' }}
            onClick={() => {
              setTab('paste');
              setError('');
            }}
          >
            Paste Print Text
          </button>
        </div>

        {tab === 'pdf' ? (
          <div>
            <input
              ref={fileRef}
              type="file"
              accept=".pdf,application/pdf"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFile(f);
                e.target.value = '';
              }}
            />

            <button
              type="button"
              id="pdf-upload-dropzone"
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files?.[0];
                if (f && (f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'))) {
                  handleFile(f);
                } else {
                  setError('Please drop a .pdf file.');
                }
              }}
              disabled={parsing}
              style={{
                width: '100%',
                padding: '1.65rem 1.2rem',
                borderRadius: 'var(--radius-md)',
                border: '2px dashed var(--border-gold)',
                background: 'hsl(224, 52%, 10%)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '0.5rem',
                textAlign: 'center',
              }}
            >
              <Upload size={26} color="var(--gold)" />
              <strong style={{ fontSize: '0.95rem' }}>
                {parsing ? 'Reading PDF...' : 'Tap to Choose a JeopardyLabs PDF (or Drag & Drop)'}
              </strong>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                Supports Grid &amp; Answer Key PDFs &middot; Spoiler-free import
              </span>
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
            <textarea
              id="paste-jeopardylabs-text"
              className="textarea"
              rows={5}
              placeholder="Paste text copied from JeopardyLabs Print / Answer Key..."
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
            />
            <button
              type="button"
              className="btn"
              disabled={!pastedText.trim()}
              onClick={handleParsePaste}
            >
              Parse Pasted Text
            </button>
          </div>
        )}

        {error && (
          <p style={{ margin: '0.85rem 0 0', fontSize: '0.84rem', color: 'var(--crimson)', lineHeight: 1.5 }}>
            {error}
          </p>
        )}

        {/* PARSED PREVIEW (SPOILER-FREE BY DEFAULT) */}
        {result && (
          <div
            style={{
              marginTop: '1rem',
              padding: '0.95rem 1rem',
              borderRadius: 'var(--radius-md)',
              background: 'hsl(224, 52%, 9%)',
              border: '1px solid hsla(152, 66%, 44%, 0.35)',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.8rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', color: 'var(--emerald-bright)', fontWeight: 700, fontSize: '0.88rem' }}>
                <CheckCircle2 size={16} />
                {result.stats.categoriesCount} categories &middot; {result.stats.cluesCount} clues imported
              </div>
              <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  id="pdf-swap-qa-btn"
                  className="btn btn-ghost btn-sm"
                  onClick={handleSwap}
                  title="Swap clues and answers if they imported reversed"
                >
                  <ArrowLeftRight size={13} /> {swapped ? 'Swapped' : 'Swap Q↔A'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setShowSamples((s) => !s)}
                >
                  {showSamples ? <EyeOff size={13} /> : <Eye size={13} />}
                  {showSamples ? 'Hide Preview' : 'Peek Q&A'}
                </button>
              </div>
            </div>

            <div style={{ fontSize: '0.84rem', fontWeight: 700 }}>
              Title: <span style={{ color: 'var(--gold)' }}>{result.board.title}</span>
            </div>

            {/* SPOILER-FREE MULTI-ANSWER FLAGS */}
            {multiAnswerFlags.length > 0 && (
              <div
                style={{
                  padding: '0.75rem 0.85rem',
                  borderRadius: 'var(--radius-sm)',
                  background: 'hsla(42, 92%, 56%, 0.08)',
                  border: '1px solid var(--border-gold)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.6rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', color: 'var(--gold-bright)', fontSize: '0.8rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  <Flag size={14} /> {multiAnswerFlags.length} Multi-Answer Clue
                  {multiAnswerFlags.length === 1 ? '' : 's'} Flagged (Answers Hidden)
                </div>
                <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                  These clues have comma-separated answers. Choose how many a player needs to get
                  right (answers stay hidden so nothing is spoiled!):
                </p>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', maxHeight: 200, overflowY: 'auto' }}>
                  {multiAnswerFlags.map((item) => {
                    const showingClue = Boolean(revealedClueIds[item.clueId]);
                    return (
                      <div
                        key={item.clueId}
                        style={{
                          padding: '0.55rem 0.65rem',
                          borderRadius: 7,
                          background: 'hsl(224, 48%, 12%)',
                          border: '1px solid var(--border-subtle)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.4rem',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '0.78rem', fontWeight: 700 }}>
                            <span style={{ color: 'var(--gold)' }}>{item.catTitle}</span> &middot; ${item.value}{' '}
                            <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>
                              ({item.optionCount} answers)
                            </span>
                          </span>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            style={{ padding: '0.18rem 0.45rem', fontSize: '0.7rem' }}
                            onClick={() =>
                              setRevealedClueIds((prev) => ({ ...prev, [item.clueId]: !prev[item.clueId] }))
                            }
                          >
                            {showingClue ? 'Hide Clue' : 'Peek Clue Only'}
                          </button>
                        </div>

                        {showingClue && (
                          <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', fontStyle: 'italic' }}>
                            Clue: &ldquo;{item.clueText}&rdquo;
                          </div>
                        )}

                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Need right:</span>
                          {Array.from({ length: item.optionCount }, (_, idx) => idx + 1).map((n) => (
                            <button
                              key={n}
                              type="button"
                              className={`btn btn-sm ${item.requiredCount === n ? 'btn-gold' : 'btn-ghost'}`}
                              style={{ padding: '0.2rem 0.55rem', fontSize: '0.74rem' }}
                              onClick={() => setRequiredCount(item.catIdx, item.clueIdx, n)}
                            >
                              {n === 1 ? 'Any 1' : n === item.optionCount ? `All ${n}` : n}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* OPTIONAL SAMPLE PREVIEW (OFF BY DEFAULT TO AVOID SPOILERS) */}
            {showSamples && sampleClues.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                {sampleClues.map((s, idx) => (
                  <div
                    key={idx}
                    style={{
                      padding: '0.5rem 0.65rem',
                      borderRadius: 6,
                      background: 'hsl(224, 46%, 13%)',
                      fontSize: '0.78rem',
                      lineHeight: 1.4,
                    }}
                  >
                    <div style={{ color: 'var(--gold)', fontWeight: 700 }}>
                      {s.cat} &middot; ${s.value}
                    </div>
                    <div>
                      <strong>Clue:</strong> {s.clue || <em>(empty)</em>}
                    </div>
                    <div style={{ color: 'var(--emerald-bright)' }}>
                      <strong>Answer:</strong> {s.answer || <em>(empty)</em>}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              id="pdf-confirm-import-btn"
              className="btn btn-gold btn-lg"
              onClick={handleConfirm}
            >
              Load into Board Editor
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
