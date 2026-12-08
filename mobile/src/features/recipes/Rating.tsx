// The household's rating of a dish and its favourite heart (household_recipes,
// design/calendar/HANDOFF.md §4), as on the web (web/src/components/Rating.tsx).
// One rating per household and dish: the first person to rate it rates it for
// both, either can change it later (the last edit wins). The heart here and on
// the recipe screen are the same value.
import { useState } from 'react';
import { View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useSave } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { supabase } from '@platform/supabase';
import { recipeTitle } from '@web/lib/recipeText.ts';
import type { HouseholdRecipe, Recipe } from '@web/lib/types.ts';
import { Avatar, Button, Card, Icon, Press, RecipePhoto, Sheet, T } from '@/components/ui.tsx';
import { radius, space, useTheme } from '@/theme/index.tsx';

export const HOUSEHOLD_RECIPE = 'recipe_id, stars, rated_by, rated_at, favorite';

/** Saves the heart; the rating, if any, stays as it is. */
export async function saveFavorite(householdId: string, recipeId: string, favorite: boolean) {
  return supabase.from('household_recipes').upsert(
    { household_id: householdId, recipe_id: recipeId, favorite },
    { onConflict: 'household_id,recipe_id' },
  );
}

/** Five stars, read-only: star yellow when on, an outline when off. */
export function Stars({ value, size = 18 }: { value: number | null; size?: number }) {
  const { tn } = useI18n();
  const { c } = useTheme();
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={value ? tn('rating.star', value) : undefined}
      style={{ flexDirection: 'row', gap: 2 }}>
      {[1, 2, 3, 4, 5].map((n) => {
        const on = !!value && n <= value;
        return <Icon key={n} name="star" filled={on} size={size} strokeWidth={1.6} color={on ? c.star : c['line-strong']} />;
      })}
    </View>
  );
}

/** The round heart button: an outline when off, filled terracotta with a ring when on. `glass`: on a photo. */
export function HeartButton({ on, onChange, glass }: { on: boolean; onChange: (on: boolean) => void; glass?: boolean }) {
  const { t } = useI18n();
  const { c, shadow } = useTheme();
  const d = glass ? 38 : 48;
  return (
    <Press accessibilityLabel={on ? t('rating.removeFavorite') : t('rating.addFavorite')} accessibilityState={{ selected: on }}
      hitSlop={glass ? 3 : 0}
      onPress={() => {
        void Haptics.selectionAsync().catch(() => undefined);
        onChange(!on);
      }}
      style={{
        width: d, height: d, margin: glass ? 3 : 0, borderRadius: d / 2, alignItems: 'center', justifyContent: 'center',
        backgroundColor: glass ? c.surface : on ? c['accent-soft'] : c.surface,
        borderWidth: glass ? 0 : on ? 2 : 1.5,
        borderColor: on ? c.accent : c['line-strong'],
        boxShadow: glass ? shadow.card : undefined,
      }}>
      <Icon name="heart" filled={on} size={glass ? 20 : 24} color={on ? c.accent : glass ? c.ink : c.muted} />
    </Press>
  );
}

type RateRecipe = Pick<Recipe, 'id' | 'title' | 'language' | 'translations' | 'image_path' | 'tags'>;

/** How was it? Five stars with their label, the heart, and Save. */
export function RateSheet({ open, onClose, recipe, dateLabel, rating, initialStars }: {
  open: boolean;
  onClose: () => void;
  recipe: RateRecipe;
  /** "Tuesday, November 17": the evening it was eaten. */
  dateLabel?: string;
  rating: HouseholdRecipe | null;
  /** A star already tapped on the card that opened the sheet. */
  initialStars?: number | null;
}) {
  const { t } = useI18n();
  return (
    <Sheet open={open} onClose={onClose} label={t('rating.rate')}>
      {/* Mounted afresh each time it opens, so it starts from the household's rating. */}
      {open && <RateForm onClose={onClose} recipe={recipe} dateLabel={dateLabel} rating={rating} initialStars={initialStars} />}
    </Sheet>
  );
}

function RateForm({ onClose, recipe, dateLabel, rating, initialStars }: {
  onClose: () => void; recipe: RateRecipe; dateLabel?: string; rating: HouseholdRecipe | null; initialStars?: number | null;
}) {
  const { t, tn, list, locale } = useI18n();
  const { c } = useTheme();
  const { household, memberName, memberColor } = useSession();
  const save = useSave();
  const [stars, setStars] = useState<number | null>(initialStars ?? rating?.stars ?? null);
  const [favorite, setFavorite] = useState(rating?.favorite ?? false);
  const [saving, setSaving] = useState(false);
  const labels = list('rating.labels');
  const title = recipeTitle(recipe, locale);

  const submit = async () => {
    if (!stars) return;
    setSaving(true);
    const ok = await save(supabase.from('household_recipes').upsert(
      { household_id: household!.id, recipe_id: recipe.id, stars, favorite },
      { onConflict: 'household_id,recipe_id' },
    ));
    setSaving(false);
    if (ok) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      onClose();
    }
  };

  return (
    <View style={{ gap: space(5) }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(5) }}>
        <RecipePhoto recipe={recipe} thumb emojiSize={32} style={{ width: 64, height: 64, borderRadius: radius.md }} />
        <View style={{ flex: 1 }}>
          {dateLabel && <T v="label" color="muted">{dateLabel}</T>}
          <T v="title-s" accessibilityRole="header">{t('rating.question', { title })}</T>
        </View>
      </View>
      <Card style={{ alignItems: 'center', gap: space(3), paddingVertical: space(6) }}>
        <View accessibilityRole="radiogroup" accessibilityLabel={t('rating.question', { title })} style={{ flexDirection: 'row', gap: space(2) }}>
          {[1, 2, 3, 4, 5].map((n) => {
            const on = !!stars && n <= stars;
            return (
              <Press key={n} accessibilityRole="radio" accessibilityState={{ checked: stars === n }}
                accessibilityLabel={`${tn('rating.star', n)} · ${labels[n - 1]}`}
                onPress={() => {
                  void Haptics.selectionAsync().catch(() => undefined);
                  setStars(n);
                }}
                style={{ padding: space(1) }}>
                <Icon name="star" filled={on} size={40} strokeWidth={1.4} color={on ? c.star : c['line-strong']} />
              </Press>
            );
          })}
        </View>
        <T weight="700" color="star-text">{stars ? labels[stars - 1] : ' '}</T>
        {rating?.stars && rating.rated_by ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2) }}>
            <Avatar name={memberName(rating.rated_by)} color={memberColor(rating.rated_by)} size="sm" />
            <T v="callout" color="muted">{t('rating.ratedBy', { name: memberName(rating.rated_by) })}</T>
          </View>
        ) : null}
      </Card>
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space(4) }}>
        <View style={{ flex: 1 }}>
          <T v="headline">{t('rating.addFavorite')}</T>
          <T v="callout" color="muted">{t('rating.favoriteHint')}</T>
        </View>
        <HeartButton on={favorite} onChange={setFavorite} />
      </Card>
      <Button block disabled={!stars || saving} onPress={() => void submit()}>{t('rating.save')}</Button>
    </View>
  );
}
