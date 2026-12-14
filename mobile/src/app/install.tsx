// 02 Install (the web build only; the web app's screens/onboarding/Install.tsx):
// add the app to the Home Screen before creating the account (on iOS the Home
// Screen app doesn't share Safari's storage, so a session made in Safari would
// be lost). One variant per browser (web/src/lib/install.ts); a pointer "Here"
// bobs at the edge of the page, next to the browser's own button to tap.
// "Continue in the browser" skips it. ?v= previews a variant on any device.
import { useEffect } from 'react';
import { Platform, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useI18n, type MessageKey } from '@platform/i18n';
import { Icon, type IconName } from '@/components/Icon.tsx';
import { Button, Card, T, toast } from '@/components/ui.tsx';
import { INSTALL_VARIANTS, installVariant, type InstallVariant } from '@/lib/install.ts';
import { radius, space, useTheme } from '@/theme/index.tsx';

const ICON = require('../../assets/icon.png');

const STEPS: Record<Exclude<InstallVariant, 'other'>, { before: MessageKey; icon?: IconName; label?: MessageKey; after?: MessageKey }[]> = {
  safari26: [
    { before: 'ob.install.tap', icon: 'lines', after: 'ob.install.inAddress' },
    { before: 'ob.install.then', icon: 'share', label: 'ob.install.share' },
    { before: 'ob.install.then', icon: 'more', label: 'ob.install.more' },
    { before: 'ob.install.and', icon: 'squarePlus', label: 'ob.install.onHomeScreen' },
  ],
  safari18: [
    { before: 'ob.install.tap', icon: 'share', after: 'ob.install.atBottom' },
    { before: 'ob.install.then', icon: 'squarePlus', label: 'ob.install.onHomeScreen' },
    { before: 'ob.install.andAdd' },
  ],
  chrome: [
    { before: 'ob.install.tap', icon: 'share', after: 'ob.install.topLeft' },
    { before: 'ob.install.then', icon: 'squarePlus', label: 'ob.install.addToHomeScreen' },
    { before: 'ob.install.andAddPlain' },
  ],
};

/** One instruction: words, then the button it names (icon and label) as a little key. */
function Instruction({ n, before, keyIcon, keyLabel, after }: { n: number; before: string; keyIcon?: IconName; keyLabel?: string; after?: string }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: space(3), rowGap: space(2) }}>
      <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: c.ink, alignItems: 'center', justifyContent: 'center' }}>
        <T v="footnote" weight="700" color={c.paper}>{n}</T>
      </View>
      <T v="callout">{before}</T>
      {(keyIcon || keyLabel) && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2), paddingVertical: 4, paddingHorizontal: 8, borderRadius: 8, backgroundColor: c.sunken }}>
          {keyIcon && <Icon name={keyIcon} size={16} color={c.ink} />}
          {keyLabel && <T v="footnote" weight="700">{keyLabel}</T>}
        </View>
      )}
      {after && <T v="callout">{after}</T>}
    </View>
  );
}

/** "Here", bobbing next to the browser's own button: Safari's bar is under the page, Chrome's above it. */
function Pointer({ variant }: { variant: Exclude<InstallVariant, 'other'> }) {
  const { t } = useI18n();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const still = useReducedMotion();
  const y = useSharedValue(0);
  useEffect(() => {
    if (!still) y.value = withRepeat(withTiming(-5, { duration: 600, easing: Easing.inOut(Easing.ease) }), -1, true);
  }, [still, y]);
  const bob = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const below = variant !== 'chrome';
  // Where the button is: the page menu at the start of Safari 26's address field,
  // the share button mid-toolbar in Safari 18, at the left of Chrome's toolbar.
  const place = variant === 'safari26' ? { left: 100 } : variant === 'safari18' ? { left: '50%' as const } : { left: 30 };
  const arrow = { position: 'absolute' as const, left: '50%' as const, marginLeft: -5, borderWidth: 5, borderColor: 'transparent' };
  return (
    <Animated.View aria-hidden pointerEvents="none"
      style={[{ position: 'absolute', ...place, transform: [{ translateX: '-50%' }] },
        below ? { bottom: insets.bottom + 10 } : { top: 10 }]}>
      <Animated.View style={[{ paddingVertical: 4, paddingHorizontal: 8, borderRadius: 10, backgroundColor: c.accent }, bob]}>
        <T v="caption" weight="700" color={c['on-accent']}>{t('ob.install.here')}</T>
        <View style={[arrow, below ? { top: '100%', borderTopColor: c.accent } : { bottom: '100%', borderBottomColor: c.accent }]} />
      </Animated.View>
    </Animated.View>
  );
}

export default function Install() {
  const { t } = useI18n();
  const { c, shadow } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { v } = useLocalSearchParams<{ v?: string }>();
  const forced = INSTALL_VARIANTS.find((x) => x === v);
  const variant = forced ?? installVariant() ?? 'safari26';
  const icon = <Image source={ICON} style={{ width: 72, height: 72, borderRadius: 18, boxShadow: shadow.raised }} accessible={false} />;
  const page = { flex: 1, backgroundColor: c.paper, alignItems: 'center' as const, paddingTop: insets.top + space(8), paddingBottom: insets.bottom + space(6), paddingHorizontal: space(6) };

  if (variant === 'other') {
    // This app's own address, so Safari opens the same app.
    const host = Platform.OS === 'web' ? window.location.host : '';
    const url = `https://${host}`;
    const copy = () => Clipboard.setStringAsync(url).then(() => toast(t('ob.install.copied')), () => undefined);
    return (
      <View style={page}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(4), marginBottom: space(6) }} aria-hidden>
          {icon}
          <Icon name="chevron" size={18} color={c.muted} />
          <View style={{ width: 72, height: 72, borderRadius: 18, alignItems: 'center', justifyContent: 'center', boxShadow: shadow.raised,
            backgroundImage: 'linear-gradient(180deg, #3fa9f5, #1a73e8)' }}>
            <Icon name="compass" size={40} strokeWidth={1.8} color="#fff" />
          </View>
        </View>
        <T v="title-l" center accessibilityRole="header" style={{ marginBottom: space(3) }}>{t('ob.install.openTitle')}</T>
        <T v="callout" color="muted" center style={{ maxWidth: 320, marginBottom: space(6) }}>{t('ob.install.openSubtitle')}</T>
        <Card style={{ width: '100%', flexDirection: 'row', alignItems: 'center', gap: space(3), paddingVertical: space(3), paddingRight: space(3) }}>
          <Icon name="link" size={16} color={c.muted} />
          <T v="callout" style={{ flex: 1 }} numberOfLines={1}>{host}</T>
          <Button small variant="secondary" icon="copy" onPress={() => void copy()}>{t('ob.install.copy')}</Button>
        </Card>
        <T v="footnote" color="muted" center style={{ marginTop: space(4), maxWidth: 300 }}>{t('ob.install.openHint')}</T>
        <View style={{ flex: 1 }} />
        {/* iOS 17+; some in-app browsers block it, hence the copy-link fallback above. */}
        <View style={{ width: '100%' }}>
          <Button block icon="compass" onPress={() => { window.location.href = `x-safari-${url}`; }}>{t('ob.install.openInSafari')}</Button>
        </View>
      </View>
    );
  }

  return (
    <View style={page}>
      <View style={{ marginBottom: space(6) }}>{icon}</View>
      <T v="title-l" center accessibilityRole="header" style={{ marginBottom: space(3) }}>{t('ob.install.title')}</T>
      <T v="callout" color="muted" center style={{ maxWidth: 320, marginBottom: space(6) }}>{t('ob.install.subtitle')}</T>
      <Card style={{ width: '100%', gap: space(4), marginBottom: space(4), borderRadius: radius.xl }}>
        {STEPS[variant].map((s, i) => (
          <Instruction key={i} n={i + 1} before={t(s.before)} keyIcon={s.icon} keyLabel={s.label && t(s.label)} after={s.after && t(s.after)} />
        ))}
      </Card>
      <View style={{ width: '100%' }}>
        <Button block variant="text" onPress={() => router.push('/signin')}>{t('ob.install.continueInBrowser')}</Button>
      </View>
      <Pointer variant={variant} />
    </View>
  );
}
