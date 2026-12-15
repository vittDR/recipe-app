-- Who changed the shared content, and when (audit L4).
--
-- audit.content_changes keeps one row per change a signed-in person makes to
-- the shared catalogues and library: products and their regional rows,
-- ingredients, groups, allergens, tags, appliances, units, and central
-- recipes with their lines. A household's own rows are not logged, and nor
-- are migrations, seeds or edge functions running as the service role (no
-- auth.uid()): those are in git.
--
-- The audit schema is not exposed through the API; read it from the SQL
-- editor or with the service role.

create schema if not exists audit;
revoke all on schema audit from public, anon, authenticated;

create table if not exists audit.content_changes (
  id bigint generated always as identity primary key,
  table_name text not null,
  -- The row's primary key, as text ("id", or "product_id/region").
  row_key text not null,
  op text not null check (op in ('INSERT', 'UPDATE', 'DELETE')),
  changed_by uuid not null,
  changed_at timestamptz not null default now(),
  -- UPDATE: the changed columns only, before and after. INSERT: new. DELETE: old.
  old jsonb,
  new jsonb
);
create index if not exists content_changes_row on audit.content_changes (table_name, row_key, changed_at desc);
create index if not exists content_changes_by on audit.content_changes (changed_by, changed_at desc);
revoke all on audit.content_changes from public, anon, authenticated;

-- tg_argv: the primary key columns. Columns that are derived caches are left
-- out of updates (classification, search keys, timestamps).
create or replace function audit.log_content_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_old jsonb;
  v_new jsonb;
  v_row jsonb;
  v_key text;
  v_skip text[] := array['updated_at', 'classification', 'classified_with', 'search_key', 'match_keys',
                         'steps_tokens', 'household_id', 'ingredient_id'];
  k text;
  v_before jsonb := '{}';
  v_after jsonb := '{}';
begin
  -- Migrations, seeds and the service role: nothing to log, and nothing to compute.
  if v_user is null then
    return null;
  end if;
  v_old := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_new := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_row := coalesce(v_new, v_old);
  -- Only the shared rows of tables that also hold households' own.
  if v_row ? 'household_id' and v_row ->> 'household_id' is not null then
    return null;
  end if;

  select string_agg(v_row ->> a, '/') into v_key from unnest(tg_argv) a;

  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(v_new) loop
      continue when k = any (v_skip);
      if v_old -> k is distinct from v_new -> k then
        v_before := v_before || jsonb_build_object(k, v_old -> k);
        v_after := v_after || jsonb_build_object(k, v_new -> k);
      end if;
    end loop;
    if v_after = '{}' then
      return null;
    end if;
    v_old := v_before;
    v_new := v_after;
  end if;

  insert into audit.content_changes (table_name, row_key, op, changed_by, old, new)
  values (tg_table_name, v_key, tg_op, v_user, v_old, v_new);
  return null;
end;
$$;
revoke execute on function audit.log_content_change() from public, anon, authenticated;

do $$
declare
  t record;
begin
  for t in select * from (values
    ('products', 'id'), ('product_regions', 'product_id,region'), ('ingredient_catalog', 'name'),
    ('ingredient_groups', 'key'), ('ingredient_group_members', 'group_key,ingredient'),
    ('allergens', 'key'), ('allergen_ingredients', 'allergen,ingredient'), ('allergen_regions', 'region,allergen'),
    ('tag_catalog', 'id'), ('appliances', 'key'), ('measure_units', 'unit'),
    ('recipes', 'id'), ('recipe_ingredients', 'id')
  ) as v(tbl, pk)
  loop
    execute format('drop trigger if exists %I on public.%I', t.tbl || '_audit', t.tbl);
    execute format('create trigger %I after insert or update or delete on public.%I
                    for each row execute function audit.log_content_change(%s)',
                   t.tbl || '_audit', t.tbl,
                   (select string_agg(quote_literal(c), ', ') from unnest(string_to_array(t.pk, ',')) c));
  end loop;
end;
$$;
