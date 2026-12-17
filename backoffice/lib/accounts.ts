// Signed-up accounts (dev only): auth.users with what the app knows about each.
// The server refuses these routes outside dev (config.devTools).

import { readTx, writeTx, type Pool } from './db.ts';
import { UserError } from './browse.ts';

/** auth.users columns worth showing, in this order, where the database has them. */
const AUTH_COLUMNS = [
  'email', 'phone', 'created_at', 'last_sign_in_at', 'email_confirmed_at', 'confirmed_at',
  'is_anonymous', 'banned_until', 'deleted_at', 'raw_app_meta_data', 'raw_user_meta_data',
];

export async function authColumns(c: { query: Pool['query'] }): Promise<string[]> {
  const { rows } = await c.query(
    `select column_name from information_schema.columns where table_schema = 'auth' and table_name = 'users'`,
  );
  const have = new Set(rows.map((r) => r.column_name));
  return AUTH_COLUMNS.filter((c) => have.has(c));
}

const has = (cols: string[], c: string) => cols.includes(c);

export async function listAccounts(pool: Pool, search?: string) {
  return readTx(pool, async (c) => {
    const cols = await authColumns(c);
    const params: unknown[] = [];
    let where = '';
    if (search?.trim()) {
      params.push(`%${search.trim()}%`);
      where = `where u.email ilike $1 or p.first_name ilike $1 or h.name ilike $1 or u.id::text ilike $1`;
    }
    const { rows } = await c.query(
      `select u.id, u.email,
              ${has(cols, 'created_at') ? 'u.created_at' : 'p.created_at'} as signed_up_at,
              ${has(cols, 'last_sign_in_at') ? 'u.last_sign_in_at' : 'null'} as last_sign_in_at,
              ${has(cols, 'email_confirmed_at') ? 'u.email_confirmed_at is not null' : 'null'} as confirmed,
              ${has(cols, 'is_anonymous') ? 'u.is_anonymous' : 'false'} as anonymous,
              p.first_name, p.locale, p.onboarded_at,
              h.id as household_id, h.name as household_name, h.region,
              (h.owner_id = u.id) as owner,
              (select count(*)::int from public.household_members m2 where m2.household_id = h.id) as household_size,
              exists (select 1 from public.test_accounts ta where ta.user_id = u.id) as test,
              exists (select 1 from public.app_admins aa where aa.user_id = u.id) as admin,
              (select count(*)::int from public.swipes s where s.user_id = u.id) as swipes,
              (select max(s.created_at) from public.swipes s where s.user_id = u.id) as last_swipe_at
         from auth.users u
         left join public.profiles p on p.id = u.id
         left join public.household_members m on m.user_id = u.id
         left join public.households h on h.id = m.household_id
         ${where}
        order by ${has(cols, 'created_at') ? 'u.created_at' : 'p.created_at'} desc nulls last
        limit 500`,
      params,
    );
    return rows;
  });
}

export async function getAccount(pool: Pool, userId: string) {
  return readTx(pool, async (c) => {
    const cols = await authColumns(c);
    const { rows: users } = await c.query(
      `select u.id, ${cols.map((col) => `u."${col}"`).join(', ')} from auth.users u where u.id = $1::uuid`,
      [userId],
    );
    if (!users.length) throw new UserError('No such account', 404);
    const one = async (sql: string) => (await c.query(sql, [userId])).rows[0] ?? null;
    const all = async (sql: string) => (await c.query(sql, [userId])).rows;
    const household = await one(
      `select h.* from public.households h join public.household_members m on m.household_id = h.id where m.user_id = $1::uuid`,
    );
    const hid = household?.id ?? null;
    const byHousehold = async (sql: string) => (hid ? (await c.query(sql, [hid])).rows : []);
    return {
      user: users[0],
      profile: await one(`select * from public.profiles where id = $1::uuid`),
      flags: await one(
        `select exists (select 1 from public.test_accounts where user_id = $1::uuid) as test,
                exists (select 1 from public.app_admins where user_id = $1::uuid) as admin`,
      ),
      goals: await one(`select * from public.member_goals where user_id = $1::uuid`),
      tasteRules: await all(`select kind, value, group_key, product_id, source, created_at from public.taste_rules where user_id = $1::uuid order by kind, value`),
      allergies: await all(`select allergen, ingredient, group_key, created_at from public.member_allergies where user_id = $1::uuid and eater_id is null`),
      household,
      members: await byHousehold(
        `select p.id, p.first_name, m.joined_at, (h.owner_id = p.id) as owner
           from public.household_members m join public.profiles p on p.id = m.user_id
           join public.households h on h.id = m.household_id
          where m.household_id = $1::uuid order by m.joined_at`,
      ),
      eaters: await byHousehold(`select name, age_band, portion from public.household_eaters where household_id = $1::uuid`),
      decks: await byHousehold(
        `select d.id, d.for_date, d.status, d.mood, r.title as matched, d.created_at
           from public.decks d left join public.recipes r on r.id = d.matched_recipe_id
          where d.household_id = $1::uuid order by d.created_at desc limit 10`,
      ),
      meals: await byHousehold(
        `select m.for_date, m.status, r.title from public.meals m join public.recipes r on r.id = m.recipe_id
          where m.household_id = $1::uuid order by m.for_date desc limit 10`,
      ),
      activity: await one(
        `select (select count(*)::int from public.swipes where user_id = $1::uuid) as swipes,
                (select count(*)::int from public.taste_signals where user_id = $1::uuid) as signals,
                (select count(*)::int from public.recipes where created_by = $1::uuid) as recipes_created,
                (select count(*)::int from public.grocery_items where added_by = $1::uuid) as grocery_items_added,
                (select count(*)::int from public.push_subscriptions where user_id = $1::uuid)
                  + (select count(*)::int from public.push_devices where user_id = $1::uuid) as push_devices`,
      ),
    };
  });
}

export type AccountAction = 'mark-test' | 'unmark-test' | 'make-admin' | 'remove-admin' | 'reset';

/** A small action on an account. Returns a sentence for the audit file. */
export async function accountAction(pool: Pool, userId: string, action: AccountAction): Promise<string> {
  return writeTx(pool, true, async (c) => {
    const { rows } = await c.query(`select id from public.profiles where id = $1::uuid`, [userId]);
    if (!rows.length) throw new UserError('This account has no profile.', 404);
    switch (action) {
      case 'mark-test':
        await c.query(`insert into public.test_accounts (user_id) values ($1::uuid) on conflict do nothing`, [userId]);
        return 'Marked as a test account (reset at every sign-in)';
      case 'unmark-test':
        await c.query(`delete from public.test_accounts where user_id = $1::uuid`, [userId]);
        return 'No longer a test account';
      case 'make-admin':
        await c.query(`insert into public.app_admins (user_id) values ($1::uuid) on conflict do nothing`, [userId]);
        return 'Made a catalogue admin';
      case 'remove-admin':
        await c.query(`delete from public.app_admins where user_id = $1::uuid`, [userId]);
        return 'No longer a catalogue admin';
      case 'reset': {
        // Only test accounts: reset_test_account refuses anyone else (returns false).
        const { rows: r } = await c.query(`select public.reset_test_account($1::uuid) as done`, [userId]);
        if (!r[0].done) throw new UserError('Only test accounts can be reset. Mark it as a test account first.', 403);
        return 'Reset: household and onboarding wiped, back to a fresh onboarding';
      }
      default:
        throw new UserError(`Unknown action ${action}`);
    }
  });
}
