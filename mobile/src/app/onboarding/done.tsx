// 12 Done: onboarding is over; "Lancer mon premier deck" opens Ce soir (a
// joiner whose partner already launched a deck lands on that deck's state there).
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { supabase } from '@platform/supabase';
import { DONE_FAN } from '@web/lib/onboardingArt.ts';
import { DIETS, type Diet } from '@web/lib/types.ts';
import { Button, T } from '@/components/ui.tsx';
import { Fan } from '@/features/onboarding/Fan.tsx';
import { finishOnboarding } from '@/features/onboarding/setup.ts';
import { StepFooter } from '@/features/onboarding/Step.tsx';
import { space, useTheme, type Colors } from '@/theme/index.tsx';

/** Confetti over the fan: left and top in % of the screen. */
const CONFETTI: { l: number; t: number; c: keyof Colors; w: number; h: number; r: number }[] = [
  { l: 6, t: 10, c: 'accent', w: 9, h: 15, r: 20 },
  { l: 22, t: 4, c: 'star', w: 7, h: 7, r: 0 },
  { l: 48, t: 2, c: 'sage', w: 8, h: 8, r: 0 },
  { l: 70, t: 4, c: 'iris', w: 6, h: 6, r: 0 },
  { l: 86, t: 5, c: 'line-strong', w: 8, h: 8, r: 0 },
  { l: 92, t: 14, c: 'sage', w: 9, h: 14, r: 30 },
  { l: 4, t: 30, c: 'star', w: 7, h: 12, r: 15 },
  { l: 96, t: 28, c: 'accent', w: 9, h: 9, r: 40 },
];

export default function DoneStep() {
  const { t } = useI18n();
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { userId, refresh } = useSession();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [diet, setDiet] = useState<Diet>('everything');
  useEffect(() => {
    void supabase.from('taste_rules').select('value').eq('user_id', userId!).eq('kind', 'diet').maybeSingle()
      .then(({ data }) => { if (data && DIETS.includes(data.value as Diet)) setDiet(data.value as Diet); });
  }, [userId]);

  const start = async () => {
    setBusy(true);
    await finishOnboarding(userId!);
    await refresh();
    router.replace('/');
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      <View accessible={false} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} pointerEvents="none">
        {CONFETTI.map((p, i) => (
          <View key={i} style={{
            position: 'absolute', left: `${p.l}%`, top: `${p.t}%`, width: p.w, height: p.h, borderRadius: 2,
            backgroundColor: c[p.c], transform: [{ rotate: `${p.r}deg` }],
          }} />
        ))}
      </View>
      <View style={{ flex: 1, justifyContent: 'center', paddingTop: insets.top + space(8), paddingHorizontal: space(7) }}>
        <Fan art={DONE_FAN[diet]} />
        <T v="title-l" center accessibilityRole="header" style={{ marginBottom: space(3) }}>{t('ob.done.title')}</T>
        <T color="ink-2" center>{t('ob.done.subtitle')}</T>
      </View>
      <StepFooter>
        <Button block disabled={busy} onPress={() => void start()}>{t('ob.done.start')}</Button>
      </StepFooter>
    </View>
  );
}
