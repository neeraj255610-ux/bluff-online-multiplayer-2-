import { AnimatePresence, motion } from 'framer-motion';
import { PlayingCard } from './PlayingCard';
import type { Card } from '@/types/game';

export function CenterPile({
  pileSize, declaredRank, revealCards, revealOutcome,
}: { pileSize: number; declaredRank: string | null; revealCards?: Card[] | null; revealOutcome?: 'bluff_correct' | 'bluff_incorrect' | null }) {
  return (
    <div className="flex flex-col items-center gap-2">
      {declaredRank && (
        <div className="text-center">
          <div className="text-[10px] tracking-widest text-white/50 font-semibold">CURRENT RANK</div>
          <div className="text-4xl font-extrabold text-gold leading-none drop-shadow">{declaredRank}</div>
        </div>
      )}

      <div className="relative w-20 h-28 flex items-center justify-center">
        <AnimatePresence>
          {revealCards && revealCards.length > 0 ? (
            <motion.div className="flex gap-1 flex-wrap justify-center max-w-[10rem]" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              {revealCards.map((c, i) => (
                <motion.div
                  key={c.id}
                  initial={{ rotateY: 180, opacity: 0 }}
                  animate={{ rotateY: 0, opacity: 1 }}
                  transition={{ delay: i * 0.12, duration: 0.35 }}
                >
                  <PlayingCard card={c} size="sm" />
                </motion.div>
              ))}
            </motion.div>
          ) : pileSize > 0 ? (
            <motion.div initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }} className="relative">
              {Array.from({ length: Math.min(5, pileSize) }).map((_, i) => (
                <div key={i} className="absolute" style={{ top: -i * 2, left: -i * 1 }}>
                  <PlayingCard faceDown size="md" />
                </div>
              ))}
            </motion.div>
          ) : (
            <div className="w-12 h-16 rounded-lg border-2 border-dashed border-white/15" />
          )}
        </AnimatePresence>
      </div>

      <div className="text-xs text-white/60 font-medium">{pileSize > 0 ? `${pileSize} Card${pileSize === 1 ? '' : 's'}` : 'Empty pile'}</div>

      {revealOutcome && (
        <motion.div
          initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
          className={`mt-1 px-3 py-1 rounded-full text-xs font-extrabold ${revealOutcome === 'bluff_correct' ? 'bg-bluff/20 text-bluff' : 'bg-play/20 text-play'}`}
        >
          {revealOutcome === 'bluff_correct' ? 'Bluff! Caught lying.' : 'Bluff Failed — they were truthful.'}
        </motion.div>
      )}
    </div>
  );
}
