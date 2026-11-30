-- Repost merges (worker/reposts.py): when a club deletes a post and reposts it with a fix, the
-- published event takes the repost's reading and moves onto the new post. It keeps its id, so
-- saves, reminders, calendar adds and engagement stay with it. The repost's own event is
-- rejected. Each merge is logged here with the published event as it was, so it can be undone.

create table public.event_merges (
  id bigint generated always as identity primary key,
  merged_at timestamptz not null default now(),
  kept_event_id bigint references public.events (id) on delete set null,    -- the published event, updated in place
  merged_event_id bigint references public.events (id) on delete set null,  -- the repost's event, now rejected
  old_post_id text,
  new_post_id text,
  changed text[] not null default '{}',  -- what a visitor would notice
  trigger text not null,                  -- 'extracted', 'post_deleted' or 'manual'
  before jsonb not null                   -- the published event before the merge
);
create index event_merges_kept_event_id_idx on public.event_merges (kept_event_id);
create index event_merges_merged_event_id_idx on public.event_merges (merged_event_id);

alter table public.event_merges enable row level security;
create policy "Admins can read event merges" on public.event_merges
  for select to authenticated using ((select private.is_admin()));

-- One merge, all or nothing. Only the worker calls it, with the secret key. p_fields are the
-- columns copied from the repost's event (the worker leaves out any a person edited by hand).
create function public.merge_repost(
  p_old bigint, p_new bigint, p_fields text[], p_old_note text, p_new_note text, p_changed text[], p_trigger text
) returns void
language plpgsql
set search_path = ''
as $$
declare
  old_row public.events;
  new_row public.events;
  sets text;
begin
  select * into old_row from public.events where id = p_old for update;
  select * into new_row from public.events where id = p_new for update;
  if old_row.id is null or new_row.id is null then
    raise exception 'merge_repost: event #% or #% is missing', p_old, p_new;
  end if;
  -- Checked again under the lock, in case a person or another run got there first.
  if old_row.status <> 'approved' or new_row.status <> 'pending' or old_row.club_id <> new_row.club_id
     or new_row.post_id is null or old_row.post_id is not distinct from new_row.post_id then
    raise exception 'merge_repost: #% and #% no longer qualify', p_old, p_new;
  end if;
  if coalesce(cardinality(p_fields), 0) = 0 or exists (
    select 1 from unnest(p_fields) f
    where f in ('id', 'club_id', 'status', 'flags', 'review_notes', 'reviewed_fields', 'reviewed_by', 'reviewed_at',
                'created_at', 'updated_at', 'auto_approved', 'source', 'rubric_eid', 'highlighted', 'highlighted_at', 'series_id')
  ) then
    raise exception 'merge_repost: those fields are not copied';
  end if;

  -- %I keeps each listed field a column name.
  select string_agg(format('%I = n.%I', f, f), ', ') into sets from unnest(p_fields) f;
  execute format(
    'update public.events o set %s, flags = array_remove(o.flags, %L), '
    'review_notes = array_append(array(select x from unnest(o.review_notes) x where x not like %L), $3) '
    'from public.events n where o.id = $1 and n.id = $2',
    sets, 'instagram_post_deleted', 'The Instagram post about this event (%'
  ) using p_old, p_new, p_old_note;

  update public.events
  set status = 'rejected', reviewed_at = now(), review_notes = array_append(review_notes, p_new_note)
  where id = p_new;

  insert into public.event_merges (kept_event_id, merged_event_id, old_post_id, new_post_id, changed, trigger, before)
  values (p_old, p_new, old_row.post_id, new_row.post_id, coalesce(p_changed, '{}'), p_trigger, to_jsonb(old_row));
end;
$$;

revoke execute on function public.merge_repost(bigint, bigint, text[], text, text, text[], text) from public, anon, authenticated;
grant execute on function public.merge_repost(bigint, bigint, text[], text, text, text[], text) to service_role;
