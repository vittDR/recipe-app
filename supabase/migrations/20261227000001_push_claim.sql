-- push_outbox claims with a lease (functions/push-dispatch).
--
-- Before: push-dispatch claimed rows by setting sent_at = now(), error =
-- 'claimed', and wrote the outcome at the end of the run. Overlapping runs
-- could not double-send, but a run that died after claiming lost every row it
-- had claimed (they stayed "sent" with error 'claimed').
--
-- Now: a claim is a lease. claim_push_outbox() sets claimed_at and counts the
-- attempt; push-dispatch sets sent_at on each row as soon as that row's
-- outcome is known. A row whose run died keeps sent_at null, and once its
-- lease is over the next run claims it again. Overlapping runs still never
-- share a row (FOR UPDATE SKIP LOCKED, and a live lease is not reclaimable).
-- A row is tried at most p_max_attempts times, then marked error = 'gave_up'.
-- So a crashed row is sent again at most once per extra attempt; the edge
-- function keeps each run well inside the lease, so a reclaim only happens
-- after a run really stopped.

alter table public.push_outbox
  add column claimed_at timestamptz,
  add column attempts int not null default 0;

comment on column public.push_outbox.claimed_at is
  'When a push-dispatch run last claimed the row (a lease: reclaimable once older than the lease). Null: never claimed.';
comment on column public.push_outbox.attempts is
  'How many times push-dispatch claimed the row. At the cap it is marked sent with error = ''gave_up''.';

-- Unsent rows, oldest first; claimed_at and attempts ride along so the claim's
-- filter is answered from the index.
drop index public.push_outbox_pending;
create index push_outbox_pending on public.push_outbox (created_at)
  include (claimed_at, attempts) where sent_at is null;

-- Rows the old code claimed and never finished. Those created in the last 2 h
-- are still worth sending (push-dispatch drops older ones as stale anyway), so
-- they go back to the queue, counted as one attempt (the old run may have
-- sent some of them before dying: at most one duplicate). Older ones stay as
-- they are: re-queuing them would only mark them stale. Claims made in the
-- last 10 minutes are left alone, as an old-code run may still be finishing
-- them while this migration runs.
update public.push_outbox
   set sent_at = null, error = null, attempts = 1
 where error = 'claimed'
   and sent_at is not null
   and sent_at < now() - interval '10 minutes'
   and created_at > now() - interval '2 hours';

-- Claims up to p_limit unsent rows for one push-dispatch run, oldest first, and
-- returns them. A row is claimable when nobody holds it (claimed_at null) or
-- its lease is over, and it has been tried fewer than p_max_attempts times.
-- Rows that reached the cap without being sent (and whose last lease is over)
-- are first closed with error = 'gave_up'.
create or replace function public.claim_push_outbox(
  p_limit int,
  p_lease interval default '5 minutes',
  p_max_attempts int default 3
) returns setof public.push_outbox
language plpgsql security definer set search_path = ''
as $$
begin
  update public.push_outbox o
     set sent_at = now(), error = 'gave_up'
   where o.id in (
     select g.id from public.push_outbox g
      where g.sent_at is null
        and g.attempts >= p_max_attempts
        and (g.claimed_at is null or g.claimed_at < now() - p_lease)
      for update skip locked);

  return query
  update public.push_outbox o
     set claimed_at = now(), attempts = o.attempts + 1
   where o.id in (
     select c.id from public.push_outbox c
      where c.sent_at is null
        and c.attempts < p_max_attempts
        and (c.claimed_at is null or c.claimed_at < now() - p_lease)
      order by c.created_at, c.id
      limit greatest(p_limit, 0)
      for update skip locked)
  returning o.*;
end;
$$;

revoke execute on function public.claim_push_outbox(int, interval, int) from public, anon, authenticated;
grant execute on function public.claim_push_outbox(int, interval, int) to service_role;
