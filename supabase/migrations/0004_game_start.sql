-- =========================================================
-- GAME ENGINE — start_game / dealing / turn helpers
-- =========================================================

-- Build & shuffle a 52-card deck as jsonb array
create or replace function fresh_shuffled_deck() returns jsonb as $$
declare
  ranks text[] := array['A','2','3','4','5','6','7','8','9','10','J','Q','K'];
  suits text[] := array['S','H','D','C'];
  deck jsonb := '[]'::jsonb;
  r text; s text;
begin
  foreach r in array ranks loop
    foreach s in array suits loop
      deck := deck || jsonb_build_array(jsonb_build_object('id', r || s, 'rank', r, 'suit', s));
    end loop;
  end loop;
  -- shuffle using random ordering
  select jsonb_agg(elem order by random()) into deck
  from jsonb_array_elements(deck) elem;
  return deck;
end;
$$ language plpgsql;

-- returns ordered array of player_ids (by seat) who are not finished, starting search from given seat (circular)
create or replace function next_unfinished_player(p_game_id uuid, p_after_player_id uuid) returns uuid as $$
declare
  v_room_id uuid;
  v_after_seat int;
  v_next uuid;
begin
  select room_id into v_room_id from games where id = p_game_id;
  select seat_number into v_after_seat from players where id = p_after_player_id;

  select p.id into v_next
  from players p
  where p.room_id = v_room_id and p.finished_position is null
    and p.seat_number > v_after_seat
  order by p.seat_number asc limit 1;

  if v_next is null then
    select p.id into v_next
    from players p
    where p.room_id = v_room_id and p.finished_position is null
    order by p.seat_number asc limit 1;
  end if;

  return v_next;
end;
$$ language plpgsql;

create or replace function count_unfinished(p_game_id uuid) returns int as $$
declare v_room_id uuid; v_c int;
begin
  select room_id into v_room_id from games where id = p_game_id;
  select count(*) into v_c from players where room_id = v_room_id and finished_position is null;
  return v_c;
end;
$$ language plpgsql;

-- ---------------------------------------------------------
-- start_game (host only). Deals cards, picks random starter, opens lobby->round_active state.
-- ---------------------------------------------------------
create or replace function start_game(p_session_token uuid) returns jsonb as $$
declare
  v_player players;
  v_room rooms;
  v_count int;
  v_game games;
  v_deck jsonb;
  v_players uuid[];
  v_n int;
  v_per int;
  v_extra int;
  v_idx int := 1;
  pid uuid;
  v_hand jsonb;
  v_cursor int := 1;
  v_starter uuid;
begin
  select * into v_player from players where session_token = p_session_token;
  if not found then raise exception 'SESSION_NOT_FOUND'; end if;
  select * into v_room from rooms where id = v_player.room_id for update;

  if v_room.host_player_id <> v_player.id then raise exception 'NOT_HOST'; end if;
  if v_room.game_status <> 'lobby' then raise exception 'GAME_ALREADY_STARTED'; end if;

  select count(*) into v_count from players where room_id = v_room.id;
  if v_count < 2 then raise exception 'NOT_ENOUGH_PLAYERS'; end if;

  -- reset any prior finished_position (defensive)
  update players set finished_position = null, cards_remaining = 0 where room_id = v_room.id;

  insert into games (room_id, current_state, current_round, passed_player_ids)
  values (v_room.id, 'round_active', 1, '{}') returning * into v_game;

  update rooms set current_game_id = v_game.id, game_status = 'round_active' where id = v_room.id;

  v_deck := fresh_shuffled_deck();
  select array_agg(id order by seat_number) into v_players from players where room_id = v_room.id;
  v_n := array_length(v_players, 1);
  v_per := 52 / v_n;
  v_extra := 52 % v_n;

  -- random starter
  v_starter := v_players[1 + floor(random() * v_n)::int];

  v_idx := 1;
  foreach pid in array v_players loop
    declare
      v_take int := v_per + (case when v_idx <= v_extra then 1 else 0 end);
      v_cards jsonb;
    begin
      select jsonb_agg(elem) into v_cards
      from (
        select elem from jsonb_array_elements(v_deck) with ordinality as t(elem, ord)
        where ord >= v_cursor and ord < v_cursor + v_take
      ) s;
      v_cursor := v_cursor + v_take;
      insert into hands (game_id, player_id, cards) values (v_game.id, pid, coalesce(v_cards,'[]'::jsonb));
      update players set cards_remaining = v_take where id = pid;
    end;
    v_idx := v_idx + 1;
  end loop;

  insert into piles (game_id, cards, pile_size) values (v_game.id, '[]'::jsonb, 0);

  update games set round_starter_id = v_starter, current_turn_player_id = v_starter,
    effective_starter_id = v_starter,
    declared_rank = null, last_play_player_id = null, last_play_cards = null, last_play_count = null,
    passed_player_ids = '{}', turn_deadline = now() + interval '45 seconds', turn_seq = turn_seq + 1
    where id = v_game.id;

  insert into rounds (game_id, round_number, starter_id) values (v_game.id, 1, v_starter);

  insert into moves (game_id, move_number, player_id, action, result)
  values (v_game.id, 0, v_starter, 'round_start', jsonb_build_object('message', 'Game started'));

  perform touch_sync(v_room.id, jsonb_build_object('type','game_started'));

  return jsonb_build_object('game_id', v_game.id, 'starter', v_starter);
end;
$$ language plpgsql security definer;

-- effective_starter_id: tracks who must take the "final turn" that can discard the pile.
-- Normally equals round_starter_id. If that player finishes mid-round (empties hand),
-- it is reassigned to last_successful_player_id so the discard mechanism never deadlocks.
alter table games add column if not exists effective_starter_id uuid references players(id);
update games set effective_starter_id = round_starter_id where effective_starter_id is null;
