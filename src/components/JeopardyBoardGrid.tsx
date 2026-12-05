import type { JeopardyBoard } from '../types/game';

interface JeopardyBoardGridProps {
  board: JeopardyBoard;
  usedClueIds: Record<string, boolean>;
  mode: 'tv' | 'host';
  onSelectClue?: (categoryIndex: number, clueIndex: number) => void;
}

export function JeopardyBoardGrid({
  board,
  usedClueIds,
  mode,
  onSelectClue,
}: JeopardyBoardGridProps) {
  const colCount = board.categories.length || 6;
  const maxRows = Math.max(...board.categories.map((c) => c.clues.length), 1);

  return (
    <div
      className={`jeopardy-grid ${mode === 'tv' ? 'tv-mode' : 'host-mode'}`}
      style={{
        gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))`,
        gridTemplateRows: `minmax(0, 0.85fr) repeat(${maxRows}, minmax(0, 1fr))`,
      }}
    >
      {/* Category Header Row */}
      {board.categories.map((cat) => (
        <div key={cat.id} className="jeopardy-cat-cell">
          <span>{cat.title}</span>
        </div>
      ))}

      {/* Clue Value Rows */}
      {Array.from({ length: maxRows }).map((_, rowIdx) =>
        board.categories.map((cat, colIdx) => {
          const clue = cat.clues[rowIdx];
          if (!clue) {
            return <div key={`${cat.id}-empty-${rowIdx}`} className="jeopardy-clue-cell used" />;
          }

          const isUsed = Boolean(usedClueIds[clue.id]) || !clue.clue.trim();
          const interactive = Boolean(onSelectClue) && !isUsed;

          return (
            <button
              key={clue.id}
              type="button"
              id={`clue-tile-${colIdx}-${rowIdx}`}
              className={`jeopardy-clue-cell ${isUsed ? 'used' : ''} ${interactive ? 'interactive' : ''}`}
              disabled={!interactive}
              onClick={() => interactive && onSelectClue?.(colIdx, rowIdx)}
              aria-label={`${cat.title} for $${clue.value}${isUsed ? ' (already played)' : ''}`}
            >
              {!isUsed && <span>${clue.value}</span>}
              {!isUsed && mode === 'host' && clue.isDailyDouble && (
                <span className="dd-badge" title="Daily Double (visible only to Host)">
                  DD
                </span>
              )}
            </button>
          );
        })
      )}
    </div>
  );
}
