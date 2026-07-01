import { useEffect, useRef, useCallback } from 'react';
import { supabase, api } from '@/lib/supabase';
import { useGameStore } from '@/store/gameStore';
import { sounds } from '@/lib/sounds';

const HEARTBEAT_MS = 8000;
const POLL_MS = 5000; // fallback polling interval

export function useRealtimeSync() {
  const session = useGameStore((s) => s.session);
  const setState = useGameStore((s) => s.setState);
  const appendChat = useGameStore((s) => s.appendChat);
  const pushEmoji = useGameStore((s) => s.pushEmoji);
  const pushToast = useGameStore((s) => s.pushToast);
  const setConnection = useGameStore((s) => s.setConnection);
  const setWasKicked = useGameStore((s) => s.setWasKicked);
  const clearOptimisticRemoved = useGameStore((s) => s.clearOptimisticRemoved);

  // Stable refs so closures in intervals/events don't capture stale session
  const sessionRef = useRef(session);
  sessionRef.current = session;

  const lastMoveKey = useRef<string | null>(null);
  const lastChatTs = useRef<string | undefined>(undefined);
  const refreshing = useRef(false);
  const chatRefreshing = useRef(false);

  const refresh = useCallback(async () => {
    const s = sessionRef.current;
    if (!s || refreshing.current) return;
    refreshing.current = true;
    try {
      const data = await api.getRoomState(s.sessionToken);
      setState(data);
      // Clear optimistic state once real server state arrives
      clearOptimisticRemoved();
      setConnection('online');

      const move = data.lastMove;
      if (move) {
        const key = `${move.action}-${move.createdAt}`;
        if (key !== lastMoveKey.current) {
          announceMove(data, lastMoveKey.current);
          lastMoveKey.current = key;
        }
      }
    } catch (e: any) {
      if (e?.code === 'SESSION_NOT_FOUND' || e?.code === 'ROOM_GONE') {
        pushToast('Your session expired or room was closed.', 'error');
      } else {
        setConnection('reconnecting');
      }
    } finally {
      refreshing.current = false;
    }
  }, []);

  const refreshChat = useCallback(async () => {
    const s = sessionRef.current;
    if (!s || chatRefreshing.current) return;
    chatRefreshing.current = true;
    try {
      const msgs = await api.getChat(s.sessionToken, lastChatTs.current);
      if (msgs && msgs.length > 0) {
        const isFirstLoad = !lastChatTs.current;
        lastChatTs.current = msgs[msgs.length - 1].createdAt;
        appendChat(msgs);
        if (!isFirstLoad) sounds.play('chat');
      }
    } catch { /* non-fatal */ }
    finally { chatRefreshing.current = false; }
  }, []);

  function announceMove(data: any, prevKey: string | null) {
    const move = data.lastMove;
    if (!move || !prevKey) return; // skip on first load
    const playerName = data.players.find((p: any) => p.id === move.playerId)?.nickname;
    switch (move.action) {
      case 'play': sounds.play('play'); sounds.haptic(10); break;
      case 'pass': sounds.play('pass'); break;
      case 'bluff':
        sounds.play('flip');
        setTimeout(() => sounds.play('bluff'), 350);
        break;
      case 'discard':
        sounds.play('discard');
        pushToast('Pile discarded — new round!', 'info');
        break;
      case 'finish':
        pushToast(`${playerName ?? 'A player'} finished! 🎉`, 'success');
        break;
      case 'game_over':
        sounds.play('victory');
        break;
      case 'player_kicked':
        pushToast(`${data.lastMove.result?.nickname ?? 'A player'} was removed.`, 'info');
        break;
    }
  }

  useEffect(() => {
    if (!session) return;

    // Reset chat timestamp on new session
    lastChatTs.current = undefined;
    lastMoveKey.current = null;

    // Initial load
    refresh();
    refreshChat();

    const channel = supabase
      .channel(`room_sync_${session.roomId}`, { config: { presence: { key: session.playerId } } })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'room_sync', filter: `room_id=eq.${session.roomId}` },
        (payload: any) => {
          const evt = payload.new?.last_event_payload;
          if (!evt) { refresh(); return; }

          // Handle specific event types without a full refresh where possible
          if (evt.type === 'chat') {
            refreshChat();
            // Also refresh game state in case play happened
            refresh();
            return;
          }

          if (evt.type === 'emoji') {
            pushEmoji({ id: crypto.randomUUID(), emoji: evt.emoji, sender: evt.sender, ts: Date.now() });
            sounds.play('emoji');
            return; // emoji only — no need to reload full state
          }

          if (evt.type === 'player_kicked') {
            // Check if WE were kicked
            if (evt.player_id === session.playerId) {
              setWasKicked(true);
              return;
            }
          }

          // All other events (play, bluff, pass, discard, game_started, etc.) need a state refresh
          refresh();
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setConnection('online');
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setConnection('reconnecting');
          // Force a refresh when reconnecting so state isn't stale
          setTimeout(refresh, 1000);
        }
      });

    const heartbeatTimer = setInterval(() => {
      api.heartbeat(session.sessionToken, document.visibilityState === 'visible' ? 'online' : 'away')
        .catch(() => {});
    }, HEARTBEAT_MS);

    // Fallback poll — slower than before since realtime is reliable; mainly for reconnect safety
    const pollTimer = setInterval(refresh, POLL_MS);

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        refresh();
        refreshChat();
      }
    };
    document.addEventListener('visibilitychange', onVisible);

    const onOnline = () => { setConnection('online'); refresh(); refreshChat(); };
    const onOffline = () => setConnection('offline');
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      supabase.removeChannel(channel);
      clearInterval(heartbeatTimer);
      clearInterval(pollTimer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [session?.sessionToken]); // eslint-disable-line react-hooks/exhaustive-deps

  return { refresh, refreshChat };
}
