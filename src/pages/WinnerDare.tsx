import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { useGameStore } from '@/store/gameStore';
import { api } from '@/lib/supabase';
import { sounds } from '@/lib/sounds';
import type { WinnerScreenData } from '@/types/game';

const MEDALS = ['🥇', '🥈', '🥉'];

export function WinnerDare({ onPlayAgain, onLeave }: { onPlayAgain: () => void; onLeave: () => void }) {
  const session = useGameStore((s) => s.session);
  const state = useGameStore((s) => s.state);
  const pushToast = useGameStore((s) => s.pushToast);
  const [data, setData] = useState<WinnerScreenData | null>(null);
  const [stage, setStage] = useState<'ranking' | 'dare'>('ranking');
  const [busy, setBusy] = useState(false);

  const isHost = !!state?.players.find((p) => p.isYou)?.isHost;

  useEffect(() => {
    if (!session) return;
    api.getWinnerScreen(session.sessionToken).then((d) => { setData(d); sounds.play('victory'); }).catch(() => {});
  }, [session]);

  if (!data) {
    return <div className="min-h-screen flex items-center justify-center"><div className="w-40 h-10 bg-bg-panel rounded animate-pulse" /></div>;
  }

  async function handlePlayAgain() {
    if (!session) return;
    setBusy(true);
    try { await api.playAgain(session.sessionToken); onPlayAgain(); }
    catch (e: any) { pushToast(e.message ?? 'Could not restart.', 'error'); }
    finally { setBusy(false); }
  }

  async function handleLeave() {
    if (session) { try { await api.leaveRoom(session.sessionToken); } catch { /* ignore */ } }
    onLeave();
  }

  if (stage === 'ranking') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-6 py-10 relative overflow-hidden">
        <Confetti />
        <h1 className="text-2xl font-extrabold mb-6 relative z-10">Game Over</h1>
        <div className="w-full max-w-sm space-y-2 relative z-10">
          {data.ranking.map((r) => (
            <motion.div
              key={r.playerId}
              initial={{ x: -20, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ delay: r.finalPosition * 0.1 }}
              className={`flex items-center justify-between rounded-2xl px-4 py-3 border ${r.finalPosition === 1 ? 'bg-gold/10 border-gold/40' : r.playerId === data.loserId ? 'bg-loser/10 border-loser/30' : 'bg-bg-panel border-white/5'}`}
            >
              <div className="flex items-center gap-3">
                <span className="text-2xl">{MEDALS[r.finalPosition - 1] ?? '😄'}</span>
                <div>
                  <div className="font-bold">{r.nickname}</div>
                  <div className="text-[11px] text-white/50">{r.cardsPlayed} cards played · {r.bluffChallengesWon} bluffs caught</div>
                </div>
              </div>
              <span className="text-xs text-white/40">#{r.finalPosition}</span>
            </motion.div>
          ))}
        </div>
        <div className="text-xs text-white/40 mt-4 relative z-10">Game lasted {Math.floor(data.durationSeconds / 60)}m {data.durationSeconds % 60}s</div>
        <button
          type="button" onClick={() => setStage('dare')}
          className="mt-8 min-h-[52px] px-8 rounded-2xl bg-royal font-bold text-base active:scale-95 transition-transform relative z-10"
        >
          Continue
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-6 py-10">
      <div className="text-center mb-6">
        <div className="text-5xl mb-2">😄</div>
        <h2 className="text-xl font-bold">{data.loserName}'s Dare</h2>
      </div>
      <div className="w-full max-w-sm bg-bg-panel border border-white/10 rounded-2xl p-6 text-center text-lg font-semibold">
        {data.dare.text}
      </div>
      <button
        type="button" onClick={() => { /* Done just reveals action buttons below */ }}
        className="mt-6 min-h-[48px] px-6 rounded-2xl bg-bg-raised border border-white/10 font-semibold"
      >
        Done
      </button>

      <div className="w-full max-w-sm mt-8 space-y-3">
        {isHost ? (
          <button
            type="button" onClick={handlePlayAgain} disabled={busy}
            className="w-full min-h-[52px] rounded-2xl bg-royal font-bold text-base disabled:opacity-50 active:scale-95 transition-transform"
          >
            {busy ? 'Restarting…' : 'Play Again'}
          </button>
        ) : (
          <div className="text-center text-sm text-white/50">Waiting for host to start a new game…</div>
        )}
        <button
          type="button" onClick={handleLeave}
          className="w-full min-h-[48px] rounded-2xl bg-bg-raised border border-white/10 font-semibold"
        >
          Leave Room
        </button>
      </div>
    </div>
  );
}

function Confetti() {
  const pieces = Array.from({ length: 40 });
  const colors = ['#F5C518', '#3B5BFF', '#22C55E', '#EF4444', '#A855F7'];
  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none">
      {pieces.map((_, i) => (
        <motion.div
          key={i}
          initial={{ y: -20, x: Math.random() * window.innerWidth, opacity: 1, rotate: 0 }}
          animate={{ y: window.innerHeight + 20, rotate: 360 }}
          transition={{ duration: 2.5 + Math.random() * 1.5, delay: Math.random() * 0.6, ease: 'linear' }}
          className="absolute w-2 h-3 rounded-sm"
          style={{ backgroundColor: colors[i % colors.length] }}
        />
      ))}
    </div>
  );
}
