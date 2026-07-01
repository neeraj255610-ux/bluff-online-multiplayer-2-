export type Rank = 'A'|'2'|'3'|'4'|'5'|'6'|'7'|'8'|'9'|'10'|'J'|'Q'|'K';
export type Suit = 'S'|'H'|'D'|'C';

export interface Card { id: string; rank: Rank; suit: Suit; }

export type ConnectionStatus = 'online' | 'away' | 'reconnecting' | 'disconnected';
export type RoomStatus = 'lobby' | 'starting' | 'dealing' | 'round_active' | 'bluff_resolution' | 'discard' | 'finished';
export type GameState = 'starting' | 'dealing' | 'round_active' | 'bluff_resolution' | 'discard' | 'next_round' | 'finished';

export interface PlayerView {
  id: string;
  nickname: string;
  seatNumber: number;
  connectionStatus: ConnectionStatus;
  cardsRemaining: number;
  finishedPosition: number | null;
  isHost: boolean;
  isReady: boolean;
  isYou: boolean;
}

export interface RoomView {
  id: string;
  roomCode: string;
  status: RoomStatus;
  hostPlayerId: string | null;
  settings: { clearChatOnPlayAgain?: boolean };
}

export interface GameView {
  id: string;
  currentRound: number;
  currentTurnPlayerId: string | null;
  roundStarterId: string | null;
  declaredRank: Rank | null;
  lastPlayPlayerId: string | null;
  lastPlayCount: number | null;
  passedPlayerIds: string[];
  currentState: GameState;
  turnDeadline: string | null;
  turnSeq: number;
  pileSize: number;
}

export interface LastMove {
  action: string;
  playerId: string | null;
  result: any;
  createdAt: string;
}

export interface RoomStateResponse {
  room: RoomView;
  me: { id: string; nickname: string; isHost: boolean };
  players: PlayerView[];
  game: GameView | null;
  myHand: Card[];
  lastMove: LastMove | null;
}

export interface ChatMessage {
  id: string;
  senderId: string | null;
  senderName: string;
  message: string;
  createdAt: string;
}

export interface EmojiEvent {
  id: string;
  emoji: string;
  sender: string;
  ts: number;
}

export interface WinnerScreenData {
  ranking: Array<{
    playerId: string; nickname: string; finalPosition: number;
    bluffChallengesWon: number; successfulBluffs: number; cardsPlayed: number;
  }>;
  durationSeconds: number;
  loserId: string;
  loserName: string;
  dare: { id: string; text: string };
}

export interface SessionInfo {
  roomCode: string;
  playerId: string;
  sessionToken: string;
  roomId: string;
}
