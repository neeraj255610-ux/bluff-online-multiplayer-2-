-- =========================================================
-- 0008: Increase room capacity to 6, add host control RPCs
-- =========================================================

-- Patch join_room to allow 6 players instead of 4
create or replace function join_room(p_room_code text, p_nickname text) returns jsonb as $$
declare
  v_room rooms;
  v_count int;
  v_seat int;
  v_player players;
  v_base text := left(trim(coalesce(p_nickname,'')), 20);
begin
  if v_base = '' then raise exception 'NICKNAME_REQUIRED'; end if;

  select * into v_room from rooms where room_code = p_room_code for update;
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  if v_room.game_status <> 'lobby' then raise exception 'GAME_ALREADY_STARTED'; end if;

  select count(*) into v_count from players where room_id = v_room.id;
  if v_count >= 6 then raise exception 'ROOM_FULL'; end if;   -- increased from 4 to 6

  select coalesce(max(seat_number)+1, 0) into v_seat from players where room_id = v_room.id;

  insert into players (room_id, nickname, base_nickname, seat_number)
  values (v_room.id, dedupe_nickname(v_room.id, v_base), v_base, v_seat)
  returning * into v_player;

  insert into reconnect_sessions (room_id, player_id, base_nickname, expires_at)
  values (v_room.id, v_player.id, v_base, now() + interval '24 hours')
  on conflict (player_id) do update set expires_at = now() + interval '24 hours';

  update rooms set last_activity = now() where id = v_room.id;

  perform touch_sync(v_room.id, jsonb_build_object('type','player_joined'));

  return jsonb_build_object(
    'room_code', v_room.room_code,
    'player_id', v_player.id,
    'session_token', v_player.session_token,
    'room_id', v_room.id
  );
end;
$$ language plpgsql security definer;

-- ---------------------------------------------------------
-- kick_player (host only)
-- ---------------------------------------------------------
create or replace function kick_player(p_session_token uuid, p_target_player_id uuid) returns jsonb as $$
declare
  v_host players;
  v_room rooms;
  v_target players;
begin
  select * into v_host from players where session_token = p_session_token;
  if not found then raise exception 'SESSION_NOT_FOUND'; end if;

  select * into v_room from rooms where id = v_host.room_id for update;
  if v_room.host_player_id <> v_host.id then raise exception 'NOT_HOST'; end if;
  if p_target_player_id = v_host.id then raise exception 'CANNOT_KICK_SELF'; end if;

  select * into v_target from players where id = p_target_player_id and room_id = v_room.id;
  if not found then raise exception 'PLAYER_NOT_FOUND'; end if;

  delete from players where id = v_target.id;

  update rooms set last_activity = now() where id = v_room.id;

  perform touch_sync(v_room.id, jsonb_build_object(
    'type', 'player_kicked',
    'player_id', v_target.id,
    'nickname', v_target.nickname
  ));

  return jsonb_build_object('ok', true, 'kicked', v_target.nickname);
end;
$$ language plpgsql security definer;

-- ---------------------------------------------------------
-- end_game_to_lobby (host only) — returns everyone to lobby
-- ---------------------------------------------------------
create or replace function end_game_to_lobby(p_session_token uuid) returns jsonb as $$
declare
  v_host players;
  v_room rooms;
begin
  select * into v_host from players where session_token = p_session_token;
  if not found then raise exception 'SESSION_NOT_FOUND'; end if;

  select * into v_room from rooms where id = v_host.room_id for update;
  if v_room.host_player_id <> v_host.id then raise exception 'NOT_HOST'; end if;

  update rooms set game_status = 'lobby', current_game_id = null where id = v_room.id;
  update players set finished_position = null, cards_remaining = 0, is_ready = false
    where room_id = v_room.id;

  perform touch_sync(v_room.id, jsonb_build_object('type', 'game_ended_by_host'));

  return jsonb_build_object('ok', true);
end;
$$ language plpgsql security definer;

-- Add grants for new RPCs
grant execute on function kick_player(uuid, uuid) to anon, authenticated;
grant execute on function end_game_to_lobby(uuid) to anon, authenticated;
