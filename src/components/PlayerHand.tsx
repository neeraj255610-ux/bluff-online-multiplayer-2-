import { useMemo } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { PlayingCard } from './PlayingCard';
import type { Card, Rank, Suit } from '@/types/game';

// Display-only sort order (does not affect game logic, hand contents, or server state —
// purely how the player's own cards are arranged on screen).
const RANK_ORDER: Rank[] = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
const SUIT_ORDER: Suit[] = ['C', 'D', 'H', 'S'];

function sortHand(cards: Card[]): Card[] {
  return [...cards].sort((a, b) => {
    const r = RANK_ORDER.indexOf(a.rank) - RANK_ORDER.indexOf(b.rank);
    if (r !== 0) return r;
    return SUIT_ORDER.indexOf(a.suit) - SUIT_ORDER.indexOf(b.suit);
  });
}

export function PlayerHand({
  cards, selectedIds, onToggle, disabled,
}: { cards: Card[]; selectedIds: string[]; onToggle: (id: string) => void; disabled: boolean }) {
  const sorted = useMemo(() => sortHand(cards), [cards]);
  const n = sorted.length;

  return (
    <div className="px-2">
      <div className="text-center text-xs font-semibold text-white/60 mb-1.5 tracking-wide">
        Your Cards ({n})
      </div>

      {/* Straight horizontal row, no rotation/fan. Cards never overlap, so selection
          (which only lifts the card upward in normal flow) can never hide a neighbor. */}
      <div className="overflow-x-auto no-scrollbar pb-1" style={{ WebkitOverflowScrolling: 'touch' }}>
        <div
          className="flex items-end gap-2 px-3 mx-auto w-max min-w-full justify-center"
          role="list"
          aria-label="Your hand"
        >
          <AnimatePresence initial={false}>
            {sorted.map((c) => {
              const isSelected = selectedIds.includes(c.id);
              return (
                <motion.div
                  key={c.id}
                  layout
                  initial={{ y: 40, opacity: 0 }}
                  animate={{ y: isSelected ? -18 : 0, opacity: 1 }}
                  exit={{ y: -40, opacity: 0, transition: { duration: 0.2 } }}
                  transition={{ type: 'spring', stiffness: 380, damping: 28 }}
                  className={`shrink-0 ${disabled ? 'pointer-events-none' : ''}`}
                >
                  <PlayingCard
                    card={c}
                    size="lg"
                    selected={isSelected}
                    onClick={() => onToggle(c.id)}
                    dimmed={disabled}
                  />
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
