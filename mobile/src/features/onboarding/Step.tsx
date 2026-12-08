// The frame of an onboarding screen (the web app's screens/onboarding/Step.tsx):
// back, the progress bar and "Passer" in the top bar, a question as the
// title, one optional subtitle, and one terracotta button pinned at the bottom.
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View, type StyleProp, type ViewStyle } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useI18n } from '@platform/i18n';
import { Button, IconButton, Press, T } from '@/components/ui.tsx';
import { space, touch, useTheme } from '@/theme/index.tsx';

export type StepBack = boolean | Href | (() => void);

/** "Passer" in the top bar (also the quiz's "Terminer"). */
export function SkipButton({ onPress, label }: { onPress: () => void; label?: string }) {
  const { t } = useI18n();
  return (
    <Press onPress={onPress} hitSlop={8} style={{ minHeight: touch, justifyContent: 'center', paddingHorizontal: space(2) }}>
      <T v="callout" color="ink-2" weight="500" style={{ fontSize: 16 }}>{label ?? t('ob.skip')}</T>
    </Press>
  );
}

/** The progress segments; `fill` fills the current one part way (the taste quiz, card by card). */
export function Progress({ index, count, fill }: { index: number; count: number; fill?: number }) {
  const { c } = useTheme();
  const { t } = useI18n();
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={t('ob.progress', { n: index + 1, total: count })}
      accessibilityValue={{ min: 1, max: count, now: index + 1 }}
      style={{ flex: 1, flexDirection: 'row', gap: space(1), alignItems: 'center' }}>
      {Array.from({ length: count }, (_, i) => {
        const on = i < index || (i === index && fill == null);
        return (
          <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: on ? c.accent : c.line, overflow: 'hidden' }}>
            {i === index && fill != null && <View style={{ width: `${Math.round(fill * 100)}%`, height: '100%', backgroundColor: c.accent }} />}
          </View>
        );
      })}
    </View>
  );
}

/** Back, the progress segments and an action on the right ("Passer"). */
export function StepBar({ back = true, progress, right }: {
  back?: StepBack;
  progress?: { index: number; count: number; fill?: number };
  right?: ReactNode;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const goBack = () => {
    if (typeof back === 'function') back();
    else if (typeof back === 'string' || typeof back === 'object') router.dismissTo(back as Href);
    else if (router.canGoBack()) router.back();
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(4), minHeight: touch, marginHorizontal: -space(2) }}>
      {back ? <IconButton name="back" filled label={t('app.back')} onPress={goBack} /> : <View style={{ width: 44 }} />}
      {progress ? <Progress {...progress} /> : <View style={{ flex: 1 }} />}
      {right ?? (progress ? <View style={{ width: 44 }} /> : null)}
    </View>
  );
}

/** The pinned bottom of a screen: the one primary button, and what goes under it. */
export function StepFooter({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return <View style={{ paddingHorizontal: space(7), paddingTop: space(4), paddingBottom: insets.bottom + space(5), gap: space(2) }}>{children}</View>;
}

export function Step({ title, subtitle, overline, progress, back = true, onSkip, action, footer, children, contentStyle }: {
  title: ReactNode;
  subtitle?: ReactNode;
  overline?: ReactNode;
  /** Which segment is current (0-based) out of how many; none on account and household screens. */
  progress?: { index: number; count: number };
  /** true: go back in history; an href: go there; a function: call it; false: no back button. */
  back?: StepBack;
  /** Shows "Passer" in the top bar. */
  onSkip?: () => void;
  /** The bottom button: "Continuer" unless given a label. */
  action?: { label?: string; onPress: () => void; disabled?: boolean; icon?: Parameters<typeof Button>[0]['icon'] };
  /** Under the bottom button (a text link, a disclaimer). */
  footer?: ReactNode;
  children?: ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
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
        <View style={{ marginTop: space(7) }}>{children}</View>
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
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>{children}</View>;
}

/** An error line under a form. */
export function ErrorText({ children }: { children: ReactNode }) {
  return <T v="callout" color="danger" accessibilityRole="text">{children}</T>;
}
