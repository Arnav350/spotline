-- Songs: named sections of a show, each with its own BPM and color. A song runs from its
-- start_time until the next song starts. Which song a formation is in is worked out from its
-- start time, never stored, so no existing table changes.

create table if not exists songs (
  id          uuid primary key default gen_random_uuid(),
  show_id     uuid not null references shows(id) on delete cascade,
  name        text not null default 'Song',
  start_time  numeric not null default 0,
  color       text not null default '#0ea5e9',
  bpm         numeric -- null means the show's BPM
);

create index if not exists songs_show_id_idx on songs(show_id);

alter table songs enable row level security;

drop policy if exists "Members can read songs" on songs;
create policy "Members can read songs"
  on songs for select using (is_show_member(show_id));

drop policy if exists "Owners and editors can manage songs" on songs;
create policy "Owners and editors can manage songs"
  on songs for all
  using (is_show_owner_or_editor(show_id))
  with check (is_show_owner_or_editor(show_id));

drop policy if exists "Public can read songs" on songs;
create policy "Public can read songs"
  on songs for select using (is_public_show(show_id));
