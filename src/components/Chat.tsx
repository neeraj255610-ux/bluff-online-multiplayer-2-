import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useGameStore } from '@/store/gameStore';
import { api } from '@/lib/supabase';

export function Chat() {
  const session = useGameStore((s) => s.session);
  const chat = useGameStore((s) => s.chat);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [unread, setUnread] = useState(0);
  const endRef = useRef<HTMLDivElement>(null);
  const prevLenRef = useRef(0);

  // Track unread and auto-scroll
  useEffect(() => {
    const newCount = chat.length - prevLenRef.current;
    prevLenRef.current = chat.length;
    if (newCount > 0 && !open) {
      setUnread((u) => u + newCount);
    }
    if (open) {
      setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
    }
  }, [chat.length, open]);

  // Scroll when opening
  useEffect(() => {
    if (open) {
      setUnread(0);
      setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'instant' as any }), 80);
    }
  }, [open]);

  async function send() {
    const msg = text.trim();
    if (!msg || !session || sending) return;
    setText('');
    setSending(true);
    try {
      await api.sendChat(session.sessionToken, msg);
    } catch { /* surfaced elsewhere */ }
    finally { setSending(false); }
  }

  function handleKey(e: React.KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  }

  return (
    <>
      {/* Toggle button */}
      <button
        type="button"
        onClick={() => { setOpen((o) => !o); setUnread(0); }}
        className="fixed bottom-[7.5rem] right-3 z-30 w-12 h-12 rounded-full bg-bg-raised border border-white/10 shadow-lg flex items-center justify-center text-xl"
        aria-label="Toggle chat"
      >
        💬
        <AnimatePresence>
          {unread > 0 && (
            <motion.span
              key="badge"
              initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }}
              className="absolute -top-1 -right-1 bg-bluff text-[10px] font-bold rounded-full w-5 h-5 flex items-center justify-center"
            >
              {unread > 9 ? '9+' : unread}
            </motion.span>
          )}
        </AnimatePresence>
      </button>

      {/* Chat panel */}
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 20, opacity: 0 }}
            className="fixed bottom-[10.5rem] right-3 z-30 w-[85vw] max-w-[320px] h-72 bg-bg-panel border border-white/10 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-3 py-2 border-b border-white/10 flex items-center justify-between shrink-0">
              <span className="text-sm font-bold">Chat</span>
              <button type="button" onClick={() => setOpen(false)} className="text-white/50 w-8 h-8 flex items-center justify-center">✕</button>
            </div>

            <div className="flex-1 overflow-y-auto no-scrollbar px-3 py-2 space-y-1.5">
              {chat.length === 0 && (
                <p className="text-xs text-white/30 text-center pt-4">No messages yet. Say something!</p>
              )}
              {chat.map((m) => (
                <div key={m.id} className="text-xs break-words">
                  <span className="font-bold text-royal">{m.senderName}: </span>
                  <span className="text-white/85">{m.message}</span>
                </div>
              ))}
              <div ref={endRef} />
            </div>

            <div className="p-2 border-t border-white/10 flex gap-1.5 shrink-0">
              <input
                value={text}
                onChange={(e) => setText(e.target.value.slice(0, 500))}
                onKeyDown={handleKey}
                placeholder="Message…"
                className="flex-1 bg-bg-raised rounded-lg px-3 py-2 text-sm min-h-[40px] outline-none focus:ring-1 focus:ring-royal/50"
              />
              <button
                type="button" onClick={send} disabled={sending || !text.trim()}
                className="w-10 h-10 rounded-lg bg-royal font-bold text-sm flex items-center justify-center disabled:opacity-50"
              >
                ➤
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
