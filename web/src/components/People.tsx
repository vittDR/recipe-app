// The top of Us (design/HANDOFF-redesign.md §7): your card, which opens your
// preferences, then a view-only card for each other member with their diet,
// no-eats and allergies in their own colour. Nothing on another member's card
// can be changed from here.
import { Link } from 'react-router';
import { useI18n } from '../i18n/index.tsx';
import { joinedAgo, type Person } from '../lib/people.ts';
import { Icon } from './Icon.tsx';
import { Avatar } from './ui.tsx';

/** A member's chips: their colour's soft tint (iris for the first partner). */
function tint(color: string) {
  return color === 'var(--iris)'
    ? { background: 'var(--iris-soft)', color: 'var(--iris-strong)' }
    : { background: `color-mix(in srgb, ${color} 14%, var(--surface))`, color };
}

export function YouCard({ person, favourites }: { person: Person; favourites: number }) {
  const { t, tn } = useI18n();
  const meta = [
    t('app.you'),
    person.diet && t(`tastes.diets.${person.diet}`),
    tn('us.favourites', favourites),
  ].filter(Boolean).join(' · ');
  return (
    <Link to="/us/preferences" className="card person-card person-card--link">
      <Avatar name={person.name} color={person.color} size="lg" />
      <span className="grow">
        <span className="card__title d-block">{person.name}</span>
        <span className="list-row__meta">{meta}</span>
      </span>
      <span className="chevron"><Icon name="chevron" size={18} /></span>
    </Link>
  );
}

export function MemberCard({ person }: { person: Person }) {
  const { t, locale } = useI18n();
  const style = tint(person.color);
  return (
    <section className="card stack person-card-wrap" aria-label={person.name}>
      <div className="person-card">
        <Avatar name={person.name} color={person.color} size="lg" />
        <span className="grow">
          <span className="card__title d-block">{person.name}</span>
          <span className="list-row__meta">{t('us.joined', { when: joinedAgo(person.joinedAt, locale) })}</span>
        </span>
        <span className="person-card__lock"><Icon name="lock" size={14} />{t('us.viewOnly')}</span>
      </div>
      {person.chips.length > 0 && (
        <div className="chips">
          {person.chips.map((c) => <span key={c.key} className="chip chip--tag person-chip" style={style}>{c.label}</span>)}
        </div>
      )}
    </section>
  );
}
