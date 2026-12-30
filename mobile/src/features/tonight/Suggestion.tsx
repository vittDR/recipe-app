// On Ce soir, over the evening's dish: another match suggested for it
// (@shared/lib/suggestions.ts). Mine waits for the others; someone else's asks
// for my answer. Both are iris: they're about the other person.
import { View } from 'react-native';
import { useI18n } from '@platform/i18n';
import { useBusy } from '@platform/hooks';
import { useSession } from '@platform/session';
import { recipeTitle } from '@shared/lib/recipeText.ts';
import type { SuggestedDish, useSuggestions } from '@shared/lib/suggestions.ts';
import { Avatar, Button, Card, Icon, Press, T } from '@/components/ui.tsx';
import { space, useTheme } from '@/theme/index.tsx';
import { useFactsLine } from './Picks.tsx';
import { RowThumb } from './PickRecipeSheet.tsx';

export function SuggestionCard({ suggestions: s, onOpenRecipe, onOther }: {
  suggestions: ReturnType<typeof useSuggestions> & { open: { suggestion: SuggestedDish; waiting: boolean } };
  onOpenRecipe: (recipeId: string) => void;
  /** Opens the matches, to suggest something else; absent when there is nothing else to suggest. */
  onOther?: () => void;
}) {
  const { t, locale } = useI18n();
  const { c } = useTheme();
  const { userId, memberName, memberColor } = useSession();
  const facts = useFactsLine();
  const { busy, run } = useBusy();
  const { suggestion, waiting } = s.open;
  const r = suggestion.recipe;
  if (!r) return null;
  const title = recipeTitle(r, locale);
  const mine = suggestion.suggested_by === userId;
  const by = memberName(suggestion.suggested_by);
  const send = (what: () => Promise<boolean>) => void run(async () => { await what(); });
  const text = (label: string) => <T v="callout" weight="600" color="iris-strong">{label}</T>;

  if (waiting) {
    return (
      <Card tone="iris" style={{ flexDirection: 'row', alignItems: 'center', gap: space(4) }}>
        <Press onPress={() => onOpenRecipe(r.id)} accessibilityRole="link" accessibilityLabel={`${t('match.viewRecipe')}, ${title}`}
          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space(4) }}>
          <RowThumb recipe={r} size={48} />
          <View style={{ flex: 1 }}>
            <T v="headline" numberOfLines={2}>{title}</T>
            <T v="callout" color="iris-strong">{t('matches.waiting', { name: s.waitingFor })}</T>
          </View>
        </Press>
        {mine && <Button small variant="text" disabled={busy} onPress={() => send(s.cancel)}>{text(t('matches.cancel'))}</Button>}
      </Card>
    );
  }
  return (
    <Card tone="iris" style={{ gap: space(5), padding: space(6) }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(4) }}>
        <Avatar name={by} color={memberColor(suggestion.suggested_by)} />
        <T v="headline" style={{ flex: 1 }}>{t('matches.suggests', { name: by })}</T>
      </View>
      <Press onPress={() => onOpenRecipe(r.id)} accessibilityRole="link" accessibilityLabel={`${t('match.viewRecipe')}, ${title}`}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space(4), padding: space(4), borderRadius: 16, backgroundColor: c.surface }}>
        <RowThumb recipe={r} size={56} />
        <View style={{ flex: 1 }}>
          <T v="headline" numberOfLines={2}>{title}</T>
          <T v="callout" color="muted">{facts(r)}</T>
        </View>
        <Icon name="chevron" size={18} color={c.faint} />
      </Press>
      <View style={{ gap: space(2) }}>
        <View style={{ flexDirection: 'row', gap: space(3) }}>
          <Button variant="secondary" disabled={busy} style={{ flex: 1, paddingHorizontal: space(3) }} onPress={() => send(() => s.answer(false))}>{t('matches.keep')}</Button>
          <Button variant="iris" disabled={busy} style={{ flex: 1, paddingHorizontal: space(3) }} onPress={() => send(() => s.answer(true))}>{t('matches.switch')}</Button>
        </View>
        {onOther && <Button block variant="text" disabled={busy} onPress={onOther}>{text(t('matches.somethingElse'))}</Button>}
      </View>
    </Card>
  );
}
