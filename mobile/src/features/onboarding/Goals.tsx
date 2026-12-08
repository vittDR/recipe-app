// 08 Goals (the web app's screens/onboarding/Goals.tsx): per dinner, shared
// with the household. Calories and protein on by default; carbs, fat and fibre
// off, their slider shows once switched on. Off = no target (null). Also
// Us > Goals (`editing`), with servings while the calorie goal is off.
// "Not sure what you need?" opens MacroHelper's three pages inside this
// screen: back (the bar, Android's back) steps through them and returns here
// with the sliders as they were. Its estimate switches calories and protein on
// with its numbers and sets the aim; the changed cards flash, and a toast offers Undo.
import { useEffect, useState } from 'react';
import { BackHandler, TextInput, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { supabase } from '@platform/supabase';
import { initialMacros, MACRO_COLUMN, MACRO_ICONS, MACROS, type MacroState } from '@web/lib/goals.ts';
import type { Goal } from '@web/lib/types.ts';
import { Card, Icon, Press, Stepper, Switch, T, toast } from '@/components/ui.tsx';
import { radius, space, type, useTheme } from '@/theme/index.tsx';
import { MacroHelper } from './MacroHelper.tsx';
import { useSetup } from './setup.ts';
import { Slider } from './Slider.tsx';
import { ErrorText, Step } from './Step.tsx';

/**
 * The target, typed: tap the number to edit it. Saved when you leave the
 * field or press Done; kept within the slider's range, and an empty or
 * unreadable entry puts the previous value back.
 */
function MacroValue({ value, min, max, unit, label, onValue }: {
  value: number; min: number; max: number; unit: string; label: string; onValue: (v: number) => void;
}) {
  const { locale } = useI18n();
  const { c } = useTheme();
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? value.toLocaleString(locale);
  const commit = () => {
    if (draft === null) return;
    const n = Number.parseInt(draft.replace(/\D/g, ''), 10);
    if (Number.isFinite(n)) onValue(Math.min(max, Math.max(min, n)));
    setDraft(null);
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
      <TextInput value={shown} keyboardType="number-pad" returnKeyType="done" selectTextOnFocus accessibilityLabel={`${label} (${unit})`}
        onFocus={() => setDraft(String(value))} onChangeText={(v) => setDraft(v.replace(/\D/g, '').slice(0, 4))}
        onBlur={commit} onSubmitEditing={commit}
        style={[type['title-s'], { color: c.ink, padding: 0, textAlign: 'right', fontVariant: ['tabular-nums'] }]} />
      <T v="footnote" color="muted">{unit}</T>
    </View>
  );
}

function MacroCard({ macro, on, value, flash, onToggle, onValue }: {
  macro: (typeof MACROS)[number]; on: boolean; value: number; flash?: boolean; onToggle: (v: boolean) => void; onValue: (v: number) => void;
}) {
  const { t, locale } = useI18n();
  const { c } = useTheme();
  const label = t(macro.label);
  return (
    <Card style={[{ gap: space(3) }, flash ? { backgroundColor: c['accent-wash'] } : null]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
        <Icon name={MACRO_ICONS[macro.key]} size={18} color={on ? c['accent-text'] : c.muted} />
        <T v="headline" color={on ? 'ink' : 'ink-2'} style={{ flex: 1 }}>{label}</T>
        {on && <MacroValue value={value} min={macro.min} max={macro.max} unit={t(macro.unit)} label={label} onValue={onValue} />}
        <Switch checked={on} onChange={onToggle} label={label} />
      </View>
      {on && (
        <View>
          <Slider value={value} min={macro.min} max={macro.max} step={macro.step} onChange={onValue} label={label}
            valueText={`${value} ${t(macro.unit)}`} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <T v="footnote" color="muted">{macro.min.toLocaleString(locale)}</T>
            <T v="footnote" color="muted">{macro.max.toLocaleString(locale)}</T>
          </View>
        </View>
      )}
    </Card>
  );
}

export function GoalsScreen({ editing }: { editing?: boolean }) {
  const { t, locale } = useI18n();
  const { c } = useTheme();
  const { userId, goals, refresh } = useSession();
  const router = useRouter();
  const setup = useSetup('goals');
  const [state, setState] = useState<MacroState>(() => initialMacros(goals));
  const [servings, setServings] = useState(goals?.servings ?? 1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aim, setAim] = useState<Goal>(goals?.goal ?? 'maintain');
  const [flash, setFlash] = useState(false);
  const [helpPage, setHelpPage] = useState(0);

  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(false), 1600);
    return () => clearTimeout(timer);
  }, [flash]);

  // Android's back steps back through the helper's pages first.
  useEffect(() => {
    if (!helpPage) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setHelpPage((p) => p - 1);
      return true;
    });
    return () => sub.remove();
  }, [helpPage]);

  const save = async () => {
    setBusy(true);
    const row = Object.fromEntries(MACROS.map((m) => [MACRO_COLUMN[m.key], state[m.key].on ? state[m.key].value : null]));
    const { error: err } = await supabase.from('member_goals').upsert({
      user_id: userId, ...row, goal: aim, servings, updated_at: new Date().toISOString(),
    });
    if (err) {
      setError(t('app.error'));
      setBusy(false);
      return;
    }
    await refresh();
    setBusy(false);
    if (editing) router.back();
    else setup.next();
  };

  // While the helper is open, the swipe back would leave Goals: the bar's back steps through it instead.
  const gesture = <Stack.Screen options={{ gestureEnabled: helpPage === 0 }} />;

  if (helpPage) {
    return (
      <>
        {gesture}
        <MacroHelper page={helpPage} initialAim={aim} onNext={() => setHelpPage(helpPage + 1)} onBack={() => setHelpPage(helpPage - 1)}
          onUse={(est, newAim) => {
            const before = { state, aim };
            setState({ ...state, kcal: { on: true, value: est.kcal }, protein: { on: true, value: est.protein } });
            setAim(newAim);
            setFlash(true);
            setHelpPage(0);
            toast(t(est.floored ? 'macroHelp.appliedFloored' : 'macroHelp.applied', { kcal: est.kcal.toLocaleString(locale), protein: est.protein }), {
              action: { label: t('macroHelp.undo'), onClick: () => { setState(before.state); setAim(before.aim); } },
            });
          }} />
      </>
    );
  }

  return (
    <>
      {gesture}
      <Step back progress={editing ? undefined : setup} onSkip={editing ? undefined : setup.next}
        title={t('goals.title')}
        action={{ label: editing ? t('app.save') : undefined, onPress: () => void save(), disabled: busy }}>
        <View style={{ gap: space(3) }}>
          <Press onPress={() => setHelpPage(1)} accessibilityLabel={`${t('macroHelp.entryTitle')}, ${t('macroHelp.entryAction')}`}>
            <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space(4) }}>
              <View style={{ width: 40, height: 40, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: c['accent-soft'] }}>
                <Icon name="calculator" size={20} color={c['accent-text']} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <T weight="600">{t('macroHelp.entryTitle')}</T>
                <T v="footnote" color="muted">{t('macroHelp.entryMeta')}</T>
              </View>
              <T v="callout" color="accent-text" weight="600">{t('macroHelp.entryAction')}</T>
            </Card>
          </Press>
          {MACROS.map((m) => (
            <MacroCard key={m.key} macro={m} on={state[m.key].on} value={state[m.key].value} flash={flash && (m.key === 'kcal' || m.key === 'protein')}
              onToggle={(on) => setState({ ...state, [m.key]: { ...state[m.key], on } })}
              onValue={(value) => setState({ ...state, [m.key]: { ...state[m.key], value } })} />
          ))}
          {editing && !state.kcal.on && (
            <Stepper label={t('goals.servings')} unit={t('goals.servingsUnit')} value={servings} onChange={setServings} step={0.25} min={0.25} max={4} />
          )}
          {error && <ErrorText>{error}</ErrorText>}
        </View>
      </Step>
    </>
  );
}
