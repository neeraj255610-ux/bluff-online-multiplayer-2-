-- =========================================================
-- REALTIME SYNC TABLE
-- Supabase Realtime streams Postgres row changes over websockets, but only for tables
-- enabled in the supabase_realtime publication. We never put secret data (hands, pile
-- contents) in a replicated table. Instead, RPCs bump a row here; clients subscribed to
-- this table's changes for their room_id react by refetching get_room_state()/get_chat()
-- via RPC (which sanitizes per-viewer). This keeps "never trust the client" + "never
-- expose hidden server data" intact while still giving <200ms realtime updates.
-- =========================================================
create table room_sync (
  room_id uuid primary key references rooms(id) on delete cascade,
  version bigint not null default 0,
  last_event text,
  last_event_payload jsonb,
  updated_at timestamptz not null default now()
);

create or replace function touch_sync(p_room_id uuid, p_event jsonb) returns void as $$
begin
  insert into room_sync (room_id, version, last_event, last_event_payload, updated_at)
  values (p_room_id, 1, p_event->>'type', p_event, now())
  on conflict (room_id) do update set
    version = room_sync.version + 1,
    last_event = excluded.last_event,
    last_event_payload = excluded.last_event_payload,
    updated_at = now();
end;
$$ language plpgsql security definer;

alter table room_sync enable row level security;
-- room_sync carries no secret info (only event type + room id + non-sensitive metadata
-- like "player_id" / "emoji" / counts), so public read is acceptable and simplifies the
-- client subscription (no per-row auth needed for a friends-only, room-code-gated game).
create policy room_sync_read on room_sync for select using (true);
grant select on room_sync to anon, authenticated;

alter publication supabase_realtime add table room_sync;
