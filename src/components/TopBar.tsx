import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { sounds } from '@/lib/sounds';
import { useGameStore } from '@/store/gameStore';
import { api } from '@/lib/supabase';
import { clearSession } from '@/lib/session';

interface Props {
  onExit: () => void;
  showHostControls?: boolean;
}

export function TopBar({ onExit, showHostControls = false }: Props) {
  const state = useGameStore((s) => s.state);
  const session = useGameStore((s) => s.session);
  const connection = useGameStore((s) => s.connection);
  const pushToast = useGameStore((s) => s.pushToast);

  const [muted, setMuted] = useState(sounds.isMuted());
  const [modal, setModal] = useState<'none' | 'leave' | 'settings' | 'host'>('none');
  const [kickTarget, setKickTarget] = useState<{ id: string; name: string } | null>(null);
  const [endGameConfirm, setEndGameConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const code = state?.room.roomCode ?? '------';
  const me = state?.players.find((p) => p.isYou);
  const isHost = !!me?.isHost;
  const opponents = state?.players.filter((p) => !p.isYou) ?? [];

  const dotClass = connection === 'online'
    ? 'bg-emerald-400'
    : connection === 'reconnecting'
    ? 'bg-amber-400 animate-pulse'
    : 'bg-red-500';

  function copyCode() {
    navigator.clipboard.writeText(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
  }

  async function handleLeave() {
    setBusy(true);
    if (session) { try { await api.leaveRoom(session.sessionToken); } catch { /* ignore */ } }
    clearSession();
    onExit();
  }

  async function handleKick(targetId: string) {
    if (!session) return;
    setBusy(true);
    try {
      await api.kickPlayer(session.sessionToken, targetId);
      pushToast('Player removed.', 'success');
      setKickTarget(null);
      setModal('none');
    } catch (e: any) {
      pushToast(e.message ?? 'Could not remove player.', 'error');
    } finally { setBusy(false); }
  }

  async function handleEndGame() {
    if (!session) return;
    setBusy(true);
    try {
      await api.endGameToLobby(session.sessionToken);
      setEndGameConfirm(false);
      setModal('none');
      pushToast('Game ended. Returning to lobby…', 'info');
    } catch (e: any) {
      pushToast(e.message ?? 'Could not end game.', 'error');
    } finally { setBusy(false); }
  }

  return (
    <>
      {/* ─── Top bar ─── */}
      <div className="flex items-center justify-between px-3 py-2 bg-bg-panel/90 backdrop-blur border-b border-white/5 sticky top-0 z-30 gap-2">
        {/* Room code */}
        <button
          type="button" onClick={copyCode}
          className="flex items-center gap-1.5 min-h-[44px] px-2 rounded-lg active:bg-white/5"
        >
          <span className="text-[10px] text-white/40 font-semibold hidden sm:inline">ROOM</span>
          <span className="text-base font-extrabold tracking-widest">{code}</span>
          <span className="text-xs text-white/40">{copied ? '✓' : '⧉'}</span>
        </button>

        {/* Center: connection + sound */}
        <div className="flex items-center gap-2">
          <span className={`w-2 h-2 rounded-full ${dotClass}`} aria-hidden />
          <button
            type="button"
            onClick={() => { const m = !muted; sounds.setMuted(m); setMuted(m); }}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-lg rounded-lg active:bg-white/5"
            aria-label={muted ? 'Unmute' : 'Mute'}
          >
            {muted ? '🔇' : '🔊'}
          </button>
          {/* Host controls button */}
          {showHostControls && isHost && (
            <button
              type="button" onClick={() => setModal('host')}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center text-lg rounded-lg active:bg-white/5"
              aria-label="Host Controls"
            >
              👑
            </button>
          )}
        </div>

        {/* Always-visible red Leave button */}
        <button
          type="button" onClick={() => setModal('leave')}
          className="min-h-[40px] px-3 rounded-xl border-2 border-bluff text-bluff font-bold text-sm active:bg-bluff/10 transition-colors shrink-0"
          aria-label="Leave game"
        >
          Leave
        </button>
      </div>

      {/* ─── Modals ─── */}
      <AnimatePresence>
        {modal !== 'none' && (
          <motion.div
            key="overlay"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/70 flex items-end sm:items-center justify-center"
            onClick={() => { setModal('none'); setKickTarget(null); setEndGameConfirm(false); }}
          >
            <motion.div
              initial={{ y: 60, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }}
              className="bg-bg-panel rounded-t-2xl sm:rounded-2xl w-full sm:w-96 p-5 space-y-3 border border-white/10"
              onClick={(e) => e.stopPropagation()}
            >

              {/* ── Leave confirmation ── */}
              {modal === 'leave' && (
                <>
                  <h3 className="text-lg font-bold">Leave Game?</h3>
                  <p className="text-sm text-white/60">
                    You will be removed from the room.
                    {isHost && ' Host will transfer to another player.'}
                  </p>
                  <button
                    type="button" onClick={handleLeave} disabled={busy}
                    className="w-full min-h-[48px] rounded-xl bg-bluff font-bold text-sm disabled:opacity-50 active:scale-95 transition-transform"
                  >
                    Yes, Leave Room
                  </button>
                  <button type="button" onClick={() => setModal('none')} className="w-full min-h-[44px] rounded-xl bg-white/5 font-semibold text-sm">
                    Cancel
                  </button>
                </>
              )}

              {/* ── Host controls ── */}
              {modal === 'host' && !kickTarget && !endGameConfirm && (
                <>
                  <h3 className="text-lg font-bold">👑 Host Controls</h3>

                  <div className="space-y-2">
                    <p className="text-xs text-white/50 font-semibold tracking-wide">KICK PLAYER</p>
                    {opponents.length === 0 && (
                      <p className="text-sm text-white/40">No other players to kick.</p>
                    )}
                    {opponents.map((p) => (
                      <button
                        key={p.id} type="button"
                        onClick={() => setKickTarget({ id: p.id, name: p.nickname })}
                        className="w-full flex items-center justify-between bg-bg-raised rounded-xl px-4 py-3 text-sm font-semibold active:bg-bluff/10 transition-colors"
                      >
                        <span>{p.nickname}</span>
                        <span className="text-bluff text-xs">Remove</span>
                      </button>
                    ))}
                  </div>

                  <div className="border-t border-white/10 pt-3">
                    <button
                      type="button" onClick={() => setEndGameConfirm(true)}
                      className="w-full min-h-[48px] rounded-xl bg-bluff/20 border border-bluff/50 text-bluff font-bold text-sm active:scale-95 transition-transform"
                    >
                      End Game → Return to Lobby
                    </button>
                  </div>

                  <button type="button" onClick={() => setModal('none')} className="w-full min-h-[44px] rounded-xl bg-white/5 font-semibold text-sm">
                    Close
                  </button>
                </>
              )}

              {/* ── Kick confirmation ── */}
              {modal === 'host' && kickTarget && (
                <>
                  <h3 className="text-lg font-bold">Remove {kickTarget.name}?</h3>
                  <p className="text-sm text-white/60">
                    {kickTarget.name} will be removed from the room immediately.
                    The game will continue normally for everyone else.
                  </p>
                  <button
                    type="button" onClick={() => handleKick(kickTarget.id)} disabled={busy}
                    className="w-full min-h-[48px] rounded-xl bg-bluff font-bold text-sm disabled:opacity-50 active:scale-95 transition-transform"
                  >
                    {busy ? 'Removing…' : `Yes, Remove ${kickTarget.name}`}
                  </button>
                  <button type="button" onClick={() => setKickTarget(null)} className="w-full min-h-[44px] rounded-xl bg-white/5 font-semibold text-sm">
                    Cancel
                  </button>
                </>
              )}

              {/* ── End game confirmation ── */}
              {modal === 'host' && endGameConfirm && (
                <>
                  <h3 className="text-lg font-bold">End Game?</h3>
                  <p className="text-sm text-white/60">
                    This will cancel the current game and return all players to the lobby.
                  </p>
                  <button
                    type="button" onClick={handleEndGame} disabled={busy}
                    className="w-full min-h-[48px] rounded-xl bg-bluff font-bold text-sm disabled:opacity-50 active:scale-95 transition-transform"
                  >
                    {busy ? 'Ending…' : 'Yes, End Game'}
                  </button>
                  <button type="button" onClick={() => setEndGameConfirm(false)} className="w-full min-h-[44px] rounded-xl bg-white/5 font-semibold text-sm">
                    Cancel
                  </button>
                </>
              )}

            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
