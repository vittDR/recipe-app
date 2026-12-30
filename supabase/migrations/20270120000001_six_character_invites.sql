-- Invite codes back to six characters (ten since 20270112000001), easier to
-- read out and type. 31^6, about 887 million codes: what keeps them from being
-- guessed is the rest of 20270112000001: a limit on failed tries an hour per
-- person (five since 20270120000002), every character as likely, 48 hours, single use.

-- Codes already sent keep their first six characters: the app drops anything
-- typed or linked past six (shared/lib/invite.ts), so they still work.
alter table public.invites drop constraint if exists invites_code_check;
update public.invites set code = left(code, 6) where length(code) > 6;
alter table public.invites add constraint invites_code_check
  check (code ~ '^[A-HJ-NP-Z2-9]{6}$');

-- Six characters from 31 (no I, L, O, 0, 1).
-- A byte from 248 up is dropped (248 = 8 * 31), so every character is as likely.
create or replace function public.random_invite_code()
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_code text := '';
  v_bytes bytea;
  v_byte int;
begin
  while length(v_code) < 6 loop
    v_bytes := extensions.gen_random_bytes(16);
    for i in 0..15 loop
      v_byte := get_byte(v_bytes, i);
      if v_byte < 248 and length(v_code) < 6 then
        v_code := v_code || substr(v_alphabet, v_byte % 31 + 1, 1);
      end if;
    end loop;
  end loop;
  return v_code;
end;
$$;
revoke execute on function public.random_invite_code() from public, anon, authenticated;
