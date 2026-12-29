// Who is signed in, their profile, household and fellow members. The app's
// @platform/session wraps SessionCoreProvider with what differs: the dev
// sign-in's env vars, the colour tokens and what to undo on sign-out.
// Everything below the onboarding gate can assume a profile and household.

import type { Session } from '@supabase/supabase-js';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { supabase } from '@platform/supabase';
import { wait } from '@logic/time.ts';
import { mustRes as check } from './api.ts';
import { clearHouseholdCache, readCache, writeCache } from './cache.ts';
import { clearListQueues } from './listQueue.ts';
import { clearLiveMemory } from './live.ts';
import { SessionContext, type SessionState } from './sessionContext.ts';
import type { Locale } from '../i18n/core.ts';
import type { Household, Member, MemberGoals, Profile } from './types.ts';

/** What the session loads for a signed-in person. */
export interface SessionData {
  profile: Profile | null;
  household: Household | null;
  members: Member[];
  goals: MemberGoals | null;
  isCatalogAdmin: boolean;
}

const EMPTY: SessionData = { profile: null, household: null, members: [], goals: null, isCatalogAdmin: false };

/**
 * The last session data loaded, kept on the device so the app opens at once
 * and offline (refreshed from the server right after). Under the household
 * prefix, so sign-out clears it; tagged with whose it is.
 */
const SESSION_CACHE = 'household:session';
interface CachedSession { uid: string; data: SessionData }

function cachedSessionFor(uid: string): SessionData | null {
  const c = readCache<CachedSession>(SESSION_CACHE);
  return c && c.uid === uid && c.data ? c.data : null;
}

/** Loads everything the session holds for `uid`. Throws if any query fails. */
async function loadSessionData(uid: string): Promise<SessionData> {
  const [p, m, g, a] = await Promise.all([
    supabase.from('profiles').select('id, first_name, color, locale, onboarded_at').eq('id', uid).maybeSingle().then(check),
    supabase.from('household_members').select('household_id').eq('user_id', uid).maybeSingle().then(check),
    supabase.from('member_goals').select('*').eq('user_id', uid).maybeSingle().then(check),
    supabase.rpc('is_catalog_admin').then(check),
  ]);
  const base = {
    profile: p.data as Profile | null,
    goals: g.data as MemberGoals | null,
    isCatalogAdmin: a.data === true,
  };
  const householdId = m.data?.household_id as string | undefined;
  if (!householdId) return { ...base, household: null, members: [] };
  const [h, ms] = await Promise.all([
    supabase.from('households').select('id, name, owner_id, timezone, region, market, prompt_time, reminder_time, deck_defaults, equipment')
      .eq('id', householdId).single().then(check),
    supabase.from('household_members').select('user_id, joined_at, profile:profiles(id, first_name, color, locale)')
      .eq('household_id', householdId).order('joined_at').then(check),
  ]);
  return { ...base, household: h.data as Household | null, members: (ms.data ?? []) as unknown as Member[] };
}

export interface SessionOptions {
  /** In development only: signs in with the dev account, else resolves null. */
  devSignIn: () => Promise<Session | null>;
  /** Colours for memberColor: no one, you, your first partner. */
  colors: { muted: string; me: string; partner: string };
  /** Undone on this device before signing out, while the session still passes RLS (push). Errors are ignored. */
  beforeSignOut?: () => Promise<unknown>;
}

const SIGN_OUT_GRACE_MS = 4000;
/** Long enough for the slide back to the landing page (iOS and the web's stack take about half a second). */
const LEAVE_MS = 700;

export function SessionCoreProvider({ options, children }: { options: SessionOptions; children: ReactNode }) {
  const { devSignIn, beforeSignOut } = options;
  const { muted, me, partner } = options.colors;
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<SessionData>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  // While signOut({ slide: true }) runs: what the session holds stays on
  // screen until the slide is over, and `out` says the sign-out went through.
  const hold = useRef<{ out: boolean } | null>(null);
  // Loads overlap (start, sign-in/out events, realtime, refresh): only the latest one started lands.
  const seq = useRef(0);
  // Whose data `data` is, so a failed load never keeps another account's.
  const dataFor = useRef<string | null>(null);

  const userId = session?.user.id ?? null;

  const load = useCallback(async (uid: string | null) => {
    const mine = ++seq.current;
    if (!uid) {
      dataFor.current = null;
      setData(EMPTY);
      setError(null);
      setLoading(false);
      return;
    }
    // Someone new on this screen: start from their copy on the device, if any,
    // and show the app right away; the server's answer replaces it below.
    if (dataFor.current !== uid) {
      const cached = cachedSessionFor(uid);
      dataFor.current = cached ? uid : null;
      setData(cached ?? EMPTY);
      // Nothing on the device for them (a fresh sign-in): loading until the
      // server answers, so the gate doesn't take "no profile yet" for a new
      // account and flash the first onboarding step.
      setLoading(!cached);
    }
    try {
      const next = await loadSessionData(uid);
      if (mine !== seq.current) return;
      dataFor.current = uid;
      setData(next);
      setError(null);
      writeCache(SESSION_CACHE, { uid, data: next } satisfies CachedSession);
    } catch (e) {
      if (mine !== seq.current) return;
      // Kept: what was loaded (or cached) for this person; nothing is kept for anyone else.
      if (dataFor.current !== uid) {
        dataFor.current = null;
        setData(EMPTY);
      }
      setError(e instanceof Error ? e.message : String(e));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    void supabase.auth.getSession().then(async ({ data: got }) => {
      if (!active) return;
      const current = got.session ?? (await devSignIn());
      if (!active) return;
      setSession(current);
      await load(current?.user.id ?? null);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'SIGNED_OUT' && hold.current) {
        hold.current.out = true;
        return;
      }
      setSession(s);
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') void load(s?.user.id ?? null);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [load, devSignIn]);

  // Membership changes (partner joins, someone leaves) update live.
  const householdId = data.household?.id;
  useEffect(() => {
    if (!householdId) return;
    const channel = supabase
      .channel(`members:${householdId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'household_members', filter: `household_id=eq.${householdId}` },
        () => void load(userId))
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [householdId, userId, load]);

  const value = useMemo<SessionState>(() => {
    const { members } = data;
    const byId = new Map(members.map((m) => [m.user_id, m.profile]));
    const memberName = (id: string | null | undefined) => (id ? byId.get(id)?.first_name ?? '' : '');
    // Colour = meaning: you are always person-1, the first partner iris;
    // anyone after that keeps the colour they picked.
    const memberColor = (id: string | null | undefined) => {
      if (!id) return muted;
      if (id === userId) return me;
      if (id === members.find((m) => m.user_id !== userId)?.user_id) return partner;
      return byId.get(id)?.color ?? muted;
    };
    return {
      loading,
      leaving,
      session,
      userId,
      ...data,
      error,
      partners: members.filter((m) => m.user_id !== userId),
      refresh: () => load(userId),
      signOut: async ({ slide = false } = {}) => {
        // Bounded: offline, it must not keep the person signed in.
        if (beforeSignOut) await Promise.race([beforeSignOut().catch(() => undefined), wait(SIGN_OUT_GRACE_MS)]);
        // This device's copies of the household, and grocery changes not
        // sent yet: the next account here must not see or send them.
        const clear = () => {
          clearListQueues();
          clearHouseholdCache();
          clearLiveMemory();
        };
        const held = slide ? { out: false } : null;
        hold.current = held;
        let done = false;
        try {
          const { error: err } = await supabase.auth.signOut();
          done = !err;
        } finally {
          clear();
          if (held?.out) {
            setLeaving(true);
            await wait(LEAVE_MS);
            // Again: the screens were still up during the slide and may have saved something.
            clear();
            setSession(null);
            void load(null);
            setLeaving(false);
          }
          hold.current = null;
        }
        return held ? held.out : done;
      },
      saveLocale: async (locale: Locale) => {
        if (!userId) return;
        const { error: err } = await supabase.from('profiles').update({ locale }).eq('id', userId);
        if (!err) setData((d) => (d.profile?.id === userId ? { ...d, profile: { ...d.profile, locale } } : d));
      },
      memberName,
      memberColor,
      memberPerson: (id) => ({ id, name: memberName(id), color: memberColor(id) }),
    };
  }, [loading, leaving, session, userId, data, error, load, beforeSignOut, muted, me, partner]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
