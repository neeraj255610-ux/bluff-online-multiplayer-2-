import { useEffect, useState } from 'react';
import { useGameStore } from '@/store/gameStore';
import { api } from '@/lib/supabase';
import { TopBar } from '@/components/TopBar';
import { clearSession } from '@/lib/session';

export function Lobby({ onExit }: { onExit: () => void }) {
  const state = useGameStore((s) => s.state);
  const session = useGameStore((s) => s.session);
  const pushToast = useGameStore((s) => s.pushToast);
  const wasKicked = useGameStore((s) => s.wasKicked);
  const setWasKicked = useGameStore((s) => s.setWasKicked);
  const reset = useGameStore((s) => s.reset);
  const setSession = useGameStore((s) => s.setSession);
  const [starting, setStarting] = useState(false);

  // Handle being kicked from lobby too
  useEffect(() => {
    if (!wasKicked) return;
    setWasKicked(false);
    clearSession();
    reset();
    setSession(null);
    onExit();
  }, [wasKicked]);

  if (!state) return <LobbySkeleton />;

  const me = state.players.find((p) => p.isYou);
  const isHost = !!me?.isHost;
  const canStart = state.players.length >= 2;
  const inviteUrl = `${window.location.origin}/?room=${state.room.roomCode}`;

  async function start() {
    if (!session) return;
    setStarting(true);
    try { await api.startGame(session.sessionToken); }
    catch (e: any) { pushToast(e.message ?? 'Could not start game.', 'error'); }
    finally { setStarting(false); }
  }

  function shareInvite() {
    if (!state) return;
    if (navigator.share) {
      navigator.share({ title: 'Join my Bluff game!', text: `Room code: ${state.room.roomCode}`, url: inviteUrl }).catch(() => {});
    } else {
      navigator.clipboard.writeText(inviteUrl);
      pushToast('Invite link copied!', 'success');
    }
  }

  function whatsappShare() {
    if (!state) return;
    const text = encodeURIComponent(`Join my Bluff game! Room code: ${state.room.roomCode}\n${inviteUrl}`);
    window.open(`https://wa.me/?text=${text}`, '_blank');
  }

  return (
    <div className="min-h-screen flex flex-col">
      <TopBar onExit={onExit} />
      <div className="flex-1 flex flex-col items-center px-5 py-6 gap-5 overflow-y-auto">

        <div className="text-center">
          <div className="text-xs text-white/50 font-semibold tracking-widest mb-1">ROOM CODE</div>
          <div className="text-5xl font-extrabold tracking-[0.2em]">{state.room.roomCode}</div>
          <div className="text-xs text-white/40 mt-1">{state.players.length}/6 players</div>
        </div>

        {/* Share buttons */}
        <div className="flex gap-2 flex-wrap justify-center">
          <button type="button" onClick={() => { navigator.clipboard.writeText(state.room.roomCode); pushToast('Code copied!', 'success'); }}
            className="min-h-[44px] px-4 rounded-xl bg-bg-raised border border-white/10 text-sm font-semibold">
            Copy Code
          </button>
          <button type="button" onClick={shareInvite}
            className="min-h-[44px] px-4 rounded-xl bg-bg-raised border border-white/10 text-sm font-semibold">
            Share Link
          </button>
          <button type="button" onClick={whatsappShare}
            className="min-h-[44px] px-4 rounded-xl bg-[#25D366]/20 text-[#25D366] border border-[#25D366]/30 text-sm font-semibold">
            WhatsApp
          </button>
        </div>

        {/* Player list — supports up to 6 */}
        <div className="w-full max-w-sm space-y-2">
          <div className="text-xs text-white/50 font-semibold px-1">
            PLAYERS ({state.players.length}/6)
          </div>
          {state.players.map((p) => (
            <div key={p.id} className="flex items-center justify-between bg-bg-panel rounded-xl px-4 py-3 border border-white/5">
              <div className="flex items-center gap-2">
                <span className="font-semibold">{p.nickname}</span>
                {p.isHost && <span className="text-xs text-gold">👑</span>}
                {p.isYou && <span className="text-xs text-white/40">(you)</span>}
              </div>
              <span className={`w-2.5 h-2.5 rounded-full ${p.connectionStatus === 'online' ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'}`} />
            </div>
          ))}
          {/* Empty slot indicators */}
          {state.players.length < 6 && (
            <div className="flex items-center bg-bg-panel/40 rounded-xl px-4 py-3 border border-dashed border-white/10 text-white/30 text-sm">
              Waiting for players… (need {Math.max(0, 2 - state.players.length)} more to start)
            </div>
          )}
        </div>

        {/* Start / waiting */}
        <div className="w-full max-w-sm mt-auto space-y-3 pb-4">
          {isHost ? (
            <button
              type="button" onClick={start} disabled={!canStart || starting}
              className="w-full min-h-[52px] rounded-2xl bg-royal font-bold text-base disabled:opacity-40 active:scale-95 transition-transform"
            >
              {starting ? 'Starting…' : canStart ? `Start Game (${state.players.length} players)` : 'Need 2+ players to start'}
            </button>
          ) : (
            <div className="text-center text-sm text-white/50 py-3">Waiting for the host to start…</div>
          )}
        </div>
      </div>
    </div>
  );
}

function LobbySkeleton() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 px-6">
      <div className="w-10 h-10 border-2 border-royal border-t-transparent rounded-full animate-spin" />
    </div>
  );
}
