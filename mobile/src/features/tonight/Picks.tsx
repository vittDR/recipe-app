// A deck for one: the recipes liked in it, to choose dinner from, and the
// sheet that plans the ones left over (@shared/lib/picks.ts).
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { todayIn, useBusy, useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { supabase } from '@platform/supabase';
import { addDays, dateFormats, isoWeekday } from '@shared/lib/dates.ts';
import { effortLevel } from '@shared/lib/deckOptions.ts';
import type { DeckData } from '@shared/lib/deckData.ts';
import { type OtherPick, picksOf, usePlanPicks } from '@shared/lib/picks.ts';
import { recipeTitle } from '@shared/lib/recipeText.ts';
import { cap } from '@shared/lib/text.ts';
import type { Recipe } from '@shared/lib/types.ts';
import { type DayMeal, DayPicker, useWeekdayNames } from '@/components/Choice.tsx';
import { Button, Chip, Icon, IconButton, List, Press, Screen, Sheet, SheetHeader, SheetSteps, T, Tag, toast, useOn } from '@/components/ui.tsx';
import { space, useTheme } from '@/theme/index.tsx';
import { RowThumb } from './PickRecipeSheet.tsx';
import { ExpandedRecipe } from './Swipe.tsx';

/** The calendar before its dinners have loaded. */
const NO_MEALS = new Map<string, DayMeal>();

/** "20 min · Easy". */
function useFactsLine() {
  const { t } = useI18n();
  const levels = { 1: t('recipe.easy'), 2: t('recipe.medium'), 3: t('recipe.hard') } as const;
  return (r: Pick<Recipe, 'total_min' | 'difficulty'>) => {
    const effort = effortLevel(r.difficulty);
    return [r.total_min && t('tonight.minutes', { n: r.total_min }), effort && levels[effort]].filter(Boolean).join(' · ');
  };
}

/** A round radio: the accent disc and its check fade in. */
function Radio({ on }: { on: boolean }) {
  const { c } = useTheme();
  const p = useOn(on);
  const fill = useAnimatedStyle(() => ({ opacity: p.get(), transform: [{ scale: 0.6 + 0.4 * p.get() }] }));
  return (
    <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: on ? c.accent : c['line-strong'], alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={[{ width: 24, height: 24, borderRadius: 12, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }, fill]}>
        <Icon name="check" size={14} strokeWidth={3} color={c['on-accent']} />
      </Animated.View>
    </View>
  );
}

function PickRow({ recipe, must, on, onSelect, onOpen }: {
  recipe: Recipe; must: boolean; on: boolean; onSelect: () => void; onOpen: () => void;
}) {
  const { t, locale } = useI18n();
  const { c } = useTheme();
  const facts = useFactsLine();
  const p = useOn(on);
  const fill = useAnimatedStyle(() => ({ opacity: p.get() }));
  const title = recipeTitle(recipe, locale);
  return (
    <View>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: c['accent-soft'] }, fill]} />
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: space(5) }}>
        {/* The photo opens the recipe; the rest of the row selects it. */}
        <Press onPress={onOpen} accessibilityRole="link" accessibilityLabel={`${t('match.viewRecipe')}, ${title}`}>
          <RowThumb recipe={recipe} size={64} />
        </Press>
        <Press onPress={onSelect} accessibilityRole="radio" accessibilityState={{ checked: on }}
          accessibilityLabel={[title, must && t('swipe.must'), facts(recipe)].filter(Boolean).join(', ')}
          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space(4), minHeight: 88, paddingVertical: space(4), paddingLeft: space(5), paddingRight: space(5) }}>
          <View style={{ flex: 1, gap: space(1) }}>
            <T v="headline" numberOfLines={2}>{title}</T>
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space(3) }}>
              <T v="callout" color="muted">{facts(recipe)}</T>
              {must && <Tag tone="warning" icon="star">{t('swipe.must')}</Tag>}
            </View>
          </View>
          <Radio on={on} />
        </Press>
      </View>
    </View>
  );
}

/**
 * "Your 4 picks · Which one tonight?", the best one selected. Before the last
 * card (`onKeep`), it can be folded away to keep swiping; after it, closing
 * leaves the choice for later (Ce soir says the picks are ready).
 */
export function PicksView({ data, saved, onKeep, onClose, onPicked }: {
  data: DeckData;
  /** Resolves once the swipes under way are saved: dinner is chosen among saved likes. */
  saved: () => Promise<void>;
  onKeep?: () => void;
  onClose: () => void;
  /** Dinner is chosen and saved: the deck is decided once reloaded. */
  onPicked: () => Promise<void>;
}) {
  const { t, tn, locale } = useI18n();
  const { household } = useSession();
  const router = useRouter();
  const save = useSave();
  const { busy, run } = useBusy();
  const picks = picksOf(data);
  const [chosen, setChosen] = useState<string | null>(null);
  const selected = picks.find((x) => x.recipe_id === chosen) ?? picks[0];
  const date = data.deck.for_date;
  const today = todayIn(household!.timezone);
  const { weekday } = dateFormats(locale);
  const when = date === today ? 'tonight' : date === addDays(today, 1) ? 'tomorrow' : 'other';
  const question = when === 'tonight' ? t('picks.which') : when === 'tomorrow' ? t('picks.whichTomorrow') : t('picks.whichOn', { day: weekday(date) });
  const have = when === 'tonight' ? t('picks.have') : when === 'tomorrow' ? t('picks.haveTomorrow') : t('picks.haveOn', { day: weekday(date) });

  const pick = () => run(async () => {
    if (!selected) return;
    await saved();
    if (await save(supabase.rpc('pick_dinner', { p_deck: data.deck.id, p_recipe: selected.recipe_id }))) await onPicked();
  });

  return (
    <Screen tabs right={<IconButton name="x" filled label={t('app.close')} onPress={onClose} />}
      title={tn('picks.title', picks.length)} subtitle={question}
      floating={(
        <View style={{ gap: space(2) }}>
          <Button block disabled={busy || !selected} onPress={() => void pick()}>{have}</Button>
          {onKeep && <Button block variant="text" disabled={busy} onPress={onKeep}>{t('picks.keep')}</Button>}
        </View>
      )}>
      <View accessibilityRole="radiogroup" accessibilityLabel={question} style={{ marginTop: space(6) }}>
        <List>
          {picks.map((x) => (
            <PickRow key={x.recipe_id} recipe={x.recipe} must={x.verdict === 'must'} on={x.recipe_id === selected?.recipe_id}
              onSelect={() => setChosen(x.recipe_id)} onOpen={() => router.push(`/recipes/${x.recipe_id}`)} />
          ))}
        </List>
      </View>
    </Screen>
  );
}

/**
 * "Plan your other picks": a day for each one wanted, saved together. The day
 * grid is the sheet's second step. A dish opens its recipe over the sheet, so
 * the days chosen so far are still there after reading it.
 */
export function PlanPicksSheet({ open, onClose, picks, onPlanned }: {
  open: boolean; onClose: () => void; picks: OtherPick[]; onPlanned: () => Promise<void>;
}) {
  const { t, tn, locale } = useI18n();
  const facts = useFactsLine();
  const plan = usePlanPicks(open, toast);
  const [dayFor, setDayFor] = useState<OtherPick | null>(null);
  // The recipe being read, kept while its page slides away.
  const [recipe, setRecipe] = useState<OtherPick | null>(null);
  const [reading, setReading] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setDayFor(null);
      setReading(false);
      plan.clear();
    }
  }
  const weekdays = useWeekdayNames();
  const short = (d: string) => cap(`${weekdays[isoWeekday(d) - 1]} ${Number(d.slice(8))}`);
  const title = tn('picks.planOthers', picks.length);
  const save = async () => {
    const ok = await plan.save();
    if (ok) onClose();
    await onPlanned();
  };
  return (
    <Sheet open={open} onClose={onClose} label={title}>
      <SheetSteps step={dayFor ? 'day' : 'list'} depth={dayFor ? 1 : 0}>
      {dayFor ? (
        <>
          <SheetHeader title={t('picks.chooseDay')} subtitle={recipeTitle(dayFor.recipe, locale)} onBack={() => setDayFor(null)} />
          <DayPicker today={plan.today} meals={plan.meals ?? NO_MEALS} busy={!plan.meals} initial={plan.days.get(dayFor.recipe_id)} note={plan.replaces}
            action={(d) => (d ? t('recipe.planOn', { day: plan.dayNum(d) }) : t('picks.chooseDay'))}
            onPick={(d) => {
              plan.setDay(dayFor.recipe_id, d);
              setDayFor(null);
            }} />
          {plan.days.has(dayFor.recipe_id) && (
            <Button block variant="text" onPress={() => {
              plan.noDay(dayFor.recipe_id);
              setDayFor(null);
            }}>{t('picks.noDay')}</Button>
          )}
        </>
      ) : (
        <View style={{ gap: space(5) }}>
          <SheetHeader title={title} subtitle={t('picks.planHint')} />
          <List>
            {picks.map((x) => {
              const day = plan.days.get(x.recipe_id);
              const name = recipeTitle(x.recipe, locale);
              return (
                <View key={x.recipe_id} style={{ flexDirection: 'row', alignItems: 'center', gap: space(4), padding: space(5) }}>
                  <Press accessibilityRole="link" accessibilityLabel={`${t('match.viewRecipe')}, ${name}`}
                    onPress={() => {
                      setRecipe(x);
                      setReading(true);
                    }}
                    style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space(4) }}>
                    <RowThumb recipe={x.recipe} size={56} />
                    <View style={{ flex: 1 }}>
                      <T v="headline" numberOfLines={2}>{name}</T>
                      <T v="callout" color="muted">{facts(x.recipe)}</T>
                    </View>
                  </Press>
                  <Chip variant={day ? 'suggested' : 'dashed'} onPress={() => setDayFor(x)}>{day ? short(day) : t('picks.addDay')}</Chip>
                </View>
              );
            })}
          </List>
          <Button block disabled={!plan.days.size || plan.saving} onPress={() => void save()}>{plan.planLabel}</Button>
        </View>
      )}
      </SheetSteps>
      {recipe && <ExpandedRecipe open={reading} onClose={() => setReading(false)} id={recipe.recipe_id} preview={recipe.recipe} />}
    </Sheet>
  );
}
