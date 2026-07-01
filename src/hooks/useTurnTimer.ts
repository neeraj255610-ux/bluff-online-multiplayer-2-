import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/supabase';
import { useGameStore } from '@/store/gameStore';

const TURN_SECONDS = 45;

/** Countdown is always derived from the server's turn_deadline — clients never own timer authority. */
export function useTurnTimer() {
  const game = useGameStore((s) => s.state?.game);
  const session = useGameStore((s) => s.session);
  const [secondsLeft, setSecondsLeft] = useState(TURN_SECONDS);
  const watchdogFired = useRef<string | null>(null);

  useEffect(() => {
    if (!game?.turnDeadline) { setSecondsLeft(TURN_SECONDS); return; }
    const deadline = new Date(game.turnDeadline).getTime();

    const tick = () => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSecondsLeft(remaining);

      // Watchdog: any client may nudge the server to auto-pass an expired turn.
      // The RPC is idempotent/guarded by turn_deadline, so duplicate calls across
      // multiple clients are harmless no-ops once the first one succeeds.
      const watchKey = `${game.turnSeq}`;
      if (remaining <= 0 && session && watchdogFired.current !== watchKey) {
        watchdogFired.current = watchKey;
        const jitter = Math.random() * 1200;
        setTimeout(() => { api.autoPassIfExpired(session.roomId).catch(() => {}); }, jitter);
      }
    };

    tick();
    const interval = setInterval(tick, 250);
    return () => clearInterval(interval);
  }, [game?.turnDeadline, game?.turnSeq, session?.roomId]);

  return { secondsLeft, totalSeconds: TURN_SECONDS };
}
