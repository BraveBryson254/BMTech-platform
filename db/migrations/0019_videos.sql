-- Educational videos hosted on YouTube or TikTok, shown on the Knowledge Hub and on matching category pages.
-- Only the platform and video id are stored; nothing is fetched from the platforms until a visitor presses play.
create table videos (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('youtube', 'tiktok')),
  external_id text not null check (external_id ~ '^[A-Za-z0-9_-]{6,32}$'),
  source_url text not null check (source_url ~ '^https://' and char_length(source_url) <= 500),
  orientation text not null default 'landscape' check (orientation in ('portrait', 'landscape')),
  title text not null check (char_length(title) between 3 and 120),
  summary text check (char_length(summary) <= 500),
  topic text not null check (topic in ('device-guide', 'first-aid', 'rehabilitation', 'care-at-home', 'about-bmtech')),
  category_id uuid references categories(id) on delete set null,
  sort integer not null default 0,
  is_published boolean not null default false,
  published_at timestamptz,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (platform, external_id)
);
create index videos_listing on videos (is_published, topic, sort, published_at desc);
create index videos_category on videos (category_id) where category_id is not null;

alter table videos enable row level security;
create policy videos_public_read on videos for select to bm_anon, bm_user using (is_published);
grant select on videos to bm_anon, bm_user;

-- The one video the Knowledge Hub already showed (previously hard-coded).
insert into videos (platform, external_id, source_url, orientation, title, topic, is_published, published_at)
values ('youtube', 'a-lZumNQ61A', 'https://www.youtube.com/shorts/a-lZumNQ61A', 'portrait', 'BMTech on YouTube', 'about-bmtech', true, now())
on conflict (platform, external_id) do nothing;
