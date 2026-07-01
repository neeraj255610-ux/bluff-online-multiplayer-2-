import { useState } from 'react';
import { api, GameApiError } from '@/lib/supabase';
import { saveSession } from '@/lib/session';
import { useGameStore } from '@/store/gameStore';
import { sounds } from '@/lib/sounds';

export function Home({ onEnter }: { onEnter: () => void }) {
  const setSession = useGameStore((s) => s.setSession);
  const pushToast = useGameStore((s) => s.pushToast);
  const [nickname, setNickname] = useState('');
  const urlRoom = new URLSearchParams(window.location.search).get('room');
  const [mode, setMode] = useState<'none' | 'create' | 'join'>(urlRoom ? 'join' : 'none');
  const [roomCode, setRoomCode] = useState(urlRoom ?? '');
  const [busy, setBusy] = useState(false);

  async function handleCreate() {
    if (!nickname.trim()) { pushToast('Please enter your name.', 'error'); return; }
    setBusy(true);
    try {
      const res: any = await api.createRoom(nickname.trim());
      const session = { roomCode: res.room_code, playerId: res.player_id, sessionToken: res.session_token, roomId: res.room_id };
      saveSession(session); setSession(session);
      sounds.play('tap'); onEnter();
    } catch (e: any) {
      pushToast(e instanceof GameApiError ? e.message : 'Could not create room.', 'error');
    } finally { setBusy(false); }
  }

  async function handleJoin() {
    if (!nickname.trim()) { pushToast('Please enter your name.', 'error'); return; }
    if (!/^\d{6}$/.test(roomCode.trim())) { pushToast('Enter the 6-digit room code.', 'error'); return; }
    setBusy(true);
    try {
      const res: any = await api.joinRoom(roomCode.trim(), nickname.trim());
      const session = { roomCode: res.room_code, playerId: res.player_id, sessionToken: res.session_token, roomId: res.room_id };
      saveSession(session); setSession(session);
      sounds.play('tap'); onEnter();
    } catch (e: any) {
      pushToast(e instanceof GameApiError ? e.message : 'Could not join room.', 'error');
    } finally { setBusy(false); }
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-6 py-10">
      <div className="text-center mb-10">
        <h1 className="text-4xl font-extrabold tracking-tight">Bluff</h1>
        <p className="text-white/50 text-sm mt-1">Lie. Call it. Win.</p>
      </div>

      <div className="w-full max-w-xs space-y-4">
        <input
          value={nickname}
          onChange={(e) => setNickname(e.target.value.slice(0, 20))}
          placeholder="Your Name"
          className="w-full bg-bg-panel border border-white/10 rounded-2xl px-4 py-4 text-base font-semibold outline-none focus:ring-2 focus:ring-royal min-h-[52px]"
        />

        {mode === 'none' && (
          <div className="space-y-3">
            <button
              type="button" onClick={() => setMode('create')} disabled={busy}
              className="w-full min-h-[52px] rounded-2xl bg-royal font-bold text-base active:scale-95 transition-transform"
            >
              Create Room
            </button>
            <button
              type="button" onClick={() => setMode('join')} disabled={busy}
              className="w-full min-h-[52px] rounded-2xl bg-bg-raised border border-white/10 font-bold text-base active:scale-95 transition-transform"
            >
              Join Room
            </button>
          </div>
        )}

        {mode === 'create' && (
          <div className="space-y-3">
            <button
              type="button" onClick={handleCreate} disabled={busy}
              className="w-full min-h-[52px] rounded-2xl bg-royal font-bold text-base active:scale-95 transition-transform disabled:opacity-50"
            >
              {busy ? 'Creating…' : 'Confirm — Create Room'}
            </button>
            <button type="button" onClick={() => setMode('none')} className="w-full text-sm text-white/50 min-h-[44px]">Back</button>
          </div>
        )}

        {mode === 'join' && (
          <div className="space-y-3">
            <input
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="6-digit room code"
              inputMode="numeric"
              className="w-full bg-bg-panel border border-white/10 rounded-2xl px-4 py-4 text-base font-semibold outline-none focus:ring-2 focus:ring-royal tracking-widest text-center min-h-[52px]"
            />
            <button
              type="button" onClick={handleJoin} disabled={busy}
              className="w-full min-h-[52px] rounded-2xl bg-royal font-bold text-base active:scale-95 transition-transform disabled:opacity-50"
            >
              {busy ? 'Joining…' : 'Confirm — Join Room'}
            </button>
            <button type="button" onClick={() => setMode('none')} className="w-full text-sm text-white/50 min-h-[44px]">Back</button>
          </div>
        )}
      </div>
    </div>
  );
}
