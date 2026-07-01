import type { PlayerView } from '@/types/game';

const STATUS_DOT: Record<string, string> = {
  online: 'bg-emerald-400', away: 'bg-amber-400', reconnecting: 'bg-amber-400 animate-pulse', disconnected: 'bg-red-500',
};
const STATUS_LABEL: Record<string, string> = {
  online: 'Online', away: 'Away', reconnecting: 'Reconnecting…', disconnected: 'Disconnected',
};

function initials(name: string) {
  return name.trim().split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
}

const AVATAR_COLORS = ['#3B5BFF', '#F59E0B', '#22C55E', '#EF4444', '#A855F7', '#06B6D4'];
function avatarColor(seat: number) { return AVATAR_COLORS[seat % AVATAR_COLORS.length]; }

export function OpponentPanel({
  player, isCurrentTurn, hasPassed,
}: { player: PlayerView; isCurrentTurn: boolean; hasPassed: boolean }) {
  return (
    <div
      className={`flex items-center gap-2 bg-bg-panel rounded-xl px-2.5 py-2 min-w-0 border transition-colors
        ${isCurrentTurn ? 'border-royal shadow-glow' : 'border-white/5'}`}
    >
      {/* Cards Left — pinned to the LEFT, always visible, never under avatar/name */}
      <div className="flex flex-col items-center justify-center shrink-0 w-9">
        <span className="text-[10px] text-white/50 leading-none">Cards</span>
        <span className="text-lg font-extrabold leading-none tabular-nums">{player.cardsRemaining}</span>
      </div>

      <div
        className="w-9 h-9 rounded-full flex items-center justify-center font-bold text-sm shrink-0 ring-2 ring-white/15"
        style={{ backgroundColor: avatarColor(player.seatNumber) }}
      >
        {initials(player.nickname)}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1">
          <span className="text-sm font-semibold truncate max-w-[6.5rem]">{player.nickname}</span>
          {player.isHost && <span className="text-[10px] text-gold shrink-0">👑</span>}
        </div>
        <div className="flex items-center gap-1 text-[10px] text-white/50">
          <span className={`w-1.5 h-1.5 rounded-full ${STATUS_DOT[player.connectionStatus]}`} aria-hidden />
          <span className="truncate">{hasPassed ? 'Passed' : STATUS_LABEL[player.connectionStatus]}</span>
        </div>
      </div>

      {isCurrentTurn && (
        <span className="text-[10px] font-extrabold text-royal shrink-0 animate-pulseGlow">TURN</span>
      )}
      {player.finishedPosition && (
        <span className="text-base shrink-0">{['🥇', '🥈', '🥉'][player.finishedPosition - 1] ?? '😄'}</span>
      )}
    </div>
  );
}
