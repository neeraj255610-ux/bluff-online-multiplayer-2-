-- =========================================================
-- GAME ENGINE — play / bluff / pass (server-authoritative)
-- =========================================================

create or replace function next_move_number(p_game_id uuid) returns bigint as $$
declare v_n bigint;
begin
  select coalesce(max(move_number),0)+1 into v_n from moves where game_id = p_game_id;
  return v_n;
end;
$$ language plpgsql;

-- Finalizes a player's "finish" once their last play can no longer be challenged
-- (i.e. the action immediately following it was NOT a bluff). Also detects game-over
-- when only one unfinished player remains (they auto-become last place).
create or replace function finalize_pending_finish(p_game_id uuid) returns void as $$
declare
  v_game games;
  v_last_player players;
  v_pos int;
  v_remaining int;
  v_loser players;
begin
  select * into v_game from games where id = p_game_id for update;
  if v_game.last_play_player_id is null then return; end if;

  select * into v_last_player from players where id = v_game.last_play_player_id;
  if v_last_player.cards_remaining > 0 then return; end if;
  if v_last_player.finished_position is not null then return; end if;

  select coalesce(max(finished_position),0)+1 into v_pos from players where room_id = v_game.room_id;
  update players set finished_position = v_pos where id = v_last_player.id;

  insert into moves (game_id, move_number, player_id, action, result)
  values (p_game_id, next_move_number(p_game_id), v_last_player.id, 'finish',
          jsonb_build_object('position', v_pos));

  -- if this finishing player was the anchor for the discard mechanism, hand it off to
  -- whoever's turn comes next (they inherit the guaranteed "final turn" responsibility)
  if v_game.effective_starter_id = v_last_player.id then
    update games set effective_starter_id = next_unfinished_player(p_game_id, v_last_player.id) where id = p_game_id;
  end if;

  v_remaining := count_unfinished(p_game_id);
  if v_remaining = 1 then
    select * into v_loser from players where room_id = v_game.room_id and finished_position is null;
    update players set finished_position = v_pos + 1, cards_remaining = cards_remaining where id = v_loser.id;
    perform finish_game(p_game_id);
  end if;
end;
$$ language plpgsql;

create or replace function finish_game(p_game_id uuid) returns void as $$
declare
  v_game games;
  v_room_id uuid;
  p players;
begin
  select * into v_game from games where id = p_game_id;
  v_room_id := v_game.room_id;

  update games set current_state = 'finished', finished_at = now() where id = p_game_id;
  update rooms set game_status = 'finished' where id = v_room_id;

  for p in select * from players where room_id = v_room_id order by finished_position asc loop
    insert into game_statistics (game_id, player_id, final_position, bluff_challenges_won, successful_bluffs, cards_played)
    values (p_game_id, p.id, p.finished_position,
            coalesce((p.stats->>'bluffsCalledCorrect')::int,0),
            coalesce((p.stats->>'timesCaughtBluffing')::int,0) -- not used; successful_bluffs computed below
              - coalesce((p.stats->>'timesCaughtBluffing')::int,0) + coalesce((p.stats->>'successfulBluffs')::int,0),
            coalesce((p.stats->>'cardsPlayed')::int,0));
  end loop;

  insert into moves (game_id, move_number, action, result)
  values (p_game_id, next_move_number(p_game_id), 'game_over', jsonb_build_object('finished', true));

  perform touch_sync(v_room_id, jsonb_build_object('type','game_over'));
end;
$$ language plpgsql;

-- Internal: discard the pile and open the next round
create or replace function do_discard(p_game_id uuid) returns void as $$
declare
  v_game games;
  v_pile piles;
  v_next_starter uuid;
  v_round_num int;
begin
  select * into v_game from games where id = p_game_id for update;
  select * into v_pile from piles where game_id = p_game_id;

  update rounds set completed_at = now(), outcome = 'discarded', pile_size = v_pile.pile_size
    where game_id = p_game_id and round_number = v_game.current_round;

  v_next_starter := coalesce(v_game.last_successful_player_id, v_game.round_starter_id);
  v_round_num := v_game.current_round + 1;

  update piles set cards = '[]'::jsonb, pile_size = 0, updated_at = now() where game_id = p_game_id;

  update games set
    current_round = v_round_num,
    round_starter_id = v_next_starter,
    effective_starter_id = v_next_starter,
    current_turn_player_id = v_next_starter,
    declared_rank = null,
    last_play_player_id = null,
    last_play_cards = null,
    last_play_count = null,
    last_successful_player_id = null,
    passed_player_ids = '{}',
    turn_deadline = now() + interval '45 seconds',
    turn_seq = turn_seq + 1,
    version = version + 1
  where id = p_game_id;

  insert into rounds (game_id, round_number, starter_id) values (p_game_id, v_round_num, v_next_starter);

  insert into moves (game_id, move_number, player_id, action, result)
  values (p_game_id, next_move_number(p_game_id), v_next_starter, 'discard',
          jsonb_build_object('message','Pile discarded'));

  perform touch_sync(v_game.room_id, jsonb_build_object('type','pile_discarded'));
end;
$$ language plpgsql;

-- ---------------------------------------------------------
-- play_cards
-- ---------------------------------------------------------
create or replace function play_cards(p_session_token uuid, p_card_ids text[], p_declared_rank text default null)
returns jsonb as $$
declare
  v_player players;
  v_room rooms;
  v_game games;
  v_hand hands;
  v_remaining jsonb;
  v_played jsonb;
  v_count int;
  v_rank text;
  v_pile piles;
  v_avail_ranks text[];
begin
  if p_card_ids is null or array_length(p_card_ids,1) is null then
    raise exception 'NO_CARDS_SELECTED';
  end if;

  select * into v_player from players where session_token = p_session_token;
  if not found then raise exception 'SESSION_NOT_FOUND'; end if;

  select * into v_room from rooms where id = v_player.room_id;
  select * into v_game from games where id = v_room.current_game_id for update;
  if not found then raise exception 'NO_ACTIVE_GAME'; end if;
  if v_game.current_state <> 'round_active' then raise exception 'INVALID_STATE'; end if;
  if v_game.current_turn_player_id <> v_player.id then raise exception 'NOT_YOUR_TURN'; end if;
  if v_player.finished_position is not null then raise exception 'ALREADY_FINISHED'; end if;

  -- a previous unsafe finish becomes safe once a non-bluff action (this play) happens
  perform finalize_pending_finish(v_game.id);
  -- re-read game since finalize may have changed effective_starter_id / state
  select * into v_game from games where id = v_game.id for update;
  if v_game.current_state <> 'round_active' then
    raise exception 'INVALID_STATE'; -- game ended due to finalize (last player auto-lost)
  end if;

  select * into v_hand from hands where game_id = v_game.id and player_id = v_player.id for update;

  -- validate ownership: every requested card id must exist in hand exactly once
  select jsonb_agg(elem) into v_played
  from jsonb_array_elements(v_hand.cards) elem
  where elem->>'id' = any(p_card_ids);

  v_count := coalesce(jsonb_array_length(v_played), 0);
  if v_count <> array_length(p_card_ids, 1) or v_count <> (select count(distinct x) from unnest(p_card_ids) x) then
    raise exception 'INVALID_CARD_SELECTION';
  end if;

  -- determine declared rank
  if v_game.declared_rank is null then
    -- opening play of the round: rank required and must exist in player's hand
    if p_declared_rank is null then raise exception 'RANK_REQUIRED'; end if;
    select array_agg(distinct elem->>'rank') into v_avail_ranks from jsonb_array_elements(v_hand.cards) elem;
    if not (p_declared_rank = any(v_avail_ranks)) then raise exception 'RANK_NOT_IN_HAND'; end if;
    v_rank := p_declared_rank;
  else
    v_rank := v_game.declared_rank;
  end if;

  -- remove played cards from hand
  select coalesce(jsonb_agg(elem), '[]'::jsonb) into v_remaining
  from jsonb_array_elements(v_hand.cards) elem
  where not (elem->>'id' = any(p_card_ids));

  update hands set cards = v_remaining where id = v_hand.id;
  update players set cards_remaining = jsonb_array_length(v_remaining),
    stats = jsonb_set(stats, '{cardsPlayed}', to_jsonb(coalesce((stats->>'cardsPlayed')::int,0) + v_count))
    where id = v_player.id;

  -- add to pile
  select * into v_pile from piles where game_id = v_game.id for update;
  update piles set cards = v_pile.cards || v_played, pile_size = v_pile.pile_size + v_count, updated_at = now()
    where id = v_pile.id;

  update games set
    declared_rank = v_rank,
    last_play_player_id = v_player.id,
    last_play_cards = v_played,
    last_play_count = v_count,
    last_successful_player_id = v_player.id,
    passed_player_ids = '{}',
    current_turn_player_id = next_unfinished_player(v_game.id, v_player.id),
    turn_deadline = now() + interval '45 seconds',
    turn_seq = turn_seq + 1,
    version = version + 1
  where id = v_game.id;

  insert into moves (game_id, move_number, player_id, action, cards_played, declared_rank, result)
  values (v_game.id, next_move_number(v_game.id), v_player.id, 'play', v_played, v_rank,
          jsonb_build_object('count', v_count));

  perform touch_sync(v_room.id, jsonb_build_object('type','play','player_id',v_player.id,'count',v_count));

  return jsonb_build_object('ok', true, 'count', v_count, 'rank', v_rank);
end;
$$ language plpgsql security definer;

-- ---------------------------------------------------------
-- pass_turn
-- ---------------------------------------------------------
create or replace function pass_turn(p_session_token uuid) returns jsonb as $$
declare
  v_player players;
  v_room rooms;
  v_game games;
begin
  select * into v_player from players where session_token = p_session_token;
  if not found then raise exception 'SESSION_NOT_FOUND'; end if;

  select * into v_room from rooms where id = v_player.room_id;
  select * into v_game from games where id = v_room.current_game_id for update;
  if not found then raise exception 'NO_ACTIVE_GAME'; end if;
  if v_game.current_state <> 'round_active' then raise exception 'INVALID_STATE'; end if;
  if v_game.current_turn_player_id <> v_player.id then raise exception 'NOT_YOUR_TURN'; end if;
  if v_game.declared_rank is null then raise exception 'CANNOT_PASS_BEFORE_OPENING_PLAY'; end if;

  perform finalize_pending_finish(v_game.id);
  select * into v_game from games where id = v_game.id for update;
  if v_game.current_state <> 'round_active' then
    return jsonb_build_object('ok', true, 'gameOver', true);
  end if;

  if v_game.effective_starter_id = v_player.id then
    -- this is the guaranteed "final turn" holder choosing to pass -> discard pile
    perform do_discard(v_game.id);
    insert into moves (game_id, move_number, player_id, action) values (v_game.id, next_move_number(v_game.id), v_player.id, 'pass');
    return jsonb_build_object('ok', true, 'discarded', true);
  end if;

  update games set
    passed_player_ids = array_append(passed_player_ids, v_player.id),
    current_turn_player_id = next_unfinished_player(v_game.id, v_player.id),
    turn_deadline = now() + interval '45 seconds',
    turn_seq = turn_seq + 1,
    version = version + 1
  where id = v_game.id;

  insert into moves (game_id, move_number, player_id, action) values (v_game.id, next_move_number(v_game.id), v_player.id, 'pass');

  perform touch_sync(v_room.id, jsonb_build_object('type','pass','player_id',v_player.id));

  return jsonb_build_object('ok', true, 'discarded', false);
end;
$$ language plpgsql security definer;

-- ---------------------------------------------------------
-- call_bluff
-- ---------------------------------------------------------
create or replace function call_bluff(p_session_token uuid) returns jsonb as $$
declare
  v_player players;
  v_room rooms;
  v_game games;
  v_target players;
  v_match boolean;
  v_pile piles;
  v_winner uuid;   -- who collects the pile (loser of the challenge)
  v_starts_next uuid; -- who starts next round (winner of the challenge)
  v_collector_hand hands;
  v_new_cards jsonb;
  v_outcome text;
begin
  select * into v_player from players where session_token = p_session_token;
  if not found then raise exception 'SESSION_NOT_FOUND'; end if;

  select * into v_room from rooms where id = v_player.room_id;
  select * into v_game from games where id = v_room.current_game_id for update;
  if not found then raise exception 'NO_ACTIVE_GAME'; end if;
  if v_game.current_state <> 'round_active' then raise exception 'INVALID_STATE'; end if;
  if v_game.current_turn_player_id <> v_player.id then raise exception 'NOT_YOUR_TURN'; end if;
  if v_game.last_play_player_id is null then raise exception 'NO_PREVIOUS_PLAY_TO_CHALLENGE'; end if;
  if v_game.last_play_player_id = v_player.id then raise exception 'CANNOT_BLUFF_OWN_PLAY'; end if;

  select * into v_target from players where id = v_game.last_play_player_id;

  -- evaluate: every revealed card must match declared rank for the play to be honest
  select bool_and((elem->>'rank') = v_game.declared_rank) into v_match
  from jsonb_array_elements(v_game.last_play_cards) elem;

  select * into v_pile from piles where game_id = v_game.id for update;

  if v_match then
    -- challenge failed: challenger (v_player) collects the pile; target was truthful and starts next round
    v_winner := v_player.id;
    v_starts_next := v_target.id;
    v_outcome := 'bluff_incorrect';
    update players set stats = jsonb_set(stats, '{bluffsCalledWrong}', to_jsonb(coalesce((stats->>'bluffsCalledWrong')::int,0)+1)) where id = v_player.id;
  else
    -- challenge succeeded: target (the liar) collects the pile; challenger starts next round
    v_winner := v_target.id;
    v_starts_next := v_player.id;
    v_outcome := 'bluff_correct';
    update players set stats = jsonb_set(stats, '{bluffsCalledCorrect}', to_jsonb(coalesce((stats->>'bluffsCalledCorrect')::int,0)+1)) where id = v_player.id;
    update players set stats = jsonb_set(stats, '{timesCaughtBluffing}', to_jsonb(coalesce((stats->>'timesCaughtBluffing')::int,0)+1)) where id = v_target.id;
  end if;

  -- collector picks up the entire pile (which already includes the challenged cards)
  select * into v_collector_hand from hands where game_id = v_game.id and player_id = v_winner for update;
  update hands set cards = v_collector_hand.cards || v_pile.cards where id = v_collector_hand.id;
  update players set cards_remaining = jsonb_array_length(v_collector_hand.cards || v_pile.cards),
    finished_position = null -- collecting un-finishes them if they had just emptied their hand
    where id = v_winner;

  update rounds set completed_at = now(), outcome = v_outcome, pile_size = v_pile.pile_size, winner_of_round = v_starts_next
    where game_id = v_game.id and round_number = v_game.current_round;

  update piles set cards = '[]'::jsonb, pile_size = 0, updated_at = now() where id = v_pile.id;

  insert into moves (game_id, move_number, player_id, action, declared_rank, result)
  values (v_game.id, next_move_number(v_game.id), v_player.id, 'bluff', v_game.declared_rank,
          jsonb_build_object('outcome', v_outcome, 'revealedCards', v_game.last_play_cards, 'collector', v_winner, 'nextStarter', v_starts_next));

  -- Edge case: a player's truthful final play was wrongly challenged (bluff_incorrect).
  -- They are confirmed finished now (their hand is genuinely empty) rather than being
  -- asked to "start the next round" with no cards. Finalize them and pick a real starter.
  if v_outcome = 'bluff_incorrect' then
    declare v_winner_cards int;
    begin
      select cards_remaining into v_winner_cards from players where id = v_starts_next;
      if v_winner_cards = 0 then
        update games set last_play_player_id = v_starts_next, last_successful_player_id = v_starts_next where id = v_game.id;
        perform finalize_pending_finish(v_game.id);
        select * into v_game from games where id = v_game.id;
        if v_game.current_state <> 'round_active' then
          -- finalize ended the game (this was the second-to-last player finishing)
          perform touch_sync(v_room.id, jsonb_build_object('type','bluff_resolved','outcome',v_outcome,'collector',v_winner,'gameOver',true));
          return jsonb_build_object('ok', true, 'outcome', v_outcome, 'collector', v_winner, 'gameOver', true);
        end if;
        v_starts_next := next_unfinished_player(v_game.id, v_starts_next);
      end if;
    end;
  end if;

  update games set
    current_round = current_round + 1,
    round_starter_id = v_starts_next,
    effective_starter_id = v_starts_next,
    current_turn_player_id = v_starts_next,
    declared_rank = null,
    last_play_player_id = null,
    last_play_cards = null,
    last_play_count = null,
    last_successful_player_id = null,
    passed_player_ids = '{}',
    turn_deadline = now() + interval '45 seconds',
    turn_seq = turn_seq + 1,
    version = version + 1
  where id = v_game.id;

  insert into rounds (game_id, round_number, starter_id) values (v_game.id, v_game.current_round + 1, v_starts_next);

  perform touch_sync(v_room.id, jsonb_build_object(
    'type','bluff_resolved','outcome',v_outcome,'collector',v_winner,'nextStarter',v_starts_next,
    'revealedCards', v_game.last_play_cards, 'declaredRank', v_game.declared_rank
  ));

  return jsonb_build_object('ok', true, 'outcome', v_outcome, 'collector', v_winner, 'nextStarter', v_starts_next, 'revealedCards', v_game.last_play_cards);
end;
$$ language plpgsql security definer;

-- ---------------------------------------------------------
-- auto_pass: called by a server-side scheduled job / edge function when turn_deadline expires
-- ---------------------------------------------------------
create or replace function auto_pass_if_expired(p_room_id uuid) returns jsonb as $$
declare
  v_game games;
  v_player players;
  v_token uuid;
begin
  select g.* into v_game from games g join rooms r on r.current_game_id = g.id where r.id = p_room_id for update;
  if not found then return jsonb_build_object('ok', false); end if;
  if v_game.current_state <> 'round_active' then return jsonb_build_object('ok', false); end if;
  if v_game.turn_deadline is null or v_game.turn_deadline > now() then return jsonb_build_object('ok', false); end if;

  select * into v_player from players where id = v_game.current_turn_player_id;
  v_token := v_player.session_token;

  -- if no previous play exists yet (player is opening the round), auto-play their lowest-count single card
  -- of their most common rank, declaring that rank truthfully (a safe legal default action).
  if v_game.declared_rank is null then
    declare
      v_hand hands;
      v_rank text;
      v_card jsonb;
    begin
      select * into v_hand from hands where game_id = v_game.id and player_id = v_player.id;
      select elem->>'rank' into v_rank from jsonb_array_elements(v_hand.cards) elem
        group by elem->>'rank' order by count(*) desc limit 1;
      select elem into v_card from jsonb_array_elements(v_hand.cards) elem where elem->>'rank' = v_rank limit 1;
      perform play_cards(v_token, array[v_card->>'id'], v_rank);
    end;
  else
    perform pass_turn(v_token);
  end if;

  insert into moves (game_id, move_number, player_id, action) values (v_game.id, next_move_number(v_game.id), v_player.id, 'auto_pass');
  return jsonb_build_object('ok', true);
end;
$$ language plpgsql security definer;
