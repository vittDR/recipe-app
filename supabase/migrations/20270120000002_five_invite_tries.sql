-- Five failed invite codes an hour per person, ten before: six-character codes
-- (20270120000001) are easier to guess. redeem_invite() is otherwise as in
-- 20270112000001.
create or replace function public.redeem_invite(p_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_invite public.invites;
  v_others uuid[];
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  -- One join or household creation per person at a time (create_household too).
  perform pg_advisory_xact_lock(hashtext('public.household_membership'), hashtext(v_uid::text));
  if exists (select 1 from public.household_members where user_id = v_uid) then
    raise exception 'already_in_household';
  end if;
  if (select count(*) from public.invite_attempts a
      where a.user_id = v_uid and a.attempted_at > now() - interval '1 hour') >= 5 then
    raise exception 'too_many_attempts';
  end if;

  select * into v_invite from public.invites
  where code = upper(regexp_replace(coalesce(p_code, ''), '[\s-]', '', 'g'))
  for update;
  if not found or v_invite.used_by is not null or v_invite.expires_at <= now() then
    insert into public.invite_attempts (user_id) values (v_uid);
    return null;
  end if;

  v_others := public.household_others(v_invite.household_id, v_uid);
  insert into public.household_members (household_id, user_id) values (v_invite.household_id, v_uid);
  update public.invites set used_by = v_uid, used_at = now() where code = v_invite.code;
  perform public.enqueue_push(v_others, 'partner_joined', '{}'::jsonb, v_uid);
  return v_invite.household_id;
end;
$$;
revoke execute on function public.redeem_invite(text) from public, anon;
grant execute on function public.redeem_invite(text) to authenticated;

comment on table public.invite_attempts is
  'Failed invite codes per person (redeem_invite: 5 an hour). Kept a day (purge_stale_rows).';
