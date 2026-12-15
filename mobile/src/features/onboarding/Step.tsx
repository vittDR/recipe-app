// The frame of an onboarding screen (the web app's screens/onboarding/Step.tsx):
// back, the progress bar and "Skip" in the top bar, a question as the
// title, one optional subtitle, and one terracotta button pinned at the bottom.
import { useEffect, useState, type ReactNode } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, ScrollView, View, type StyleProp, type ViewStyle } from 'react-native';
import { useNavigation, useRouter, type Href } from 'expo-router';
import { CommonActions } from 'expo-router/react-navigation';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useI18n } from '@platform/i18n';
import { Button, Icon, Items, Press, T } from '@/components/ui.tsx';
import { space, touch, useTheme } from '@/theme/index.tsx';

export type StepBack = boolean | Href | (() => void);

/** "Skip" in the top bar (also the quiz's "Terminer"). */
export function SkipButton({ onPress, label }: { onPress: () => void; label?: string }) {
  const { t } = useI18n();
  return (
    <Press onPress={onPress} hitSlop={8} style={{ minHeight: touch, justifyContent: 'center', paddingHorizontal: space(2) }}>
      <T v="callout" color="muted" weight="500" style={{ fontSize: 15 }}>{label ?? t('ob.skip')}</T>
    </Press>
  );
}

/** Where the bar stood on the screen before, so the next one grows from there. */
let shownFill = 0;

/**
 * One continuous bar from Profile to Notifications: filled to index / count
 * (Profile is 0, the last step full), growing from the previous step's fill
 * over 250ms ease-out (Reanimated skips it when the system reduces motion).
 */
export function Progress({ index, count }: { index: number; count: number }) {
  const { c } = useTheme();
  const { t } = useI18n();
  const target = count > 0 ? Math.min(1, Math.max(0, index / count)) : 0;
  const fill = useSharedValue(shownFill);
  useEffect(() => {
    shownFill = target;
    fill.set(withTiming(target, { duration: 250, easing: Easing.out(Easing.cubic) }));
  }, [fill, target]);
  const style = useAnimatedStyle(() => ({ width: `${fill.get() * 100}%` }));
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={t('ob.progress', { n: index + 1, total: count + 1 })}
      accessibilityValue={{ min: 0, max: count, now: index }}
      style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: c['line-strong'], overflow: 'hidden' }}>
      <Animated.View style={[{ height: '100%', borderRadius: 3, backgroundColor: c.accent }, style]} />
    </View>
  );
}

/**
 * Back to an earlier step with the backward slide. The step isn't always in
 * the history (the app reopened mid-onboarding, a step that replaced the one
 * before), and dismissTo would then replace this screen with it, sliding in
 * as if forward: so it goes in under this screen first, then this one pops.
 */
export function useBackTo() {
  const router = useRouter();
  const navigation = useNavigation();
  return (href: Href) => {
    const state = navigation.getState();
    const path = typeof href === 'string' ? href.split('?')[0].replace(/^\//, '') : null;
    const name = path === null ? undefined : [path, `${path}/index`].find((n) => state?.routeNames.includes(n));
    if (!state || !name || state.routes.some((r) => r.name === name)) return router.dismissTo(href);
    const routes = [...state.routes.slice(0, state.index), { key: `${name}-${Date.now()}`, name, params: {} }, state.routes[state.index]];
    navigation.dispatch(CommonActions.reset({ ...state, routes, index: routes.length - 1 }));
    // A frame later: in the same render the two read as a replace, which slides forward.
    requestAnimationFrame(() => navigation.goBack());
  };
}

/** Back (a 44px circle), the progress bar and an action on the right ("Skip"). */
export function StepBar({ back = true, progress, right }: {
  back?: StepBack;
  progress?: { index: number; count: number };
  right?: ReactNode;
}) {
  const { c, shadow } = useTheme();
  const { t } = useI18n();
  const router = useRouter();
  const backTo = useBackTo();
  const goBack = () => {
    if (typeof back === 'function') back();
    else if (typeof back === 'string' || typeof back === 'object') backTo(back as Href);
    else if (router.canGoBack()) router.back();
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(4), minHeight: 56 }}>
      {back ? (
        <Press onPress={goBack} accessibilityLabel={t('app.back')}
          style={{ width: touch, height: touch, borderRadius: touch / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface, boxShadow: shadow.card }}>
          <Icon name="back" size={22} color={c.ink} />
        </Press>
      ) : <View style={{ width: touch }} />}
      {progress ? <Progress {...progress} /> : <View style={{ flex: 1 }} />}
      {right ?? (progress ? <View style={{ width: touch }} /> : null)}
    </View>
  );
}

/** Whether the on-screen keyboard is up (from when it starts showing on iOS). */
export function useKeyboardShown() {
  const [shown, setShown] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', () => setShown(true));
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setShown(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  return shown;
}

/**
 * The pinned bottom of a screen: the one primary button, and what goes under
 * it. Over the keyboard it keeps clear of what scrolls under it: a hairline
 * above, and no room for the home indicator.
 */
export function StepFooter({ children }: { children: ReactNode }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardShown();
  return (
    <View style={{
      paddingHorizontal: space(7), paddingTop: space(4), paddingBottom: keyboard ? space(4) : insets.bottom + space(5), gap: space(2),
      backgroundColor: c.paper, borderTopWidth: keyboard ? 1 : 0, borderTopColor: c.line,
    }}>
      {children}
    </View>
  );
}

export function Step({ title, subtitle, overline, progress, back = true, onSkip, action, footer, children, contentStyle, fill }: {
  title: ReactNode;
  subtitle?: ReactNode;
  overline?: ReactNode;
  /** Where this step sits on the bar: index out of count (lib/setup.ts headerProgress); none outside the flow. */
  progress?: { index: number; count: number };
  /** true: go back in history; an href: go there; a function: call it; false: no back button. */
  back?: StepBack;
  /** Shows "Skip" in the top bar: only on steps that have a default. */
  onSkip?: () => void;
  /** The bottom button: "Continuer" unless given a label. */
  action?: { label?: string; onPress: () => void; disabled?: boolean; icon?: Parameters<typeof Button>[0]['icon'] };
  /** Under the bottom button (a text link, a disclaimer). */
  footer?: ReactNode;
  children?: ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
  /** The content takes the room left (with contentStyle flexGrow: 1), to centre something in it. */
  fill?: boolean;
}) {
  const { c } = useTheme();
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const pinned = action || footer;
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.paper }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled"
        contentContainerStyle={[{ paddingTop: insets.top + space(4), paddingHorizontal: space(7), paddingBottom: pinned ? space(7) : insets.bottom + space(7) }, contentStyle]}>
        <StepBar back={back} progress={progress} right={onSkip && <SkipButton onPress={onSkip} />} />
        {overline != null && (typeof overline === 'string'
          ? <T v="label" color="muted" style={{ marginTop: space(6) }}>{overline}</T> : overline)}
        {typeof title === 'string'
          ? <T v="title-m" accessibilityRole="header" style={{ marginTop: overline != null ? space(1) : space(6) }}>{title}</T>
          : title}
        {subtitle != null && (typeof subtitle === 'string'
          ? <T v="callout" color="muted" style={{ marginTop: space(2) }}>{subtitle}</T> : subtitle)}
        <View style={{ marginTop: space(7), flex: fill ? 1 : undefined }}>{children}</View>
      </ScrollView>
      {pinned && (
        <StepFooter>
          {action && (
            <Button block icon={action.icon} onPress={action.onPress} disabled={action.disabled}>
              {action.label ?? t('app.continue')}
            </Button>
          )}
          {footer}
        </StepFooter>
      )}
    </KeyboardAvoidingView>
  );
}

/** A labelled group inside a step ("Allergies", "Et aussi"). */
export function StepGroup({ label, children, style }: { label: string; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ gap: space(3) }, style]}>
      <T v="label" color="muted" accessibilityRole="header" style={{ marginHorizontal: space(1) }}>{label}</T>
      {children}
    </View>
  );
}

/** A row of chips that wraps. */
export function ChipRow({ children }: { children: ReactNode }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}><Items>{children}</Items></View>;
}

/** An error line under a form. */
export function ErrorText({ children }: { children: ReactNode }) {
  return <T v="callout" color="danger" accessibilityRole="text">{children}</T>;
}
