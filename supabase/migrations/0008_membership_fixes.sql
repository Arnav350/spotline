-- Fixes who can join, leave, own and edit a show. Each show has one owner: the person who created
-- it. Viewers can only look. Editors can turn the public link on and off.
-- Safe to run more than once.

-- Runs as the DB owner because someone creating a show isn't a member yet, so they can't
-- read the show's row through its own access rules.
create or replace function is_show_creator(show_uuid uuid)
returns boolean language sql security definer stable as $$
  select exists (
    select 1 from public.shows
    where id = show_uuid and owner_id = auth.uid()
  );
$$;

-- Before, any signed-in user could add themselves to any show, with any role. Now only the
-- show's creator can. Invites and folder sharing add people through their own functions.
drop policy if exists "Allow insert own membership" on show_members;
create policy "Allow insert own membership"
  on show_members for insert with check (user_id = auth.uid() and is_show_creator(show_id));

-- Lets editors and viewers leave a show. Access that comes from a folder is still blocked by
-- the on_show_member_folder_guard trigger.
drop policy if exists "Members can leave shows" on show_members;
create policy "Members can leave shows"
  on show_members for delete using (user_id = auth.uid() and role <> 'owner');

-- Editors can update shows, so without this an editor could make themselves the creator, leave,
-- and add themselves back as an owner. auth.uid() is null in the SQL editor, so an admin can
-- still change it there.
create or replace function guard_show_creator()
returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and new.owner_id is distinct from old.owner_id then
    raise exception 'The creator of a show can''t be changed.';
  end if;
  return new;
end;
$$;

drop trigger if exists on_show_creator_guard on shows;
create trigger on_show_creator_guard
  before update of owner_id on shows
  for each row execute function guard_show_creator();

-- Only a show's owner can move it between folders. Moving a show gives the folder's members their
-- folder role on it, so an editor could otherwise use a folder of their own to demote or remove
-- people. Deleting a folder still moves its shows out, whoever made them.
create or replace function guard_show_folder()
returns trigger language plpgsql security definer as $$
begin
  if auth.uid() is null or new.folder_id is not distinct from old.folder_id or public.is_show_owner(old.id) then
    return new;
  end if;
  if new.folder_id is null and not exists (select 1 from public.show_folders where id = old.folder_id) then
    return new;
  end if;
  raise exception 'Only the show''s owner can move it to another folder.';
end;
$$;

drop trigger if exists on_show_folder_guard on shows;
create trigger on_show_folder_guard
  before update of folder_id on shows
  for each row execute function guard_show_folder();

-- Each show has one owner: its creator (shows.owner_id). Anyone else given "owner", such as a
-- folder's owner on a show someone else made in that folder, becomes an editor. The creator always
-- stays the owner, whatever their role in the folder. Shows with no creator recorded, or whose
-- creator is no longer a member, are left alone so they don't end up without an owner.
create or replace function enforce_single_show_owner()
returns trigger language plpgsql security definer as $$
declare
  v_creator uuid;
begin
  select owner_id into v_creator from public.shows where id = new.show_id;
  if v_creator is null then return new; end if;
  if new.user_id = v_creator then
    new.role := 'owner';
  elsif new.role = 'owner' and exists (
    select 1 from public.show_members where show_id = new.show_id and user_id = v_creator
  ) then
    new.role := 'editor';
  end if;
  return new;
end;
$$;

drop trigger if exists on_show_member_single_owner on show_members;
create trigger on_show_member_single_owner
  before insert or update of role on show_members
  for each row execute function enforce_single_show_owner();

-- If a creator who left comes back, they're the owner again, so whoever owned the show meanwhile
-- becomes an editor.
create or replace function demote_other_show_owners()
returns trigger language plpgsql security definer as $$
declare
  v_sync text := coalesce(current_setting('spotline.folder_sync', true), '');
begin
  if exists (select 1 from public.shows where id = new.show_id and owner_id = new.user_id) then
    perform set_config('spotline.folder_sync', 'true', true); -- lets this change folder members' roles
    update public.show_members set role = 'editor'
    where show_id = new.show_id and user_id <> new.user_id and role = 'owner';
    perform set_config('spotline.folder_sync', v_sync, true);
  end if;
  return new;
end;
$$;

drop trigger if exists on_show_creator_joined on show_members;
create trigger on_show_creator_joined
  after insert or update of role on show_members
  for each row when (new.role = 'owner') execute function demote_other_show_owners();

-- Folder owners don't own the shows other people made in their folder, so they can't remove
-- someone from those shows directly. Removing them from the folder does it here instead. People
-- keep the shows they made. Deleting the whole folder doesn't take away anyone's access.
create or replace function remove_folder_member_from_shows()
returns trigger language plpgsql security definer as $$
begin
  if exists (select 1 from public.show_folders where id = old.folder_id) then
    delete from public.show_members sm
    using public.shows s
    where s.id = sm.show_id
      and s.folder_id = old.folder_id
      and sm.user_id = old.user_id
      and sm.role <> 'owner';
  end if;
  return old;
end;
$$;

drop trigger if exists on_folder_member_removed on folder_members;
create trigger on_folder_member_removed
  after delete on folder_members
  for each row execute function remove_folder_member_from_shows();

-- Viewers can only look. Before, any member could change everything except the show's own settings
-- and songs, because the database only checked that they were a member.
drop policy if exists "Members can access formations" on formations;
drop policy if exists "Members can read formations" on formations;
drop policy if exists "Owners and editors can manage formations" on formations;
create policy "Members can read formations"
  on formations for select using (is_show_member(show_id));

create policy "Owners and editors can manage formations"
  on formations for all
  using (is_show_owner_or_editor(show_id))
  with check (is_show_owner_or_editor(show_id));

drop policy if exists "Members can access performers" on performers;
drop policy if exists "Members can read performers" on performers;
drop policy if exists "Owners and editors can manage performers" on performers;
create policy "Members can read performers"
  on performers for select using (is_show_member(show_id));

create policy "Owners and editors can manage performers"
  on performers for all
  using (is_show_owner_or_editor(show_id))
  with check (is_show_owner_or_editor(show_id));

drop policy if exists "Members can access props" on props;
drop policy if exists "Members can read props" on props;
drop policy if exists "Owners and editors can manage props" on props;
create policy "Members can read props"
  on props for select using (is_show_member(show_id));

create policy "Owners and editors can manage props"
  on props for all
  using (is_show_owner_or_editor(show_id))
  with check (is_show_owner_or_editor(show_id));

drop policy if exists "Members can access performer_positions" on performer_positions;
drop policy if exists "Members can read performer_positions" on performer_positions;
drop policy if exists "Owners and editors can manage performer_positions" on performer_positions;
create policy "Members can read performer_positions"
  on performer_positions for select using (is_show_member((select show_id from formations where id = formation_id)));

create policy "Owners and editors can manage performer_positions"
  on performer_positions for all
  using (is_show_owner_or_editor((select show_id from formations where id = formation_id)))
  with check (is_show_owner_or_editor((select show_id from formations where id = formation_id)));

drop policy if exists "Members can access prop_positions" on prop_positions;
drop policy if exists "Members can read prop_positions" on prop_positions;
drop policy if exists "Owners and editors can manage prop_positions" on prop_positions;
create policy "Members can read prop_positions"
  on prop_positions for select using (is_show_member((select show_id from formations where id = formation_id)));

create policy "Owners and editors can manage prop_positions"
  on prop_positions for all
  using (is_show_owner_or_editor((select show_id from formations where id = formation_id)))
  with check (is_show_owner_or_editor((select show_id from formations where id = formation_id)));

drop policy if exists "Members can access performer_groups" on performer_groups;
drop policy if exists "Members can read performer_groups" on performer_groups;
drop policy if exists "Owners and editors can manage performer_groups" on performer_groups;
create policy "Members can read performer_groups"
  on performer_groups for select using (is_show_member(show_id));

create policy "Owners and editors can manage performer_groups"
  on performer_groups for all
  using (is_show_owner_or_editor(show_id))
  with check (is_show_owner_or_editor(show_id));

drop policy if exists "Members can access audio_segments" on audio_segments;
drop policy if exists "Members can read audio_segments" on audio_segments;
drop policy if exists "Owners and editors can manage audio_segments" on audio_segments;
create policy "Members can read audio_segments"
  on audio_segments for select using (is_show_member(show_id));

create policy "Owners and editors can manage audio_segments"
  on audio_segments for all
  using (is_show_owner_or_editor(show_id))
  with check (is_show_owner_or_editor(show_id));

-- The creator is checked too because a copied show's music can be uploaded before its members exist.
drop policy if exists "Members can upload audio" on storage.objects;
drop policy if exists "Members can delete audio" on storage.objects;
create policy "Members can upload audio"
  on storage.objects for insert
  with check (bucket_id = 'audio' and (
    is_show_owner_or_editor((storage.foldername(name))[1]::uuid) or is_show_creator((storage.foldername(name))[1]::uuid)
  ));

create policy "Members can delete audio"
  on storage.objects for delete
  using (bucket_id = 'audio' and is_show_owner_or_editor((storage.foldername(name))[1]::uuid));

-- An invite's link works for whoever opens it. Before, viewers could read pending invites, so a
-- viewer could open an editor's invite and become an editor.
-- Folder editors couldn't read their folder's invites, which made sending one fail.
drop policy if exists "Members can read invitations" on invitations;
drop policy if exists "Owners and editors can read invitations" on invitations;
create policy "Owners and editors can read invitations"
  on invitations for select using (
    (show_id is not null and is_show_owner_or_editor(show_id))
    or (folder_id is not null and (
      exists (select 1 from show_folders where id = folder_id and owner_id = auth.uid())
      or exists (select 1 from folder_members where folder_id = invitations.folder_id and user_id = auth.uid() and role in ('owner','editor'))
    ))
  );

-- Opening an invite can raise your role but never lower it. Before, an editor who opened a viewer
-- invite became a viewer. A folder's shows get the role you have in the folder.
create or replace function accept_invite(invite_token uuid)
returns json language plpgsql security definer as $$
declare
  inv record;
begin
  perform cleanup_expired_invitations();
  select * into inv from invitations
  where token = invite_token
    and status = 'pending'
    and expires_at > now()
    and show_id is not null;
  if not found then
    return json_build_object('error', 'Invalid or expired invitation');
  end if;
  insert into show_members (show_id, user_id, role)
    values (inv.show_id, auth.uid(), inv.role)
    on conflict (show_id, user_id) do update set role = excluded.role
      where show_members.role = 'viewer' and excluded.role <> 'viewer'; -- never lowers a role
  update invitations set status = 'accepted' where id = inv.id;
  return json_build_object('show_id', inv.show_id);
end;
$$;

create or replace function accept_folder_invite(invite_token uuid)
returns json language plpgsql security definer as $$
declare
  inv  record;
  s    record;
  v_role text;
begin
  perform cleanup_expired_invitations();
  select * into inv from invitations
  where token = invite_token
    and status = 'pending'
    and expires_at > now()
    and folder_id is not null;
  if not found then
    return json_build_object('error', 'Invalid or expired folder invitation');
  end if;
  insert into folder_members (folder_id, user_id, role)
    values (inv.folder_id, auth.uid(), inv.role)
    on conflict (folder_id, user_id) do update set role = excluded.role
      where folder_members.role = 'viewer' and excluded.role <> 'viewer'; -- never lowers a role
  select role into v_role from folder_members where folder_id = inv.folder_id and user_id = auth.uid();
  perform set_config('spotline.folder_sync', 'true', true);
  for s in select id from shows where folder_id = inv.folder_id loop
    insert into show_members (show_id, user_id, role)
      values (s.id, auth.uid(), v_role)
      on conflict (show_id, user_id) do update set role = excluded.role;
  end loop;
  update invitations set status = 'accepted' where id = inv.id;
  return json_build_object('folder_id', inv.folder_id);
end;
$$;

-- Editors can turn the public link on and off too.
create or replace function upsert_public_link(p_show_id uuid, p_enabled boolean)
returns table(token uuid, enabled boolean) language plpgsql security definer as $$
declare
  link record;
begin
  if not is_show_owner_or_editor(p_show_id) then
    raise exception 'Only show owners and editors can manage public links';
  end if;
  insert into show_public_links (show_id, created_by, enabled)
    values (p_show_id, auth.uid(), p_enabled)
    on conflict (show_id) do update set enabled = p_enabled
  returning show_public_links.token, show_public_links.enabled into link;
  return query select link.token, link.enabled;
end;
$$;

drop policy if exists "Owners can manage public links" on show_public_links;
drop policy if exists "Owners and editors can manage public links" on show_public_links;
create policy "Owners and editors can manage public links"
  on show_public_links for all using (is_show_owner_or_editor(show_id));

-- Clean up existing shows: the creator is the owner, and any other owners become editors. Shows
-- whose creator is no longer a member are left alone, so no show ends up without an owner.
do $$
begin
  perform set_config('spotline.folder_sync', 'true', true); -- lets this change folder members' roles

  update show_members sm set role = 'owner'
  from shows s
  where s.id = sm.show_id and sm.user_id = s.owner_id and sm.role <> 'owner';

  update show_members sm set role = 'editor'
  from shows s
  where s.id = sm.show_id and sm.role = 'owner' and sm.user_id <> s.owner_id
    and exists (select 1 from show_members c where c.show_id = s.id and c.user_id = s.owner_id);

  perform set_config('spotline.folder_sync', '', true);
end;
$$;
