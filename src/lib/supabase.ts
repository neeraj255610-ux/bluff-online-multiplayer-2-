import { createClient } from '@supabase/supabase-js';
import type { ChatMessage, RoomStateResponse, SessionInfo, WinnerScreenData } from '@/types/game';

const url = import.meta.env.VITE_SUPABASE_URL as string;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

if (!url || !anonKey) {
  // eslint-disable-next-line no-console
  console.error('Missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY. Copy .env.example to .env.local and fill in your project values.');
}

export const supabase = createClient(url, anonKey, {
  auth: { persistSession: false },
  realtime: { params: { eventsPerSecond: 10 } },
});

export class GameApiError extends Error {
  code: string;
  constructor(code: string) {
    super(humanizeError(code));
    this.code = code;
    this.name = 'GameApiError';
  }
}

export function humanizeError(code: string): string {
  const map: Record<string, string> = {
    NICKNAME_REQUIRED: 'Please enter your name.',
    ROOM_NOT_FOUND: 'Room not found. Check the code and try again.',
    ROOM_FULL: 'Room is Full',
    GAME_ALREADY_STARTED: 'This game has already started.',
    SESSION_NOT_FOUND: 'Your session expired. Please rejoin.',
    NOT_HOST: 'Only the host can do that.',
    NOT_ENOUGH_PLAYERS: 'Need at least 2 players to start.',
    NOT_YOUR_TURN: "It's not your turn.",
    NO_ACTIVE_GAME: 'No active game right now.',
    INVALID_STATE: 'That action is not available right now.',
    NO_CARDS_SELECTED: 'Select at least one card.',
    INVALID_CARD_SELECTION: "Those cards aren't in your hand.",
    RANK_REQUIRED: 'Choose a rank to declare.',
    RANK_NOT_IN_HAND: "You can only declare a rank you're holding.",
    ALREADY_FINISHED: 'You have already finished this game.',
    NO_PREVIOUS_PLAY_TO_CHALLENGE: 'There is no play to challenge yet.',
    CANNOT_BLUFF_OWN_PLAY: "You can't challenge your own play.",
    CANNOT_PASS_BEFORE_OPENING_PLAY: 'You must declare a rank and play to open the round.',
    EMPTY_MESSAGE: 'Message cannot be empty.',
    INVALID_EMOJI: 'Invalid reaction.',
    GAME_NOT_FINISHED: 'Game has not finished yet.',
    CANNOT_KICK_SELF: "You can't kick yourself.",
    PLAYER_NOT_FOUND: 'Player not found in this room.',
  };
  return map[code] ?? 'Something went wrong. Please try again.';
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    const code = (error as any).message?.match(/^([A-Z_]+)/)?.[1] ?? error.message;
    throw new GameApiError(code);
  }
  return data as T;
}

export const api = {
  createRoom: (nickname: string) => rpc<SessionInfo & { room_code: string; player_id: string; session_token: string; room_id: string }>('create_room', { p_nickname: nickname }),
  joinRoom: (roomCode: string, nickname: string) => rpc<any>('join_room', { p_room_code: roomCode, p_nickname: nickname }),
  resumeSession: (sessionToken: string) => rpc<any>('resume_session', { p_session_token: sessionToken }),
  heartbeat: (sessionToken: string, status: string = 'online') => rpc<void>('heartbeat', { p_session_token: sessionToken, p_status: status }),
  leaveRoom: (sessionToken: string) => rpc<void>('leave_room', { p_session_token: sessionToken }),
  toggleReady: (sessionToken: string, ready: boolean) => rpc<void>('toggle_ready', { p_session_token: sessionToken, p_ready: ready }),
  startGame: (sessionToken: string) => rpc<any>('start_game', { p_session_token: sessionToken }),
  playCards: (sessionToken: string, cardIds: string[], declaredRank?: string | null) =>
    rpc<any>('play_cards', { p_session_token: sessionToken, p_card_ids: cardIds, p_declared_rank: declaredRank ?? null }),
  passTurn: (sessionToken: string) => rpc<any>('pass_turn', { p_session_token: sessionToken }),
  callBluff: (sessionToken: string) => rpc<any>('call_bluff', { p_session_token: sessionToken }),
  getRoomState: (sessionToken: string) => rpc<RoomStateResponse>('get_room_state', { p_session_token: sessionToken }),
  getAvailableRanks: (sessionToken: string) => rpc<string[]>('get_my_available_ranks', { p_session_token: sessionToken }),
  getChat: (sessionToken: string, since?: string) => rpc<ChatMessage[]>('get_chat', { p_session_token: sessionToken, p_since: since ?? null }),
  sendChat: (sessionToken: string, message: string) => rpc<void>('send_chat', { p_session_token: sessionToken, p_message: message }),
  sendEmoji: (sessionToken: string, emoji: string) => rpc<void>('send_emoji', { p_session_token: sessionToken, p_emoji: emoji }),
  getWinnerScreen: (sessionToken: string) => rpc<WinnerScreenData>('get_winner_screen', { p_session_token: sessionToken }),
  playAgain: (sessionToken: string) => rpc<void>('play_again', { p_session_token: sessionToken }),
  autoPassIfExpired: (roomId: string) => rpc<any>('auto_pass_if_expired', { p_room_id: roomId }),
  kickPlayer: (sessionToken: string, targetPlayerId: string) => rpc<any>('kick_player', { p_session_token: sessionToken, p_target_player_id: targetPlayerId }),
  endGameToLobby: (sessionToken: string) => rpc<any>('end_game_to_lobby', { p_session_token: sessionToken }),
};
