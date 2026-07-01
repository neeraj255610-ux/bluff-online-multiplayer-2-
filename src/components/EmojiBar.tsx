import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useGameStore } from '@/store/gameStore';
import { api } from '@/lib/supabase';

const EMOJIS = ['😀', '😂', '😎', '😮', '👏', '😡'];

export function EmojiBar() {
  const session = useGameStore((s) => s.session);
  const [open, setOpen] = useState(false);

  async function react(e: string) {
    setOpen(false);
    if (!session) return;
    try { await api.sendEmoji(session.sessionToken, e); } catch { /* ignore */ }
  }

  return (
    <div className="fixed bottom-[7.5rem] left-3 z-30">
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 10, opacity: 0 }}
            className="absolute bottom-14 left-0 bg-bg-panel border border-white/10 rounded-2xl p-2 flex gap-1 shadow-xl"
          >
            {EMOJIS.map((e) => (
              <button key={e} type="button" onClick={() => react(e)} className="text-2xl min-w-[44px] min-h-[44px] active:scale-90 transition-transform">
                {e}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
      <button
        type="button" onClick={() => setOpen((o) => !o)}
        className="min-w-[48px] min-h-[48px] rounded-full bg-bg-raised border border-white/10 shadow-lg flex items-center justify-center text-xl"
        aria-label="React"
      >
        😀
      </button>
    </div>
  );
}

export function FloatingReactions() {
  const emojis = useGameStore((s) => s.emojis);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-32 flex justify-center z-40">
      <AnimatePresence>
        {emojis.map((e, i) => (
          <motion.div
            key={e.id}
            initial={{ opacity: 0, y: 0, x: (i % 5 - 2) * 30 }}
            animate={{ opacity: 1, y: -100 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 2.2, ease: 'easeOut' }}
            className="absolute text-3xl"
          >
            {e.emoji}
            <div className="text-[10px] text-white/70 text-center font-semibold">{e.sender}</div>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
