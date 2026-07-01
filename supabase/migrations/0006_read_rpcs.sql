-- =========================================================
-- READ RPCs (sanitized — never expose other players' hands or pile contents)
-- =========================================================

create or replace function get_room_state(p_session_token uuid) returns jsonb as $$
declare
  v_player players;
  v_room rooms;
  v_game games;
  v_players jsonb;
  v_pile piles;
  v_my_hand jsonb := '[]'::jsonb;
  v_last_move jsonb;
begin
  select * into v_player from players where session_token = p_session_token;
  if not found then raise exception 'SESSION_NOT_FOUND'; end if;
  select * into v_room from rooms where id = v_player.room_id;
  if not found then raise exception 'ROOM_GONE'; end if;

  select jsonb_agg(jsonb_build_object(
    'id', p.id, 'nickname', p.nickname, 'seatNumber', p.seat_number,
    'connectionStatus', p.connection_status, 'cardsRemaining', p.cards_remaining,
    'finishedPosition', p.finished_position, 'isHost', p.is_host, 'isReady', p.is_ready,
    'isYou', p.id = v_player.id
  ) order by p.seat_number) into v_players
  from players p where p.room_id = v_room.id;

  if v_room.current_game_id is not null then
    select * into v_game from games where id = v_room.current_game_id;
    select * into v_pile from piles where game_id = v_game.id;
    select cards into v_my_hand from hands where game_id = v_game.id and player_id = v_player.id;

    select jsonb_build_object('action', m.action, 'playerId', m.player_id, 'result', m.result, 'createdAt', m.created_at)
    into v_last_move from moves m where m.game_id = v_game.id order by m.move_number desc limit 1;
  end if;

  return jsonb_build_object(
    'room', jsonb_build_object(
      'id', v_room.id, 'roomCode', v_room.room_code, 'status', v_room.game_status,
      'hostPlayerId', v_room.host_player_id, 'settings', v_room.settings
    ),
    'me', jsonb_build_object('id', v_player.id, 'nickname', v_player.nickname, 'isHost', v_player.is_host),
    'players', coalesce(v_players, '[]'::jsonb),
    'game', case when v_game.id is null then null else jsonb_build_object(
      'id', v_game.id, 'currentRound', v_game.current_round,
      'currentTurnPlayerId', v_game.current_turn_player_id,
      'roundStarterId', v_game.round_starter_id,
      'declaredRank', v_game.declared_rank,
      'lastPlayPlayerId', v_game.last_play_player_id,
      'lastPlayCount', v_game.last_play_count,
      'passedPlayerIds', v_game.passed_player_ids,
      'currentState', v_game.current_state,
      'turnDeadline', v_game.turn_deadline,
      'turnSeq', v_game.turn_seq,
      'pileSize', coalesce(v_pile.pile_size, 0)
    ) end,
    'myHand', coalesce(v_my_hand, '[]'::jsonb),
    'lastMove', v_last_move
  );
end;
$$ language plpgsql security definer;

-- available ranks in the requesting player's own hand (for the starter dropdown)
create or replace function get_my_available_ranks(p_session_token uuid) returns jsonb as $$
declare
  v_player players; v_room rooms; v_game games; v_hand hands; v_ranks jsonb;
begin
  select * into v_player from players where session_token = p_session_token;
  if not found then raise exception 'SESSION_NOT_FOUND'; end if;
  select * into v_room from rooms where id = v_player.room_id;
  select * into v_game from games where id = v_room.current_game_id;
  select * into v_hand from hands where game_id = v_game.id and player_id = v_player.id;
  select coalesce(jsonb_agg(distinct elem->>'rank'),'[]'::jsonb) into v_ranks
  from jsonb_array_elements(v_hand.cards) elem;
  return v_ranks;
end;
$$ language plpgsql security definer;

create or replace function get_chat(p_session_token uuid, p_since timestamptz default null) returns jsonb as $$
declare v_player players; v_msgs jsonb;
begin
  select * into v_player from players where session_token = p_session_token;
  if not found then raise exception 'SESSION_NOT_FOUND'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'senderId',sender_id,'senderName',sender_name,'message',message,'createdAt',created_at) order by created_at), '[]'::jsonb)
  into v_msgs from chat_messages where room_id = v_player.room_id and (p_since is null or created_at > p_since);
  return v_msgs;
end;
$$ language plpgsql security definer;

create or replace function send_chat(p_session_token uuid, p_message text) returns void as $$
declare v_player players; v_msg text := left(trim(coalesce(p_message,'')), 500);
begin
  if v_msg = '' then raise exception 'EMPTY_MESSAGE'; end if;
  select * into v_player from players where session_token = p_session_token;
  if not found then raise exception 'SESSION_NOT_FOUND'; end if;
  insert into chat_messages (room_id, sender_id, sender_name, message) values (v_player.room_id, v_player.id, v_player.nickname, v_msg);
  perform touch_sync(v_player.room_id, jsonb_build_object('type','chat'));
end;
$$ language plpgsql security definer;

create or replace function send_emoji(p_session_token uuid, p_emoji text) returns void as $$
declare v_player players;
  v_allowed text[] := array['😀','😂','😎','😮','👏','😡'];
begin
  if not (p_emoji = any(v_allowed)) then raise exception 'INVALID_EMOJI'; end if;
  select * into v_player from players where session_token = p_session_token;
  if not found then raise exception 'SESSION_NOT_FOUND'; end if;
  insert into emoji_reactions (room_id, sender_id, sender_name, emoji) values (v_player.room_id, v_player.id, v_player.nickname, p_emoji);
  perform touch_sync(v_player.room_id, jsonb_build_object('type','emoji','emoji',p_emoji,'sender',v_player.nickname));
end;
$$ language plpgsql security definer;

-- =========================================================
-- DARE SYSTEM
-- =========================================================
create or replace function get_random_dare(p_room_id uuid, p_player_id uuid) returns jsonb as $$
declare
  v_dare dares;
  v_recent_ids uuid[];
begin
  select coalesce(array_agg(dare_id), '{}') into v_recent_ids
  from (select dare_id from dare_history where room_id = p_room_id order by used_at desc limit 15) t;

  select * into v_dare from dares where not (id = any(v_recent_ids)) order by random() limit 1;
  if not found then
    select * into v_dare from dares order by random() limit 1;
  end if;

  insert into dare_history (room_id, dare_id, player_id) values (p_room_id, v_dare.id, p_player_id);
  return jsonb_build_object('id', v_dare.id, 'text', v_dare.text);
end;
$$ language plpgsql security definer;

create or replace function get_winner_screen(p_session_token uuid) returns jsonb as $$
declare
  v_player players; v_room rooms; v_game games; v_stats jsonb; v_dare jsonb; v_loser players;
begin
  select * into v_player from players where session_token = p_session_token;
  if not found then raise exception 'SESSION_NOT_FOUND'; end if;
  select * into v_room from rooms where id = v_player.room_id;
  select * into v_game from games where id = v_room.current_game_id;
  if v_game.current_state <> 'finished' then raise exception 'GAME_NOT_FINISHED'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'playerId', gs.player_id, 'nickname', p.nickname, 'finalPosition', gs.final_position,
    'bluffChallengesWon', gs.bluff_challenges_won, 'successfulBluffs', gs.successful_bluffs,
    'cardsPlayed', gs.cards_played
  ) order by gs.final_position), '[]'::jsonb) into v_stats
  from game_statistics gs join players p on p.id = gs.player_id where gs.game_id = v_game.id;

  select * into v_loser from players where room_id = v_room.id order by finished_position desc limit 1;
  v_dare := get_random_dare(v_room.id, v_loser.id);

  return jsonb_build_object(
    'ranking', v_stats,
    'durationSeconds', extract(epoch from (v_game.finished_at - v_game.started_at))::int,
    'loserId', v_loser.id, 'loserName', v_loser.nickname,
    'dare', v_dare
  );
end;
$$ language plpgsql security definer;

-- =========================================================
-- PLAY AGAIN — same room, same players, fresh game
-- =========================================================
create or replace function play_again(p_session_token uuid) returns jsonb as $$
declare
  v_player players; v_room rooms;
begin
  select * into v_player from players where session_token = p_session_token;
  if not found then raise exception 'SESSION_NOT_FOUND'; end if;
  select * into v_room from rooms where id = v_player.room_id for update;
  if v_room.host_player_id <> v_player.id then raise exception 'NOT_HOST'; end if;

  update rooms set game_status = 'lobby', current_game_id = null where id = v_room.id;
  update players set finished_position = null, cards_remaining = 0, is_ready = false where room_id = v_room.id;

  if coalesce((v_room.settings->>'clearChatOnPlayAgain')::boolean, false) then
    delete from chat_messages where room_id = v_room.id;
  end if;

  perform touch_sync(v_room.id, jsonb_build_object('type','play_again'));
  return jsonb_build_object('ok', true);
end;
$$ language plpgsql security definer;

-- room/host cleanup job — call periodically (pg_cron or edge function) to expire inactive rooms
create or replace function cleanup_inactive_rooms() returns void as $$
begin
  delete from rooms where last_activity < now() - interval '6 hours';
end;
$$ language plpgsql security definer;

-- mark players disconnected if no heartbeat for >20s (run periodically), used to drive 🟡/🔴 indicators
create or replace function sweep_presence() returns void as $$
begin
  update players set connection_status = 'reconnecting'
    where connection_status = 'online' and last_seen < now() - interval '15 seconds';
  update players set connection_status = 'disconnected'
    where connection_status = 'reconnecting' and last_seen < now() - interval '60 seconds';
end;
$$ language plpgsql security definer;
