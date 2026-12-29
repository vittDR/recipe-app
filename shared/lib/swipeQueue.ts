// Swiping a deck, without the drawing (the app's features/tonight/Swipe.tsx
// draws it): the card order (a partner's must-haves first, the top card
// pinned), the card leaving, and the choices saved one at a time and in order,
// retried, with undo behind them. A failed save brings its card back. Also the
// thresholds the deck and the taste quiz share. Platform-free: the screens
// bring the gestures and the animation.
import { useEffect, useMemo, useRef, useState } from 'react';
import { wait } from '@logic/time.ts';
import { useSession } from '@platform/session';
import { supabase } from '@platform/supabase';
import { isLike } from './picksLogic.ts';
import type { DeckData } from './deckData.ts';
import type { DeckCard, Verdict } from './types.ts';
import { toggled } from './sets.ts';

/** Dragged this far (px) right or left: yes or pass. */
export const SWIPE_X = 100;
/** Dragged this far (px) up, and less than 60 across: a must-have. */
export const SWIPE_UP = 120;
/** How long a card takes to leave. */
export const LEAVE_MS = 300;
/** How long a must-have takes to lift, glow and fly up. */
export const FAV_MS = 780;
const SAVE_TIMEOUT_MS = 15_000;
const SAVE_RETRIES = 2;

/** How far a drag shows each stamp, 0..1. */
export function stampOpacity(drag: { dx: number; dy: number } | null | undefined) {
  if (!drag) return { yes: 0, pass: 0, must: 0 };
  return {
    yes: Math.max(0, Math.min(1, drag.dx / SWIPE_X)),
    pass: Math.max(0, Math.min(1, -drag.dx / SWIPE_X)),
    must: Math.abs(drag.dx) < 60 ? Math.max(0, Math.min(1, -drag.dy / SWIPE_UP)) : 0,
  };
}

/** Aborts a request that hangs, so a stalled connection fails fast and is retried. */
export function timeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  const ctrl = new AbortController();
  setTimeout(() => ctrl.abort(), ms);
  return ctrl.signal;
}

export interface Leaving { id: string; verdict: Verdict }

/**
 * A card flying off (leaving) or back in (returning), for the deck and the quiz.
 * The leave timers are cleared if the screen closes mid-flight.
 */
export function useCardFlight() {
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  // A card undo is bringing back, flying in from where it left (the way its verdict sent it).
  const [returning, setReturning] = useState<Leaving | null>(null);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const id of pending) clearTimeout(id);
    };
  }, []);
  /** Throws a card off the way its verdict sends it (a must-have lifts, glows and flies up), then `left`. */
  const send = (card: Leaving, left: () => void) => {
    setReturning(null);
    setLeaving(card);
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      setLeaving(null);
      left();
    }, card.verdict === 'must' ? FAV_MS : LEAVE_MS);
    timers.current.add(timer);
  };
  /** The returning card has landed (or is being dragged again). */
  const landed = () => setReturning(null);
  return { leaving, returning, setReturning, send, landed };
}

/**
 * Tasks run one after another, in order, each once the one before has settled
 * (a failed one doesn't stop the next). `idle` waits for all of them.
 */
export function useSerial() {
  const tail = useRef<Promise<unknown>>(Promise.resolve());
  return useMemo(() => ({
    run<T>(task: () => PromiseLike<T>): Promise<T> {
      const run = tail.current.then(task, task);
      tail.current = run.then(undefined, () => undefined);
      return run;
    },
    idle: () => tail.current.then(() => undefined),
  }), []);
}

export interface SwipeDeckOptions {
  /** The last card is saved: on to the match (or the wait). */
  onDone: () => Promise<void>;
  /** A save or an undo failed (its card is back): tell the person. */
  onError: () => void;
  /** A choice was made (a haptic, a vibration). */
  onDecide?: (verdict: Verdict) => void;
  /** Undo was pressed. */
  onUndo?: () => void;
  /** A card is swiped (it has left), or, null, back in the deck (undone, or its save failed). */
  onSwiped?: (recipeId: string, verdict: Verdict | null) => void;
  /** The queue the saves go through, for a screen that outlives this one; its own by default. */
  serial?: ReturnType<typeof useSerial>;
}

export function useSwipeDeck(data: DeckData, { onDone, onError, onDecide, onUndo, onSwiped, serial: shared }: SwipeDeckOptions) {
  const { userId } = useSession();
  const [swiped, setSwiped] = useState<Set<string>>(() => new Set(data.mySwipes.map((s) => s.recipe_id)));
  // Choices made on this screen, newest last: what undo takes back (and which way it comes back from).
  const [history, setHistory] = useState<Leaving[]>([]);
  const { leaving, returning, setReturning, send, landed } = useCardFlight();
  // The top card opened into its recipe page.
  const [expanded, setExpanded] = useState(false);
  const [undoing, setUndoing] = useState(false);
  // Saves that failed: their card is already back, so undo must not take back another.
  const failed = useRef(new Set<string>());
  // A partner's must-haves come first, in deck order.
  const ordered = useMemo(() => {
    const wanted = (x: DeckCard) => data.partnerMusts.has(x.recipe_id);
    return [...data.cards.filter(wanted), ...data.cards.filter((x) => !wanted(x))];
  }, [data.cards, data.partnerMusts]);
  // The card on top stays on top when a partner's must-have arrives mid-deck.
  const [pinned, setPinned] = useState<string | null>(null);
  let remaining = ordered.filter((x) => !swiped.has(x.recipe_id));
  const at = remaining.findIndex((x) => x.recipe_id === pinned);
  if (at > 0) remaining = [remaining[at], ...remaining.slice(0, at), ...remaining.slice(at + 1)];
  if ((remaining[0]?.recipe_id ?? null) !== pinned) setPinned(remaining[0]?.recipe_id ?? null);
  const total = data.cards.length;

  // Saves (and undos) run one at a time, in order: the server counts each member's
  // swipes to tell when they are done, and parallel inserts could each miss the other.
  const own = useSerial();
  const serial = shared ?? own;

  /** Saves a verdict in the background; on failure the card comes back. */
  const save = (recipeId: string, verdict: Verdict): Promise<void> => serial.run(async () => {
    try {
      for (let attempt = 0; ; attempt++) {
        const { error: err } = await supabase.from('swipes')
          .insert({ deck_id: data.deck.id, recipe_id: recipeId, user_id: userId, verdict })
          .abortSignal(timeoutSignal(SAVE_TIMEOUT_MS));
        // A duplicate means this card was already swiped (e.g. on another device).
        if (!err || err.code === '23505') return;
        if (attempt === SAVE_RETRIES) throw err;
        await wait(1000 * 2 ** attempt);
      }
    } catch {
      failed.current.add(recipeId);
      setSwiped((s) => toggled(s, recipeId, false));
      setHistory((h) => h.filter((x) => x.id !== recipeId));
      onSwiped?.(recipeId, null);
      onError();
    }
  });

  // While a card leaves, the one behind is already on top (it can be swiped at once).
  const stack = leaving ? remaining.filter((x) => x.recipe_id !== leaving.id) : remaining;
  const top = stack[0];
  const done = total - stack.length;

  /** Sends the top card off with a verdict. False when there is none to send (or one is still leaving). */
  const decide = (verdict: Verdict): boolean => {
    if (!top || leaving) return false;
    const id = top.recipe_id;
    setExpanded(false);
    onDecide?.(verdict);
    failed.current.delete(id);
    const saved = save(id, verdict);
    const last = remaining.length === 1;
    send({ id, verdict }, () => {
      setSwiped((s) => toggled(s, id, true));
      setHistory((h) => [...h, { id, verdict }]);
      // Unless its save has failed already, while it was leaving.
      if (!failed.current.has(id)) onSwiped?.(id, verdict);
      if (last) void saved.then(onDone);
    });
    return true;
  };

  /** Takes back the last choice: its card comes back at once, the server catches up behind. */
  const undo = async () => {
    const last = history.at(-1);
    if (!last || undoing || leaving) return;
    setUndoing(true);
    setPinned(last.id);
    setHistory((h) => h.slice(0, -1));
    setSwiped((s) => toggled(s, last.id, false));
    setReturning(last);
    onSwiped?.(last.id, null);
    onUndo?.();
    const { back, error } = await serial.run(async (): Promise<{ back: unknown; error: unknown }> => {
      if (failed.current.has(last.id)) return { back: last.id, error: null };
      const { data: back, error } = await supabase.rpc('undo_swipe', { p_deck: data.deck.id });
      return { back, error };
    }).catch((error: unknown) => ({ back: null, error }));
    setUndoing(false);
    if (error || !back) {
      setSwiped((s) => toggled(s, last.id, true));
      setHistory((h) => [...h, last]);
      setReturning(null);
      onSwiped?.(last.id, last.verdict);
      onError();
      return;
    }
    if (back !== last.id) {
      // The server took back a different choice (made on another device): show that one instead.
      setSwiped((s) => toggled(toggled(s, last.id, true), back as string, false));
      setHistory((h) => [...h.filter((x) => x.id !== back), last]);
      setReturning(null);
      onSwiped?.(last.id, last.verdict);
      onSwiped?.(back as string, null);
      setPinned(back as string);
    }
  };

  // The cards liked so far, on this screen or before it.
  const verdictOf = (id: string) => history.find((x) => x.id === id)?.verdict ?? data.mySwipes.find((s) => s.recipe_id === id)?.verdict;
  const likes = [...swiped].filter((id) => {
    const v = verdictOf(id);
    return !!v && isLike(v);
  }).length;

  const canUndo = history.length > 0 && !undoing && !leaving;

  return { remaining, stack, top, total, done, leaving, returning, landed, expanded, setExpanded, decide, undo, canUndo, likes };
}
