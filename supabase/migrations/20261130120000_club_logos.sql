-- Club logos: each club's Instagram profile picture, saved by the worker (worker/logos.py) for
-- clubs with a highlighted event coming up, and shown on highlighted event cards.

alter table public.clubs
  add column logo_path text,          -- the file in the club-logos bucket; null until saved
  add column logo_at timestamptz;     -- when it was last saved (refreshed after 30 days)

comment on column public.clubs.logo_path is
  'The club''s Instagram profile picture in the public club-logos bucket (worker/logos.py), or null.';

-- Public: a profile picture is already public on Instagram, and the site links straight to it.
-- Only the worker writes here, with the secret key; visitors can't upload or change anything.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('club-logos', 'club-logos', true, 1048576, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
