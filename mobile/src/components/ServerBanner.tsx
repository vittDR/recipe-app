// A banner at the top of every screen while the server is down
// (shared/lib/serverStatus.ts): what still works, and a retry. It drops in
// like a toast and stays until the server answers again, checking every
// little while on its own.

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { serverStatus } from '@shared/lib/serverStatus.ts';
import { useI18n } from '@platform/i18n';
import { supabase } from '@platform/supabase';
import { radius, space, type, useTheme } from '@/theme/index.tsx';
import { PRESSED } from './ui.tsx';

/** How often to ask again while it's down. */
const CHECK_MS = 15_000;

/** True while the server is down. */
export function useServerDown(): boolean {
  return useSyncExternalStore(serverStatus.subscribe, serverStatus.down, serverStatus.down);
}

/** One small request: its answer, through the watched client, tells serverStatus. */
function check(): Promise<unknown> {
  return Promise.resolve(supabase.from('profiles').select('id', { head: true }).limit(1)).catch(() => undefined);
}

/** `onHeight` gets the space it takes at the top (0 when hidden), so toasts sit below it. */
export function ServerBanner({ onHeight }: { onHeight: (h: number) => void }) {
  const { c, shadow } = useTheme();
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const down = useServerDown();
  const [shown, setShown] = useState(down);
  const [checking, setChecking] = useState(false);
  const anim = useRef(new Animated.Value(0)).current;
  // Shown from the moment it's down; hidden only once it has finished leaving.
  if (down && !shown) setShown(true);

  useEffect(() => {
    if (down) {
      Animated.spring(anim, { toValue: 1, useNativeDriver: true, friction: 7, tension: 90 }).start();
      const timer = setInterval(() => void check(), CHECK_MS);
      return () => clearInterval(timer);
    }
    Animated.timing(anim, { toValue: 0, duration: 200, useNativeDriver: true }).start(({ finished }) => {
      if (finished) setShown(false);
    });
  }, [down, anim]);

  useEffect(() => {
    if (!shown) onHeight(0);
  }, [shown, onHeight]);

  if (!shown) return null;
  const retry = async () => {
    setChecking(true);
    await check();
    setChecking(false);
  };
  return (
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { alignItems: 'center' }]}>
      <Animated.View
        accessibilityLiveRegion="polite"
        accessibilityRole="alert"
        onLayout={(e) => onHeight(e.nativeEvent.layout.height + space(4))}
        style={{
          marginTop: insets.top + space(4),
          maxWidth: '92%',
          flexDirection: 'row',
          alignItems: 'center',
          gap: space(4),
          paddingVertical: space(4),
          paddingHorizontal: space(7),
          borderRadius: radius.lg,
          backgroundColor: c.ink,
          boxShadow: shadow.raised,
          opacity: anim,
          transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-16, 0] }) }],
        }}>
        <Text style={[type.callout, { color: c.surface, fontWeight: '600', flexShrink: 1 }]}>{t('app.serverDown')}</Text>
        <Pressable
          hitSlop={10}
          disabled={checking}
          accessibilityRole="button"
          onPress={() => void retry()}
          style={({ pressed }) => [{ opacity: checking ? 0.5 : 1 }, pressed && PRESSED]}>
          <Text style={[type.callout, { color: c['accent-dash'], fontWeight: '700' }]}>{t('app.retry')}</Text>
        </Pressable>
      </Animated.View>
    </View>
  );
}
