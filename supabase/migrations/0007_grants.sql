-- Lock down direct table access for anon/authenticated; only RPC functions (security definer) are callable.
revoke all on all tables in schema public from anon, authenticated;
grant usage on schema public to anon, authenticated;

grant execute on function
  create_room(text),
  join_room(text, text),
  resume_session(uuid),
  heartbeat(uuid, text),
  leave_room(uuid),
  toggle_ready(uuid, boolean),
  start_game(uuid),
  play_cards(uuid, text[], text),
  pass_turn(uuid),
  call_bluff(uuid),
  get_room_state(uuid),
  get_my_available_ranks(uuid),
  get_chat(uuid, timestamptz),
  send_chat(uuid, text),
  send_emoji(uuid, text),
  get_winner_screen(uuid),
  play_again(uuid),
  auto_pass_if_expired(uuid)
to anon, authenticated;

-- dares table has its own permissive SELECT policy for optional client-side display
grant select on dares to anon, authenticated;

-- Realtime: enable broadcast-based sync. We use pg_notify (NOTIFY) from RPCs as the trigger
-- and the client subscribes to a Supabase Realtime "broadcast" channel named room_<room_id>.
-- The actual payloads are sent via Supabase's broadcast API from an Edge Function/trigger,
-- OR (simpler, used here) clients re-fetch get_room_state() on receiving any channel event.
-- This keeps secret data (hands, pile contents) OUT of the realtime transport entirely.
