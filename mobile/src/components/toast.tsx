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

let showToastImpl: ((msg: string, opts: ToastOptions) => void) | null = null;
let hideToastImpl: ((msg: string) => void) | null = null;

/** Shows a short confirmation at the top of the screen. */
export function toast(msg: string, opts: ToastOptions = {}) {
  showToastImpl?.(msg, opts);
}

/** Hides the toast showing now, if its message is `msg`. */
export function dismissToast(msg: string) {
  hideToastImpl?.(msg);
}

/** `offset`: space taken at the top by the server banner, so a toast shows below it. */
export function ToastHost({ offset = 0 }: { offset?: number }) {
  const { c, shadow } = useTheme();
  const insets = useSafeAreaInsets();
  const [current, setCurrent] = useState<{ msg: string; opts: ToastOptions } | null>(null);
  const anim = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** The message showing now, for dismissToast (read outside a state updater, which must stay pure). */
  const shown = useRef<string | null>(null);

  useEffect(() => {
    const leave = () => Animated.timing(anim, { toValue: 0, duration: 200, useNativeDriver: true })
      .start(({ finished }) => {
        if (!finished) return;
        shown.current = null;
        setCurrent(null);
      });
    showToastImpl = (msg, opts) => {
      shown.current = msg;
      setCurrent({ msg, opts });
      anim.setValue(0);
      Animated.spring(anim, { toValue: 1, useNativeDriver: true, friction: 7, tension: 90 }).start();
      clearTimeout(timer.current);
      timer.current = setTimeout(leave, opts.duration ?? (opts.action ? 5000 : 2400));
    };
    hideToastImpl = (msg) => {
      if (shown.current === msg) leave();
    };
    return () => {
      showToastImpl = null;
      hideToastImpl = null;
      clearTimeout(timer.current);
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
