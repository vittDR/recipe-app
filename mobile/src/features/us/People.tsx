// The top of Us (the web app's components/People.tsx): your card, which opens
// your preferences, then a view-only card for each other member with their
// diet, no-eats and allergies in their own colour. Nothing on another
// member's card can be changed from here.
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useI18n } from '@platform/i18n';
import { joinedAgo, type Person } from '@web/lib/people.ts';
import { Avatar, Card, Icon, Press, T } from '@/components/ui.tsx';
import { radius, space, type, useTheme } from '@/theme/index.tsx';

export function YouCard({ person, favourites }: { person: Person; favourites: number }) {
  const { t, tn } = useI18n();
  const { c } = useTheme();
  const router = useRouter();
  const meta = [
    t('app.you'),
    person.diet && t(`tastes.diets.${person.diet}`),
    tn('us.favourites', favourites),
  ].filter(Boolean).join(' · ');
  return (
    <Press onPress={() => router.push('/us/preferences')} accessibilityRole="link" accessibilityLabel={`${person.name}, ${meta}`}>
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space(4) }}>
        <Avatar name={person.name} color={person.color} size="lg" />
        <View style={{ flex: 1 }}>
          <T v="headline">{person.name}</T>
          <T v="footnote" color="muted">{meta}</T>
        </View>
        <Icon name="chevron" size={18} color={c.faint} />
      </Card>
    </Press>
  );
}

export function MemberCard({ person }: { person: Person }) {
  const { t, locale } = useI18n();
  const { c } = useTheme();
  // Their colour's soft tint: iris for the first partner, else their own colour, light.
  const [bg, fg] = person.color === c.iris ? [c['iris-soft'], c['iris-strong']] : [`${person.color}24`, person.color];
  return (
    <Card style={{ gap: space(4) }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(4) }}>
        <Avatar name={person.name} color={person.color} size="lg" />
        <View style={{ flex: 1 }}>
          <T v="headline">{person.name}</T>
          <T v="footnote" color="muted">{t('us.joined', { when: joinedAgo(person.joinedAt, locale) })}</T>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(1), alignSelf: 'flex-start', marginTop: space(1) }}>
          <Icon name="lock" size={14} color={c.muted} />
          <T v="footnote" color="muted">{t('us.viewOnly')}</T>
        </View>
      </View>
      {person.chips.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
          {person.chips.map((x) => (
            <View key={x.key} style={{ minHeight: 28, justifyContent: 'center', paddingHorizontal: space(3), borderRadius: radius.sm, backgroundColor: bg }}>
              <Text style={[type.footnote, { color: fg, fontWeight: '500' }]}>{x.label}</Text>
            </View>
          ))}
        </View>
      )}
    </Card>
  );
}
