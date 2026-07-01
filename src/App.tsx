import { useEffect, useState } from 'react';
import { useGameStore } from '@/store/gameStore';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import { api } from '@/lib/supabase';
import { loadSession, clearSession } from '@/lib/session';
import { Home } from '@/pages/Home';
import { Lobby } from '@/pages/Lobby';
import { GameTable } from '@/pages/GameTable';
import { WinnerDare } from '@/pages/WinnerDare';

type Screen = 'home' | 'room';

export default function App() {
  const session = useGameStore((s) => s.session);
  const setSession = useGameStore((s) => s.setSession);
  const state = useGameStore((s) => s.state);
  const reset = useGameStore((s) => s.reset);
  const [screen, setScreen] = useState<Screen>('home');
  const [booting, setBooting] = useState(true);

  // Resume previous session on load / refresh
  useEffect(() => {
    const saved = loadSession();
    if (!saved) { setBooting(false); return; }
    api.resumeSession(saved.sessionToken)
      .then((res: any) => {
        setSession({
          roomCode: res.room_code,
          playerId: res.player_id,
          sessionToken: res.session_token,
          roomId: res.room_id,
        });
        setScreen('room');
      })
      .catch(() => { clearSession(); })
      .finally(() => setBooting(false));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useRealtimeSync();

  function handleExit() {
    clearSession();
    reset();
    setSession(null);
    setScreen('home');
  }

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-bg">
        <div className="w-10 h-10 border-2 border-royal border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (screen === 'home' || !session) {
    return <Home onEnter={() => setScreen('room')} />;
  }

  const status = state?.room.status ?? 'lobby';

  if (status === 'lobby') return <Lobby onExit={handleExit} />;
  if (status === 'finished') return <WinnerDare onPlayAgain={() => {}} onLeave={handleExit} />;
  return <GameTable onExit={handleExit} onGameOver={() => {}} />;
}
