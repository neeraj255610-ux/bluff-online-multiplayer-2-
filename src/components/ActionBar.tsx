import { useEffect, useState } from 'react';
import { api } from '@/lib/supabase';
import { useGameStore } from '@/store/gameStore';
import { sounds } from '@/lib/sounds';

export function ActionBar() {
  const session = useGameStore((s) => s.session);
  const state = useGameStore((s) => s.state);
  const selectedCardIds = useGameStore((s) => s.selectedCardIds);
  const clearSelection = useGameStore((s) => s.clearSelection);
  const pushToast = useGameStore((s) => s.pushToast);
  const setOptimisticRemoved = useGameStore((s) => s.setOptimisticRemoved);
  const clearOptimisticRemoved = useGameStore((s) => s.clearOptimisticRemoved);

  const [busy, setBusy] = useState(false);
  const [rank, setRank] = useState<string>('');
  const [availableRanks, setAvailableRanks] = useState<string[]>([]);

  const game = state?.game;
  const me = state?.players.find((p) => p.isYou);
  const isMyTurn = !!me && game?.currentTurnPlayerId === me.id;
  const isOpeningPlay = !game?.declaredRank;
  const hasPreviousPlay = !!game?.lastPlayPlayerId;
  const iAmLastPlayer = game?.lastPlayPlayerId === me?.id;

  useEffect(() => {
    if (!session || !isMyTurn || !isOpeningPlay) { setAvailableRanks([]); return; }
    api.getAvailableRanks(session.sessionToken).then((r) => {
      const ranks = r as unknown as string[];
      setAvailableRanks(ranks);
      setRank(ranks[0] ?? '');
    }).catch(() => {});
  }, [session, isMyTurn, isOpeningPlay, state?.myHand.length]);

  if (!me || !game) return null;

  // Show waiting state when it's not our turn
  if (!isMyTurn) {
    const currentName = state?.players.find((p) => p.id === game.currentTurnPlayerId)?.nickname;
    return (
      <div className="px-4 py-3 text-center">
        <span className="text-sm text-white/40">
          {currentName ? `Waiting for ${currentName}…` : 'Waiting…'}
        </span>
      </div>
    );
  }

  const canPlay = selectedCardIds.length > 0 && !busy;
  const canBluff = hasPreviousPlay && !iAmLastPlayer && !busy;
  const canPass = !isOpeningPlay && !busy;

  async function doPlay() {
    if (!session || !canPlay) return;
    if (isOpeningPlay && !rank) { pushToast('Choose a rank to declare first.', 'error'); return; }

    // ── Optimistic: instantly hide selected cards from hand display ──
    setOptimisticRemoved(selectedCardIds);
    const playedIds = [...selectedCardIds];
    clearSelection();
    setBusy(true);

    try {
      await api.playCards(session.sessionToken, playedIds, isOpeningPlay ? rank : null);
      sounds.play('play');
      sounds.haptic(12);
      // clearOptimisticRemoved happens automatically when the server state arrives in useRealtimeSync
    } catch (e: any) {
      // Restore cards on error
      clearOptimisticRemoved();
      pushToast(e.message ?? 'Could not play those cards.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function doBluff() {
    if (!session || !canBluff) return;
    setBusy(true);
    try {
      await api.callBluff(session.sessionToken);
      sounds.haptic([10, 40, 10]);
    } catch (e: any) {
      pushToast(e.message ?? 'Could not call Bluff.', 'error');
    } finally { setBusy(false); }
  }

  async function doPass() {
    if (!session || !canPass) return;
    setBusy(true);
    try {
      await api.passTurn(session.sessionToken);
      sounds.play('pass');
      sounds.haptic(10);
      clearSelection();
    } catch (e: any) {
      pushToast(e.message ?? 'Could not pass.', 'error');
    } finally { setBusy(false); }
  }

  return (
    <div className="px-3 pb-3 pt-1 space-y-2">
      {/* Rank selector for round opener */}
      {isOpeningPlay && (
        <div className="flex items-center justify-center gap-2">
          <span className="text-xs text-white/60">Declare rank:</span>
          <select
            value={rank}
            onChange={(e) => setRank(e.target.value)}
            className="bg-bg-raised text-white text-sm font-semibold rounded-lg px-3 py-2 border border-white/10 min-h-[44px]"
          >
            {availableRanks.length === 0 && <option value="">…</option>}
            {availableRanks.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </div>
      )}

      {/* Action buttons */}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button" onClick={doPlay} disabled={!canPlay}
          className="min-h-[52px] rounded-xl bg-play text-white font-bold text-sm shadow-lg
            disabled:opacity-35 active:scale-95 transition-all"
        >
          {busy ? '…' : `Play${selectedCardIds.length > 0 ? ` (${selectedCardIds.length})` : ''}`}
        </button>

        {hasPreviousPlay && !iAmLastPlayer ? (
          <button
            type="button" onClick={doBluff} disabled={!canBluff}
            className="min-h-[52px] rounded-xl bg-bluff text-white font-bold text-sm shadow-lg
              disabled:opacity-35 active:scale-95 transition-all"
          >
            Bluff!
          </button>
        ) : (
          <div /> // placeholder to keep grid layout
        )}

        <button
          type="button" onClick={doPass} disabled={!canPass}
          className="min-h-[52px] rounded-xl bg-pass text-white font-bold text-sm shadow-lg
            disabled:opacity-35 active:scale-95 transition-all"
        >
          Pass
        </button>
      </div>

      {/* Helper text */}
      {selectedCardIds.length === 0 && (
        <p className="text-center text-xs text-white/40">
          {isOpeningPlay ? 'Tap cards to select, then Play.' : `Playing as "${game.declaredRank}" — tap cards then Play, or Bluff / Pass.`}
        </p>
      )}
    </div>
  );
}
