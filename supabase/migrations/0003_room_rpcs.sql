-- =========================================================
-- ROOM & PLAYER MANAGEMENT RPCs
-- All RPCs are SECURITY DEFINER so anon role never touches tables directly.
-- =========================================================

create or replace function gen_room_code() returns text as $$
declare
  code text;
  exists_already boolean;
begin
  loop
    code := lpad((floor(random()*1000000))::int::text, 6, '0');
    select exists(select 1 from rooms where room_code = code and game_status <> 'finished_deleted') into exists_already;
    exit when not exists_already;
  end loop;
  return code;
end;
$$ language plpgsql;

-- normalize + dedupe nickname within a room
create or replace function dedupe_nickname(p_room_id uuid, p_base text) returns text as $$
declare
  n text := trim(p_base);
  candidate text := n;
  suffix int := 2;
begin
  if n = '' then n := 'Player'; candidate := n; end if;
  n := left(n, 20);
  candidate := n;
  while exists(select 1 from players where room_id = p_room_id and nickname = candidate) loop
    candidate := left(n, 20 - length('(' || suffix || ')')) || '(' || suffix || ')';
    suffix := suffix + 1;
  end loop;
  return candidate;
end;
$$ language plpgsql;

-- ---------------------------------------------------------
-- create_room
-- ---------------------------------------------------------
create or replace function create_room(p_nickname text) returns jsonb as $$
declare
  v_room rooms;
  v_player players;
  v_base text := left(trim(coalesce(p_nickname,'')), 20);
begin
  if v_base = '' then
    raise exception 'NICKNAME_REQUIRED';
  end if;

  insert into rooms (room_code, game_status) values (gen_room_code(), 'lobby') returning * into v_room;

  insert into players (room_id, nickname, base_nickname, seat_number, is_host)
  values (v_room.id, v_base, v_base, 0, true)
  returning * into v_player;

  update rooms set host_player_id = v_player.id where id = v_room.id;

  insert into reconnect_sessions (room_id, player_id, base_nickname, expires_at)
  values (v_room.id, v_player.id, v_base, now() + interval '24 hours');

  return jsonb_build_object(
    'room_code', v_room.room_code,
    'player_id', v_player.id,
    'session_token', v_player.session_token,
    'room_id', v_room.id
  );
end;
$$ language plpgsql security definer;

-- ---------------------------------------------------------
-- join_room
-- ---------------------------------------------------------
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
  if v_count >= 4 then raise exception 'ROOM_FULL'; end if;

  select coalesce(max(seat_number)+1, 0) into v_seat from players where room_id = v_room.id;

  insert into players (room_id, nickname, base_nickname, seat_number)
  values (v_room.id, dedupe_nickname(v_room.id, v_base), v_base, v_seat)
  returning * into v_player;

  insert into reconnect_sessions (room_id, player_id, base_nickname, expires_at)
  values (v_room.id, v_player.id, v_base, now() + interval '24 hours');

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
-- reconnect_session: resume by session_token
-- ---------------------------------------------------------
create or replace function resume_session(p_session_token uuid) returns jsonb as $$
declare
  v_player players;
  v_room rooms;
begin
  select * into v_player from players where session_token = p_session_token;
  if not found then raise exception 'SESSION_NOT_FOUND'; end if;

  select * into v_room from rooms where id = v_player.room_id;
  if not found then raise exception 'ROOM_GONE'; end if;

  update players set connection_status = 'online', last_seen = now() where id = v_player.id;
  update rooms set last_activity = now() where id = v_room.id;

  perform touch_sync(v_room.id, jsonb_build_object('type','player_reconnected','player_id',v_player.id));

  return jsonb_build_object(
    'room_code', v_room.room_code,
    'player_id', v_player.id,
    'session_token', v_player.session_token,
    'room_id', v_room.id
  );
end;
$$ language plpgsql security definer;

-- ---------------------------------------------------------
-- heartbeat / presence
-- ---------------------------------------------------------
create or replace function heartbeat(p_session_token uuid, p_status text default 'online') returns void as $$
declare
  v_player players;
begin
  select * into v_player from players where session_token = p_session_token;
  if not found then return; end if;
  update players set last_seen = now(),
    connection_status = case when p_status in ('online','away','reconnecting','disconnected') then p_status else connection_status end
    where id = v_player.id;
  update rooms set last_activity = now() where id = v_player.room_id;
  perform touch_sync(v_player.room_id, jsonb_build_object('type','presence','player_id',v_player.id,'status',p_status));
end;
$$ language plpgsql security definer;

-- ---------------------------------------------------------
-- leave_room
-- ---------------------------------------------------------
create or replace function leave_room(p_session_token uuid) returns void as $$
declare
  v_player players;
  v_room rooms;
  v_next_host uuid;
  v_remaining int;
begin
  select * into v_player from players where session_token = p_session_token;
  if not found then return; end if;
  select * into v_room from rooms where id = v_player.room_id for update;

  delete from players where id = v_player.id;

  select count(*) into v_remaining from players where room_id = v_room.id;

  if v_remaining = 0 then
    delete from rooms where id = v_room.id;
    return;
  end if;

  if v_room.host_player_id = v_player.id then
    select id into v_next_host from players where room_id = v_room.id order by joined_at asc limit 1;
    update rooms set host_player_id = v_next_host where id = v_room.id;
    update players set is_host = true where id = v_next_host;
  end if;

  update rooms set last_activity = now() where id = v_room.id;
  perform touch_sync(v_room.id, jsonb_build_object('type','player_left','player_id',v_player.id));
end;
$$ language plpgsql security definer;

create or replace function toggle_ready(p_session_token uuid, p_ready boolean) returns void as $$
declare v_player players;
begin
  select * into v_player from players where session_token = p_session_token;
  if not found then raise exception 'SESSION_NOT_FOUND'; end if;
  update players set is_ready = p_ready where id = v_player.id;
  perform touch_sync(v_player.room_id, jsonb_build_object('type','ready_changed'));
end;
$$ language plpgsql security definer;
