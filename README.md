# Bluff — Online Multiplayer

A production-quality, mobile-first implementation of the Bluff (Cheat) card game for 2–4 players, built entirely on free-tier infrastructure.

## Stack
- **Frontend:** React + TypeScript + Vite + TailwindCSS + Framer Motion + Zustand
- **Backend:** Supabase (PostgreSQL, Realtime, Row Level Security) — no custom server process required
- **Hosting:** Vercel (frontend) + Supabase free tier (database/realtime)

## Architecture — why it's server-authoritative

All game logic (dealing, turn validation, the pass/discard rule, bluff resolution, finish detection, ranking) lives in **PL/pgSQL functions** in `supabase/migrations/`, executed as `SECURITY DEFINER` RPCs. The client never touches game tables directly:

- `rooms`, `players`, `games`, `hands`, `piles`, `rounds`, `moves`, `chat_messages`, `emoji_reactions`, `game_statistics`, `dares`, `dare_history`, `reconnect_sessions` are all **locked down** (`revoke all ... from anon`).
- The client calls RPCs like `play_cards`, `pass_turn`, `call_bluff`, which validate turn ownership, card ownership, and game state server-side before mutating anything, then return a sanitized view.
- Reads go through `get_room_state(session_token)`, which **never** includes other players' hands or pile contents — only counts.
- Realtime sync uses a dedicated `room_sync` table (no secret data) that Supabase Realtime streams to clients; on any change, the client refetches `get_room_state` (and `get_chat`), so opponents' cards are never transmitted over the wire at all, even ephemerally.

This satisfies the spec's "never trust the client / server is final authority" requirement while staying entirely on Supabase's free tier (no separate game server to host).

### Key gameplay rules implemented exactly as specified
- Starter's rank dropdown only shows ranks present in their own hand.
- Bluff can only challenge the **immediately previous** play.
- Pass-to-discard rule: the pile is discarded **only** when the round's "final turn" holder (the original starter, or — to avoid a deadlock if that player finishes mid-round — whoever takes over that role, see `effective_starter_id` in `0004_game_start.sql`) passes. This exact scenario (A plays → B/C/D pass → back to A → A passes → discard, last successful player starts next round) is implemented in `do_discard()` and `pass_turn()`.
- A player finishes the instant their hand reaches zero, but the finish is only **finalized** (`finalize_pending_finish()`) once the next action is *not* a successful bluff against them — if challenged and caught lying, they reclaim the pile and re-enter play, exactly as specified.
- 45-second server-authoritative turn timer (`turn_deadline` column); any connected client may nudge `auto_pass_if_expired` once the deadline passes — duplicate calls from multiple clients are harmless no-ops because the function re-checks the deadline.
- 100+ family-friendly dares with recent-dare avoidance (`get_random_dare`).
- Reconnection: each player has a stable `session_token` stored in `localStorage`; refreshing or losing connection just calls `resume_session`, which restores the same seat, hand, and turn — no duplicate players, ever (unique nickname dedupe + session-token based identity).
- Host transfer is automatic on disconnect/leave at any stage (lobby or mid-game).

## Setup

### 1. Create a free Supabase project
1. Go to [supabase.com](https://supabase.com) → New Project (free tier).
2. In the SQL Editor, run each file in `supabase/migrations/` **in filename order** (0001 → 0007). You can paste them individually, or use the Supabase CLI:
   ```bash
   npx supabase login
   npx supabase link --project-ref YOUR_PROJECT_REF
   npx supabase db push
   ```
3. In **Database → Replication**, confirm `room_sync` is enabled for Realtime (migration `0001b` adds it automatically via `alter publication supabase_realtime add table room_sync`).
4. Copy your Project URL and `anon` public key from **Project Settings → API**.

### 2. Configure the frontend
```bash
cp .env.example .env.local
# edit .env.local with your Supabase URL + anon key
npm install
npm run dev
```

### 3. Deploy
- **Vercel (free):** Import the repo, set the same two environment variables (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`) in Project Settings → Environment Variables, deploy. `vercel.json` is already set up for SPA routing.
- **Supabase:** Nothing else to deploy — RPCs run inside Postgres. Optionally enable `pg_cron` (free) to run `select cleanup_inactive_rooms();` and `select sweep_presence();` every minute for tidier housekeeping; the app also works fine without it since stale rooms are cosmetic only.

No paid APIs, SDKs, or subscriptions are used anywhere. Sound effects are synthesized client-side via WebAudio (no audio file hosting needed).

## Project layout
```
supabase/migrations/   PL/pgSQL schema + RPCs (the actual game engine)
src/lib/                Supabase client, RPC wrapper, sound manager, session storage
src/store/              Zustand global store
src/hooks/               realtime sync + turn timer
src/components/         Card, hand, opponent panel, pile, action bar, chat, emoji, toasts
src/pages/               Home, Lobby, GameTable, WinnerDare
```

## Known scope notes
- `auto_pass_if_expired` is client-triggered (free-tier friendly, no server cron required to function); for extra robustness in production you can additionally schedule it via `pg_cron` every few seconds.
- Profanity filtering is intentionally left as a no-op (explicitly optional in the spec) but `dedupe_nickname` and length limits are enforced server-side.
