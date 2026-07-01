import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useGameStore } from '@/store/gameStore';
import { TopBar } from '@/components/TopBar';
import { OpponentPanel } from '@/components/OpponentPanel';
import { CenterPile } from '@/components/CenterPile';
import { PlayerHand } from '@/components/PlayerHand';
import { ActionBar } from '@/components/ActionBar';
import { Chat } from '@/components/Chat';
import { EmojiBar, FloatingReactions } from '@/components/EmojiBar';
import { Toasts, LastActionBanner } from '@/components/Toasts';
import { useTurnTimer } from '@/hooks/useTurnTimer';
import { clearSession } from '@/lib/session';
import { api } from '@/lib/supabase';
import type { Card, PlayerView } from '@/types/game';

// ── Build a table-seat layout for up to 5 opponents around a center pile.
// Layout slots: top-left, top-center, top-right, mid-left, mid-right
// Fills from center outward so small counts look balanced.
function distributeOpponents(opponents: PlayerView[]): {
  topRow: PlayerView[];
  midLeft: PlayerView | null;
  midRight: PlayerView | null;
} {
  const n = opponents.length;
  if (n <= 3) return { topRow: opponents, midLeft: null, midRight: null };
  if (n === 4) return { topRow: opponents.slice(0, 3), midLeft: opponents[3], midRight: null };
  // n === 5
  return { topRow: opponents.slice(0, 3), midLeft: opponents[3], midRight: opponents[4] };
}

function actionMessage(state: ReturnType<typeof useGameStore.getState>['state']): string | null {
  const move = state?.lastMove;
  if (!move) return null;
  const name = state?.players.find((p) => p.id === move.playerId)?.nickname ?? 'Someone';
  switch (move.action) {
    case 'play': return `${name} played ${move.result?.count ?? '?'} card${move.result?.count === 1 ? '' : 's'} (${state?.game?.declaredRank ?? '?'})`;
    case 'pass': return `${name} passed.`;
    case 'bluff': return move.result?.outcome === 'bluff_correct'
      ? `🎯 Bluff! ${name} caught a lie — liar picks up the pile.`
      : `❌ ${name} called Bluff — but they were truthful! ${name} picks up the pile.`;
    case 'discard': return '🗑️ Pile discarded. New round!';
    case 'finish': return `🏆 ${name} finished — ${['🥇', '🥈', '🥉'][((move.result?.position ?? 4) - 1)] ?? '✅'}`;
    case 'round_start': return '🃏 New round started.';
    default: return null;
  }
}

export function GameTable({ onExit, onGameOver }: { onExit: () => void; onGameOver: () => void }) {
  const state = useGameStore((s) => s.state);
  const selectedCardIds = useGameStore((s) => s.selectedCardIds);
  const optimisticRemovedIds = useGameStore((s) => s.optimisticRemovedIds);
  const toggleCard = useGameStore((s) => s.toggleCard);
  const clearSelection = useGameStore((s) => s.clearSelection);
  const wasKicked = useGameStore((s) => s.wasKicked);
  const setWasKicked = useGameStore((s) => s.setWasKicked);
  const reset = useGameStore((s) => s.reset);
  const setSession = useGameStore((s) => s.setSession);

  const { secondsLeft } = useTurnTimer();
  const [revealCards, setRevealCards] = useState<Card[] | null>(null);
  const [revealOutcome, setRevealOutcome] = useState<'bluff_correct' | 'bluff_incorrect' | null>(null);
  const prevMoveKey = useRef<string | null>(null);

  // Kicked detection
  useEffect(() => {
    if (!wasKicked) return;
    setWasKicked(false);
    clearSession();
    reset();
    setSession(null);
    onExit();
  }, [wasKicked]);

  // Game over detection
  useEffect(() => {
    if (state?.game?.currentState === 'finished' || state?.room.status === 'finished') {
      onGameOver();
    }
  }, [state?.game?.currentState, state?.room.status]);

  // Bluff reveal
  useEffect(() => {
    const move = state?.lastMove;
    if (!move) return;
    const key = `${move.action}-${move.createdAt}`;
    if (key === prevMoveKey.current) return;
    prevMoveKey.current = key;

    if (move.action === 'bluff' && move.result?.revealedCards) {
      setRevealCards(move.result.revealedCards);
      setRevealOutcome(move.result.outcome);
      const t = setTimeout(() => { setRevealCards(null); setRevealOutcome(null); }, 3000);
      return () => clearTimeout(t);
    }
  }, [state?.lastMove?.createdAt]);

  // Clear card selection on new turn
  useEffect(() => { clearSelection(); }, [state?.game?.turnSeq]);

  const me = state?.players.find((p) => p.isYou);
  const opponents = useMemo(() => state?.players.filter((p) => !p.isYou) ?? [], [state?.players]);
  const { topRow, midLeft, midRight } = useMemo(() => distributeOpponents(opponents), [opponents]);
  const isMyTurn = !!me && state?.game?.currentTurnPlayerId === me.id;

  // Optimistic hand: hide cards that are being played
  const visibleHand = useMemo(
    () => (state?.myHand ?? []).filter((c) => !optimisticRemovedIds.includes(c.id)),
    [state?.myHand, optimisticRemovedIds]
  );

  if (!state || !state.game) return <GameSkeleton />;

  return (
    <div className="min-h-screen flex flex-col bg-bg overflow-hidden">
      <TopBar onExit={onExit} showHostControls />
      <Toasts />
      <FloatingReactions />

      <div className="flex-1 flex flex-col overflow-hidden">

        {/* ── TOP ROW opponents (up to 3) ── */}
        <div className="px-2 pt-2 pb-1 grid gap-1.5"
          style={{ gridTemplateColumns: topRow.length === 1 ? '1fr' : topRow.length === 2 ? '1fr 1fr' : '1fr 1fr 1fr' }}
        >
          {topRow.map((p) => (
            <OpponentPanel
              key={p.id}
              player={p}
              isCurrentTurn={state.game!.currentTurnPlayerId === p.id}
              hasPassed={state.game!.passedPlayerIds.includes(p.id)}
            />
          ))}
        </div>

        {/* ── MIDDLE ROW: side opponents + center pile ── */}
        <div className="flex items-center gap-2 px-2 py-1">
          {/* Left side opponent */}
          <div className="w-[90px] sm:w-[110px] shrink-0">
            {midLeft && (
              <OpponentPanel
                player={midLeft}
                isCurrentTurn={state.game!.currentTurnPlayerId === midLeft.id}
                hasPassed={state.game!.passedPlayerIds.includes(midLeft.id)}
              />
            )}
          </div>

          {/* Center pile */}
          <div className="flex-1 flex flex-col items-center justify-center min-h-[140px]">
            <LastActionBanner text={actionMessage(state)} />
            <CenterPile
              pileSize={state.game.pileSize}
              declaredRank={state.game.declaredRank}
              revealCards={revealCards}
              revealOutcome={revealOutcome}
            />
          </div>

          {/* Right side opponent */}
          <div className="w-[90px] sm:w-[110px] shrink-0">
            {midRight && (
              <OpponentPanel
                player={midRight}
                isCurrentTurn={state.game!.currentTurnPlayerId === midRight.id}
                hasPassed={state.game!.passedPlayerIds.includes(midRight.id)}
              />
            )}
          </div>
        </div>

        {/* ── Turn timer bar (server-synced) ── */}
        {state.game.declaredRank && (
          <div className="px-4 py-0.5">
            <div className="flex items-center gap-2">
              <div className="flex-1 h-1 bg-bg-raised rounded-full overflow-hidden">
                <motion.div
                  className="h-full rounded-full"
                  style={{ backgroundColor: secondsLeft > 15 ? '#22C55E' : secondsLeft > 7 ? '#F59E0B' : '#EF4444' }}
                  animate={{ width: `${(secondsLeft / 45) * 100}%` }}
                  transition={{ duration: 0.25 }}
                />
              </div>
              <span className="text-xs tabular-nums text-white/50 w-7 text-right">{secondsLeft}s</span>
            </div>
          </div>
        )}

        {/* ── YOUR TURN indicator — highly visible ── */}
        <AnimatePresence>
          {isMyTurn && (
            <motion.div
              key="your-turn"
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="mx-3 mb-1"
            >
              <motion.div
                animate={{
                  boxShadow: [
                    '0 0 0 0px rgba(59,91,255,0)', 
                    '0 0 0 6px rgba(59,91,255,0.45)', 
                    '0 0 0 0px rgba(59,91,255,0)'
                  ]
                }}
                transition={{ duration: 1.2, repeat: Infinity, ease: 'easeInOut' }}
                className="rounded-2xl border-2 border-royal bg-royal/10 px-4 py-2 flex items-center justify-center gap-3"
              >
                <motion.span
                  animate={{ scale: [1, 1.2, 1] }}
                  transition={{ duration: 0.7, repeat: Infinity }}
                  className="text-xl"
                >
                  👆
                </motion.span>
                <motion.span
                  animate={{ opacity: [1, 0.5, 1] }}
                  transition={{ duration: 0.9, repeat: Infinity }}
                  className="text-base font-extrabold tracking-widest text-royal"
                >
                  YOUR TURN
                </motion.span>
                <motion.span
                  animate={{ scale: [1, 1.2, 1] }}
                  transition={{ duration: 0.7, repeat: Infinity, delay: 0.35 }}
                  className="text-xl"
                >
                  👆
                </motion.span>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ── Bottom: hand + action bar ── */}
        <div className="bg-bg-panel/70 border-t border-white/5 mt-auto">
          {me?.finishedPosition ? (
            <div className="text-center py-3 text-white/50 text-sm">
              {['🥇 1st', '🥈 2nd', '🥉 3rd'][me.finishedPosition - 1] ?? `#${me.finishedPosition}`} — waiting for others…
            </div>
          ) : (
            <>
              <PlayerHand
                cards={visibleHand}
                selectedIds={selectedCardIds}
                onToggle={toggleCard}
                disabled={!isMyTurn}
              />
              <ActionBar />
            </>
          )}
        </div>
      </div>

      <EmojiBar />
      <Chat />
    </div>
  );
}

function GameSkeleton() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-bg">
      <div className="w-10 h-10 border-2 border-royal border-t-transparent rounded-full animate-spin" />
      <div className="text-white/40 text-sm">Loading game…</div>
    </div>
  );
}
