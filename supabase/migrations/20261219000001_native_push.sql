-- Native push (the iOS / Android app in mobile/): one Expo push token per
-- installed app. push-dispatch sends each queued push to a person's Web Push
-- subscriptions and to their devices here, so the web and native apps can be
-- mixed in one household. Same rules as push_subscriptions: your own rows only.

create table public.push_devices (
  token text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  platform text not null check (platform in ('ios', 'android')),
  updated_at timestamptz not null default now()
);
create index push_devices_user on public.push_devices (user_id);

alter table public.push_devices enable row level security;

create policy push_devices_all on public.push_devices for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update, delete on public.push_devices to authenticated;

-- A phone handed to someone else: the token moves to whoever signs in on it.
-- (Upserting another person's token would fail RLS, so this does it on their behalf.)
create or replace function public.claim_push_device(p_token text, p_platform text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  insert into public.push_devices (token, user_id, platform, updated_at)
  values (p_token, auth.uid(), p_platform, now())
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, updated_at = now();
end;
$$;
revoke execute on function public.claim_push_device(text, text) from public, anon;
grant execute on function public.claim_push_device(text, text) to authenticated;
