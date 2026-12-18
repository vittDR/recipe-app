// Toasts and confirmation sheets, called from anywhere: toast('Saved'), await
// confirmSheet('Leave?', { confirmLabel }). Their hosts sit once in the root
// layout.

import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useI18n } from '@platform/i18n';
import { radius, space, type, useTheme } from '@/theme/index.tsx';

interface ToastOptions {
  /** A button in the toast, e.g. Undo or Retry; tapping it closes the toast. */
  action?: { label: string; onClick: () => void };
  /** How long it stays, in ms. */
  duration?: number;
}

interface Host {
  show: (msg: string, opts: ToastOptions) => void;
  hide: (msg: string) => void;
  /** The toast it shows now, to hand over when it goes. */
  showing: () => { msg: string; opts: ToastOptions } | null;
}

/**
 * The hosts mounted, the root one first. A toast goes to the last one: a
 * screen presented as a native modal (which covers the root's host) mounts its
 * own. When that one goes, a toast it was showing moves to the one below, so
 * "Sent" called just before the modal closes still shows.
 */
const hosts: Host[] = [];
const top = () => hosts[hosts.length - 1];

/** Shows a short confirmation at the top of the screen. */
export function toast(msg: string, opts: ToastOptions = {}) {
  top()?.show(msg, opts);
}

/** Hides the toast showing now, if its message is `msg`. */
export function dismissToast(msg: string) {
  top()?.hide(msg);
}

/**
 * `offset`: space taken at the top (the server banner, a modal's header), so
 * a toast shows below it. Mounted once in the root layout, and again in a
 * screen presented as a native modal.
 */
export function ToastHost({ offset = 0 }: { offset?: number }) {
  const { c, shadow } = useTheme();
  const insets = useSafeAreaInsets();
  const [current, setCurrent] = useState<{ msg: string; opts: ToastOptions } | null>(null);
  const anim = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** The message showing now, for dismissToast (read outside a state updater, which must stay pure). */
  const shown = useRef<string | null>(null);
  const shownOpts = useRef<ToastOptions>({});

  useEffect(() => {
    const leave = () => Animated.timing(anim, { toValue: 0, duration: 200, useNativeDriver: true })
      .start(({ finished }) => {
        if (!finished) return;
        shown.current = null;
        setCurrent(null);
      });
    const show = (msg: string, opts: ToastOptions) => {
      shown.current = msg;
      shownOpts.current = opts;
      setCurrent({ msg, opts });
      anim.setValue(0);
      Animated.spring(anim, { toValue: 1, useNativeDriver: true, friction: 7, tension: 90 }).start();
      clearTimeout(timer.current);
      timer.current = setTimeout(leave, opts.duration ?? (opts.action ? 5000 : 2400));
    };
    const host: Host = {
      show,
      hide: (msg) => {
        if (shown.current === msg) leave();
      },
      showing: () => (shown.current ? { msg: shown.current, opts: shownOpts.current } : null),
    };
    hosts.push(host);
    return () => {
      clearTimeout(timer.current);
      const i = hosts.indexOf(host);
      if (i >= 0) hosts.splice(i, 1);
      const handOver = host.showing();
      if (handOver && i === hosts.length) top()?.show(handOver.msg, handOver.opts);
    };
  }, [anim]);

  if (!current) return null;
  const { msg, opts } = current;
  return (
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { alignItems: 'center' }]}>
      <Animated.View
        accessibilityLiveRegion="polite"
        accessibilityRole="alert"
        style={{
          marginTop: insets.top + space(4) + offset,
          maxWidth: '92%',
          flexDirection: 'row',
          alignItems: 'center',
          gap: space(4),
          paddingVertical: space(4),
          paddingHorizontal: space(7),
          borderRadius: radius.full,
          backgroundColor: c.ink,
          boxShadow: shadow.raised,
          opacity: anim,
          transform: [
            { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-16, 0] }) },
            { scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) },
          ],
        }}>
        <Text style={[type.callout, { color: c.surface, fontWeight: '600', flexShrink: 1 }]}>{msg}</Text>
        {opts.action && (
          <Pressable hitSlop={10} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })} onPress={() => {
            shown.current = null;
            setCurrent(null);
            opts.action!.onClick();
          }}>
            <Text style={[type.callout, { color: c['accent-dash'], fontWeight: '700' }]}>{opts.action.label}</Text>
          </Pressable>
        )}
      </Animated.View>
    </View>
  );
}

interface ConfirmOptions {
  /** The button that goes ahead, e.g. "Leave". */
  confirmLabel: string;
  /** A line under the question. */
  detail?: string;
  /** A link under the line (terms, a page to read first), opened in the in-app browser. */
  link?: { label: string; url: string };
  /** The button that doesn't, when "Cancel" doesn't say it, e.g. "Keep this product". */
  cancelLabel?: string;
}

let confirmImpl: ((question: string, opts: ConfirmOptions) => Promise<boolean>) | null = null;

/**
 * Asks before something that can't be undone (things that can be undone get
 * an Undo toast instead). Resolves true when the person goes ahead.
 */
export function confirmSheet(question: string, opts: ConfirmOptions): Promise<boolean> {
  return confirmImpl ? confirmImpl(question, opts) : Promise.resolve(false);
}

/** Registers the confirmation sheet; `render` draws it (ui.tsx's Sheet, kept there to avoid a cycle). */
export function useConfirmHost() {
  const { t } = useI18n();
  const [current, setCurrent] = useState<{ question: string; opts: ConfirmOptions; resolve: (ok: boolean) => void } | null>(null);
  /** The question waiting for an answer: a new one replaces it, which answers it "no". */
  const pending = useRef<((ok: boolean) => void) | null>(null);
  useEffect(() => {
    confirmImpl = (question, opts) => new Promise((resolve) => {
      pending.current?.(false);
      pending.current = resolve;
      setCurrent({ question, opts, resolve });
    });
    return () => {
      confirmImpl = null;
      pending.current?.(false);
      pending.current = null;
    };
  }, []);
  const answer = (ok: boolean) => {
    current?.resolve(ok);
    if (pending.current === current?.resolve) pending.current = null;
    setCurrent(null);
  };
  return { current, answer, cancelLabel: t('app.cancel') };
}
