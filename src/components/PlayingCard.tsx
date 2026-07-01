import { motion } from 'framer-motion';
import type { Card as CardT } from '@/types/game';

const SUIT_SYMBOL: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
const RED_SUITS = ['H', 'D'];

export function PlayingCard({
  card, selected, onClick, faceDown, size = 'md', dimmed,
}: {
  card?: CardT; selected?: boolean; onClick?: () => void; faceDown?: boolean;
  size?: 'sm' | 'md' | 'lg'; dimmed?: boolean;
}) {
  const dims = size === 'sm' ? 'w-10 h-14' : size === 'lg' ? 'w-[4.5rem] h-[6.5rem]' : 'w-12 h-[4.5rem]';
  const cornerText = size === 'lg' ? 'text-base' : size === 'sm' ? 'text-[10px]' : 'text-xs';
  const centerSuitText = size === 'lg' ? 'text-3xl' : size === 'sm' ? 'text-lg' : 'text-xl';
  const isRed = card && RED_SUITS.includes(card.suit);

  if (faceDown || !card) {
    return (
      <div
        className={`${dims} rounded-lg bg-gradient-to-br from-royal to-royal-dark border-2 border-white/20 shadow-md flex items-center justify-center ${dimmed ? 'opacity-50' : ''}`}
      >
        <div className="w-1/2 h-1/2 rounded-md border border-white/30" />
      </div>
    );
  }

  const colorClass = isRed ? 'text-bluff' : 'text-black';

  return (
    <motion.button
      type="button"
      onClick={onClick}
      whileTap={{ scale: 0.96 }}
      animate={{ scale: selected ? 1.06 : 1 }}
      transition={{ type: 'spring', stiffness: 400, damping: 28 }}
      className={`${dims} rounded-lg bg-white shadow-lg select-none relative shrink-0
        ${selected ? 'ring-4 ring-royal shadow-glow' : 'ring-1 ring-black/15'}
        ${dimmed ? 'opacity-60' : ''}`}
      aria-pressed={selected}
      aria-label={`${card.rank} of ${card.suit}`}
    >
      {/* Top-left corner index — always visible even when most of the card is overlapped */}
      <div className={`absolute top-0.5 left-1 flex flex-col items-center leading-none ${colorClass} font-extrabold ${cornerText}`}>
        <span>{card.rank}</span>
        <span className="-mt-0.5">{SUIT_SYMBOL[card.suit]}</span>
      </div>

      {/* Large center suit pip */}
      <div className={`absolute inset-0 flex items-center justify-center ${colorClass} ${centerSuitText} font-bold opacity-90`}>
        {SUIT_SYMBOL[card.suit]}
      </div>

      {/* Bottom-right corner index (rotated 180°, matches real card design) */}
      <div className={`absolute bottom-0.5 right-1 flex flex-col items-center leading-none rotate-180 ${colorClass} font-extrabold ${cornerText}`}>
        <span>{card.rank}</span>
        <span className="-mt-0.5">{SUIT_SYMBOL[card.suit]}</span>
      </div>
    </motion.button>
  );
}
