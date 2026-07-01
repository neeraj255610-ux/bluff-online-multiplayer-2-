-- =========================================================
-- Bluff Online Multiplayer — Core Schema
-- =========================================================
create extension if not exists "pgcrypto";

-- ---------- ROOMS ----------
create table rooms (
  id uuid primary key default gen_random_uuid(),
  room_code text not null unique,
  host_player_id uuid,
  game_status text not null default 'lobby'
    check (game_status in ('lobby','starting','dealing','round_active','bluff_resolution','discard','finished')),
  current_game_id uuid,
  settings jsonb not null default '{"clearChatOnPlayAgain": false}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_activity timestamptz not null default now()
);
create index idx_rooms_code on rooms(room_code);
create index idx_rooms_activity on rooms(last_activity);

-- ---------- PLAYERS ----------
create table players (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms(id) on delete cascade,
  nickname text not null,
  base_nickname text not null,
  seat_number int not null,
  connection_status text not null default 'online'
    check (connection_status in ('online','away','reconnecting','disconnected')),
  cards_remaining int not null default 0,
  finished_position int,
  is_host boolean not null default false,
  is_ready boolean not null default false,
  session_token uuid not null default gen_random_uuid(),
  joined_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  stats jsonb not null default '{"bluffsCalledCorrect":0,"bluffsCalledWrong":0,"timesCaughtBluffing":0,"cardsPlayed":0}'::jsonb,
  unique(room_id, seat_number)
);
create index idx_players_room on players(room_id);
create index idx_players_nickname on players(room_id, base_nickname);
create unique index idx_players_session on players(session_token);

alter table rooms add constraint fk_rooms_host foreign key (host_player_id) references players(id) on delete set null;

-- ---------- GAMES ----------
create table games (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms(id) on delete cascade,
  current_round int not null default 0,
  current_turn_player_id uuid references players(id),
  round_starter_id uuid references players(id),
  declared_rank text,
  last_play_player_id uuid references players(id),     -- whoever made the immediately-previous play (challengeable)
  last_play_cards jsonb,                                -- [{id, rank, suit}] hidden from clients except owner; revealed on bluff
  last_play_count int,
  passed_player_ids uuid[] not null default '{}',
  last_successful_player_id uuid,                       -- last player whose play stood (used to pick next starter on discard)
  current_state text not null default 'round_active'
    check (current_state in ('starting','dealing','round_active','bluff_resolution','discard','next_round','finished')),
  winner_order uuid[] not null default '{}',
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  turn_deadline timestamptz,
  turn_seq bigint not null default 0,   -- monotonic sequence to prevent race conditions / stale actions
  version bigint not null default 1     -- optimistic concurrency token
);
create index idx_games_room on games(room_id);

alter table rooms add constraint fk_rooms_game foreign key (current_game_id) references games(id) on delete set null;

-- ---------- HANDS (private, never broadcast to other players) ----------
create table hands (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references games(id) on delete cascade,
  player_id uuid not null references players(id) on delete cascade,
  cards jsonb not null default '[]'::jsonb,  -- [{id, rank, suit}]
  unique(game_id, player_id)
);
create index idx_hands_game_player on hands(game_id, player_id);

-- ---------- ROUNDS (history) ----------
create table rounds (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references games(id) on delete cascade,
  round_number int not null,
  starter_id uuid references players(id),
  declared_rank text,
  pile_size int not null default 0,
  outcome text check (outcome in ('discarded','bluff_correct','bluff_incorrect')),
  winner_of_round uuid references players(id),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index idx_rounds_game on rounds(game_id);

-- ---------- PILE ----------
create table piles (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references games(id) on delete cascade unique,
  cards jsonb not null default '[]'::jsonb,
  pile_size int not null default 0,
  updated_at timestamptz not null default now()
);

-- ---------- MOVES (audit log) ----------
create table moves (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references games(id) on delete cascade,
  move_number bigint not null,
  player_id uuid references players(id),
  action text not null check (action in ('play','pass','bluff','auto_pass','discard','round_start','bluff_resolved','finish','game_over')),
  cards_played jsonb,
  declared_rank text,
  result jsonb,
  created_at timestamptz not null default now()
);
create index idx_moves_game on moves(game_id, move_number);

-- ---------- CHAT ----------
create table chat_messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms(id) on delete cascade,
  sender_id uuid references players(id),
  sender_name text not null,
  message text not null,
  created_at timestamptz not null default now()
);
create index idx_chat_room on chat_messages(room_id, created_at);

-- ---------- EMOJI REACTIONS ----------
create table emoji_reactions (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms(id) on delete cascade,
  sender_id uuid references players(id),
  sender_name text not null,
  emoji text not null,
  created_at timestamptz not null default now()
);
create index idx_emoji_room on emoji_reactions(room_id, created_at);

-- ---------- GAME STATISTICS (per finished game, per player) ----------
create table game_statistics (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references games(id) on delete cascade,
  player_id uuid references players(id),
  final_position int not null,
  bluff_challenges_won int not null default 0,
  successful_bluffs int not null default 0,
  cards_played int not null default 0,
  created_at timestamptz not null default now()
);
create index idx_stats_game on game_statistics(game_id);

-- ---------- DARES ----------
create table dares (
  id uuid primary key default gen_random_uuid(),
  text text not null unique
);

create table dare_history (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms(id) on delete cascade,
  dare_id uuid not null references dares(id),
  player_id uuid references players(id),
  used_at timestamptz not null default now()
);
create index idx_dare_history_room on dare_history(room_id, used_at);

-- ---------- RECONNECT SESSIONS ----------
create table reconnect_sessions (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms(id) on delete cascade,
  player_id uuid not null references players(id) on delete cascade,
  base_nickname text not null,
  reconnect_token uuid not null default gen_random_uuid(),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique(player_id)
);
create unique index idx_reconnect_token on reconnect_sessions(reconnect_token);

-- =========================================================
-- updated_at / last_activity maintenance
-- =========================================================
create or replace function touch_room() returns trigger as $$
begin
  update rooms set updated_at = now(), last_activity = now() where id = coalesce(new.room_id, new.id);
  return new;
end;
$$ language plpgsql;

create trigger trg_touch_room_players after insert or update on players
  for each row execute function touch_room();

-- =========================================================
-- Row Level Security
-- =========================================================
alter table rooms enable row level security;
alter table players enable row level security;
alter table games enable row level security;
alter table hands enable row level security;
alter table rounds enable row level security;
alter table piles enable row level security;
alter table moves enable row level security;
alter table chat_messages enable row level security;
alter table emoji_reactions enable row level security;
alter table game_statistics enable row level security;
alter table dares enable row level security;
alter table dare_history enable row level security;
alter table reconnect_sessions enable row level security;

-- All game-state mutation happens through SECURITY DEFINER RPC functions only.
-- Clients get read-only, session-scoped access via these policies.
-- The app passes the player's session_token as a Postgres setting (request header)
-- which we read via current_setting('request.jwt.claims', true) is not used here since
-- we use anonymous auth; instead we scope reads to room membership proven by session_token
-- cookie stored client-side and checked in RPCs. For SELECT policies we allow broad read
-- of *non-secret* tables and strictly forbid direct reads of `hands` (never exposed except
-- to the owner, enforced by a dedicated RPC).

-- Public read of dares list (used client-side optionally) - safe, no secrets.
create policy dares_read on dares for select using (true);

-- rooms/players/games/rounds/piles(size only via RPC)/moves/chat/emoji/stats/dare_history:
-- direct table SELECT is disabled for anon; all reads go through SECURITY DEFINER RPCs
-- (get_room_state, get_my_hand, etc.) which strip secret data appropriately.
-- This is the safest pattern for a no-auth, room-code-based game.
revoke all on hands from anon, authenticated;
revoke all on piles from anon, authenticated;

-- No direct anon policies are created for rooms/players/games/etc. (default deny).
-- Realtime broadcast uses a separate sanitized channel payload sent by RPCs via
-- supabase_realtime broadcast (pg_notify) rather than raw table replication of secret tables.
