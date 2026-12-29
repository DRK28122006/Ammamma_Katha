# Two-device sync setup (Supabase)

Ammamma Katha works fully without this — each phone keeps its own data
(local-only mode, and the app says so). Follow these steps once to let the
grandmother's phone and the grandchild's phone share messages, learned
words and story chapters. No extra packages are needed; the app talks to
Supabase over plain `fetch` (`lib/sync.ts`).

## 1. Create the table

1. Go to [supabase.com](https://supabase.com), sign in, and create a new
   project (free tier is fine). Wait for it to finish provisioning.
2. Open **SQL Editor → New query**, paste the SQL below exactly, and click
   **Run**. It should finish with "Success. No rows returned".

Re-running this SQL on an existing project is safe and **required** when
upgrading: it adds the `presence` row kind used for verified linking and
replaces the old open policies with pair-code-scoped ones (below). Apply
the SQL and deploy the updated app together — an old build that does not
send the `x-pair-code` header will be blocked by the new policies, and a
new build against the old table cannot announce presence (linking stays
"waiting" and says setup may be incomplete).

```sql
create table if not exists public.katha_sync_items (
  pair_code  text        not null,
  kind       text        not null check (kind in ('message', 'word', 'chapter', 'presence')),
  item_id    text        not null,
  payload    jsonb,
  updated_at timestamptz not null default now(),
  device_id  text,
  deleted    boolean     not null default false,
  primary key (pair_code, kind, item_id)
);

create index if not exists katha_sync_items_pair_idx
  on public.katha_sync_items (pair_code, updated_at);

-- Existing tables: allow the presence rows verified linking depends on.
alter table public.katha_sync_items
  drop constraint if exists katha_sync_items_kind_check;
alter table public.katha_sync_items
  add constraint katha_sync_items_kind_check
  check (kind in ('message', 'word', 'chapter', 'presence'));

alter table public.katha_sync_items enable row level security;

-- Pair-code-scoped policies. The app sends the family code as an
-- `x-pair-code` header on every request, and RLS only exposes rows whose
-- pair_code matches that header. This matters: with the previous
-- `using (true)` policies, anyone holding the public anon key could list
-- EVERY family's pair code and rows. Now the anon key alone reveals
-- nothing — a caller must already know a family's exact 8-character code
-- to reach that one pair's rows. (It is still a shared-secret model, not
-- accounts: see the honest security note.) There is deliberately no
-- delete policy: deletions and disconnects sync as tombstone rows
-- (deleted = true).
drop policy if exists "katha anon select" on public.katha_sync_items;
drop policy if exists "katha anon insert" on public.katha_sync_items;
drop policy if exists "katha anon update" on public.katha_sync_items;

create policy "katha anon select" on public.katha_sync_items
  for select to anon
  using (pair_code = (current_setting('request.headers', true)::json ->> 'x-pair-code'));
create policy "katha anon insert" on public.katha_sync_items
  for insert to anon
  with check (pair_code = (current_setting('request.headers', true)::json ->> 'x-pair-code'));
create policy "katha anon update" on public.katha_sync_items
  for update to anon
  using (pair_code = (current_setting('request.headers', true)::json ->> 'x-pair-code'))
  with check (pair_code = (current_setting('request.headers', true)::json ->> 'x-pair-code'));
```

## 2. Copy the project URL and anon key

In the Supabase dashboard: **Project Settings → API**.

- **Project URL** — looks like `https://abcdefghijkl.supabase.co`
- **anon public** key — the long key labelled `anon` / `public`
  (never the `service_role` key; that one must never ship in the app)

## 3. Put them in the app's env

Create or edit `.env.local` in the repo root (next to `package.json`):

```bash
NEXT_PUBLIC_SUPABASE_URL=https://abcdefghijkl.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=paste-the-anon-public-key-here
```

Then **restart** the app (`npm run dev` again, or redeploy). Next.js bakes
`NEXT_PUBLIC_` variables in at start/build time, so a running server will
not pick them up. On a hosted deploy (e.g. Vercel), add the same two
variables in the host's environment settings and redeploy.

`.env.local` is for your machine only — do not commit real keys to the
public repo. (The anon key is designed to be public in a browser app, but
there is still no reason to publish yours.)

## 4. Link the two phones (grandchild creates, Ammamma joins)

1. On the **grandchild's** phone, open Safety and tap **Create family
   code**. It shows a code like `K7QX-4MND` and a "waiting" state, and
   announces a `presence` row for that code.
2. Read the code to Ammamma **in person** (or on a call you started to a
   number you know). It is a family code, **not an OTP** — never give it
   to a caller, bank, official or stranger.
3. On **Ammamma's** phone, Safety shows one Telugu-first field: she types
   the code and taps **కలపండి (Connect)**. Her phone first checks that a
   grandchild presence row exists for that exact code; a wrong code
   connects to nobody and sends nothing. On success both phones show
   **Connected** (the grandchild's page polls and flips by itself).
4. Send a voice note on one phone; it should appear on the other after
   the next sync. To confirm at the source: Supabase dashboard →
   **Table Editor → katha_sync_items** should have rows with your pair
   code, including two `kind = presence` rows (one per phone).
5. Disconnecting or creating a new code asks for confirmation first.
   A new code retires the old one — Ammamma must enter the new code.

Both phones must run a build that has the env vars from step 3 — pairing
two different deployments with different Supabase projects will never meet.

## What syncs, and what does not

| Syncs | Does not sync |
| --- | --- |
| Messages (transcript, translation, lesson, reactions, pins, seen) | The actual voice recording — it stays in the sender's phone; the other phone hears the Bulbul app voice |
| Learned words and review progress | XP, streak, freeze days (per-device, learning only) |
| Story chapters and their approval status | The sample story/chat (never leaves the device) |
| A presence row per phone (role, random device id, last-seen time) — only visible to whoever holds the family code | Names, phone numbers, contacts, location — never collected for sync |

Conflicts: last write wins per item. If both phones edit the same message
while offline, the later edit is kept on both. Changes made offline are
queued on the phone and sent when it is back online; the app shows how
many are waiting.

## Honest security note

There are no user accounts, and the anon key is public by design — it
ships inside the browser app, so anyone can extract it. What protects a
family is the pair-code-scoped RLS above plus the code itself:

- With only the anon key, an attacker **cannot list** pair codes or rows;
  every request must present one family's exact code in the
  `x-pair-code` header to reach that pair, and nothing else.
- Anyone who learns a family's code (it was shared, photographed,
  overheard) **can** read and write that family's synced rows, including
  pretending to be a phone. There is no per-person identity to revoke —
  the fix is to disconnect and create a fresh code.
- The code is 8 characters from a 31-character alphabet (about 40 bits).
  Guessing is not rate-limited by this setup, so treat the code like a
  house key: share it in person with family only, never with a caller or
  stranger, and never call it an OTP — banks and officials will never
  ask for it, and the app never will either.
- Voice recordings do not sync, but transcripts/translations do, and
  live voice/text is sent to Sarvam for transcription/translation/speech.
  Do not claim "nothing leaves the phone" — it is not true in live mode.

That is a reasonable hackathon/family trade-off, not production-grade
auth. A production version needs real accounts (e.g. Supabase Auth) with
per-user RLS, at which point the family code becomes an invite, not the
credential.

## Troubleshooting

- **App still says "Local only"** — env vars missing or the server was not
  restarted/redeployed after adding them (step 3). Check for typos:
  exactly `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
  no quotes around the values.
- **Sync error 404** — the table does not exist in that project; re-run
  the SQL in step 1, and check the URL points at the same project.
- **Sync error 401/403** — wrong key (maybe `service_role` vs `anon`
  mixed up), or the RLS policies were not created; re-run the SQL.
- **Paired but nothing arrives** — check both phones show the *same* pair
  code, both are online, and rows appear in the Table Editor. If rows
  appear but the other phone does not show them, that phone's build is
  missing the env vars.
- **Stuck on "waiting" / Ammamma sees "no phone found"** — the creator's
  presence row is missing: that phone is offline, its build predates
  presence, or the SQL above (presence kind + scoped policies) has not
  been re-run on this project. Open Safety on the grandchild's phone
  while online; it re-announces. If it still fails, re-run the SQL.
- **Everything broke after re-running the SQL** — a phone is still on an
  old build that does not send `x-pair-code`; update/redeploy it. The
  scoped policies block header-less requests on purpose.
- **"This code was created on this same phone"** — the code must be
  entered on the *other* phone; a phone cannot link to itself.
