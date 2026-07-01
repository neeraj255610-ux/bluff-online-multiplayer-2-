import { AnimatePresence, motion } from 'framer-motion';
import { useGameStore } from '@/store/gameStore';

export function Toasts() {
  const toasts = useGameStore((s) => s.toasts);
  const dismiss = useGameStore((s) => s.dismissToast);
  return (
    <div className="fixed top-14 inset-x-0 z-50 flex flex-col items-center gap-2 px-3 pointer-events-none">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            initial={{ y: -20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -10, opacity: 0 }}
            onClick={() => dismiss(t.id)}
            className={`pointer-events-auto px-4 py-2 rounded-xl text-sm font-semibold shadow-lg max-w-[90vw] text-center
              ${t.tone === 'error' ? 'bg-bluff text-white' : t.tone === 'success' ? 'bg-play text-white' : 'bg-bg-raised text-white border border-white/10'}`}
          >
            {t.text}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

export function LastActionBanner({ text }: { text: string | null }) {
  return (
    <div className="h-6 flex items-center justify-center">
      <AnimatePresence mode="wait">
        {text && (
          <motion.span
            key={text}
            initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            className="text-xs text-white/60 font-medium"
          >
            {text}
          </motion.span>
        )}
      </AnimatePresence>
    </div>
  );
}
