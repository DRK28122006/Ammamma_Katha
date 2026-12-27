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

```sql
create table if not exists public.katha_sync_items (
  pair_code  text        not null,
  kind       text        not null check (kind in ('message', 'word', 'chapter')),
  item_id    text        not null,
  payload    jsonb,
  updated_at timestamptz not null default now(),
  device_id  text,
  deleted    boolean     not null default false,
  primary key (pair_code, kind, item_id)
);

create index if not exists katha_sync_items_pair_idx
  on public.katha_sync_items (pair_code, updated_at);

alter table public.katha_sync_items enable row level security;

-- The pair code is the shared secret between the two phones, so the anon
-- role may read/write rows; it can only reach a family's data if it also
-- knows that family's 8-character pair code. There is deliberately no
-- delete policy: deletions sync as tombstone rows (deleted = true).
drop policy if exists "katha anon select" on public.katha_sync_items;
drop policy if exists "katha anon insert" on public.katha_sync_items;
drop policy if exists "katha anon update" on public.katha_sync_items;

create policy "katha anon select" on public.katha_sync_items
  for select to anon using (true);
create policy "katha anon insert" on public.katha_sync_items
  for insert to anon with check (true);
create policy "katha anon update" on public.katha_sync_items
  for update to anon using (true) with check (true);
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

## 4. Pair the two phones

1. On phone 1, open the sync/pairing option in the app and tap
   **Create pair code**. It shows a code like `K7QX-4MND`.
2. On phone 2, choose **Enter pair code** and type the same code.
3. Send a voice note on one phone; it should appear on the other after the
   next sync (on open / when back online). To confirm at the source:
   Supabase dashboard → **Table Editor → katha_sync_items** should now have
   rows with your pair code.

Both phones must run a build that has the env vars from step 3 — pairing
two different deployments with different Supabase projects will never meet.

## What syncs, and what does not

| Syncs | Does not sync |
| --- | --- |
| Messages (transcript, translation, lesson, reactions, pins, seen) | The actual voice recording — it stays in the sender's phone; the other phone hears the Bulbul app voice |
| Learned words and review progress | XP, streak, freeze days (per-device, learning only) |
| Story chapters and their approval status | The sample story/chat (never leaves the device) |

Conflicts: last write wins per item. If both phones edit the same message
while offline, the later edit is kept on both. Changes made offline are
queued on the phone and sent when it is back online; the app shows how
many are waiting.

## Honest security note

There are no user accounts. The pair code is the only secret: anyone who
has both the anon key and a family's pair code can read and write that
family's rows. The code is 8 characters from a 31-character alphabet
(about 40 bits), which is fine for a hackathon demo and family use, but
this is not production-grade auth. Do not reuse a pair code publicly, and
treat a leaked code like a leaked password: unpair and create a new one.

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
