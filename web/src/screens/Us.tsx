import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { AllergiesCard } from '../components/Allergies.tsx';
import { Icon } from '../components/Icon.tsx';
import { MemberCard, YouCard } from '../components/People.tsx';
import { PushFixSheet } from '../components/PushFix.tsx';
import { TasteSheet } from '../components/TasteSheet.tsx';
import { Button, ListRow, Screen, TabHeader } from '../components/ui.tsx';
import { LOCALE_NAMES, useI18n } from '../i18n/index.tsx';
import { useEaters } from '../lib/eaters.ts';
import { useSave } from '../lib/hooks.ts';
import { usePeople, useRuleName } from '../lib/people.ts';
import { pushProblem, pushState, type PushState } from '../lib/push.ts';
import { useSession } from '../lib/session.tsx';
import { supabase } from '../lib/supabase.ts';
import { getTheme } from '../lib/theme.ts';
import type { TasteVerdict } from '../lib/tasteSheet.ts';
import type { TasteRule } from '../lib/types.ts';

/**
 * The Nous tab: you and the other members first, then the settings behind
 * (design/HANDOFF-redesign.md §7). `preferences` is its sub-menu: allergies,
 * tastes and goals.
 */
export function UsScreen({ view = 'main' }: { view?: 'main' | 'preferences' }) {
  return view === 'preferences' ? <Preferences /> : <UsMain />;
}

function UsMain() {
  const { t, tn, locale } = useI18n();
  const { session, members, household, isCatalogAdmin } = useSession();
  const { me, others, rules } = usePeople();
  const { data: eaters } = useEaters();
  const [push, setPush] = useState<PushState | null>(null);
  const [fixing, setFixing] = useState(false);

  useEffect(() => {
    void pushState().then(setPush).catch(() => setPush('unsupported'));
  }, []);

  const problem = pushProblem(push);
  const extra = eaters?.length ?? 0;

  return (
    <Screen>
      <TabHeader title={household?.name || t('us.title')} />
      <div className="stack stack--blocks">
        <div className="stack">
          {me && <YouCard person={me} favourites={rules.filter((r) => r.kind === 'love').length} />}
          {others.map((p) => <MemberCard key={p.userId} person={p} />)}
        </div>
        {members.length < 2 && (
          <div className="list">
            <ListRow to="/us/invite" accent chevron={false} icon={<Icon name="plus" />} title={t('settings.invite')} />
          </div>
        )}

        <div className="list">
          <ListRow to="/us/household" tile="accent" icon={<Icon name="home" size={18} />} title={t('settings.household')}
            meta={`${tn('join.members', members.length)}${extra ? ` + ${extra}` : ''}`} />
          <ListRow to="/us/preferences" tile="accent" icon={<Icon name="heart" size={18} />} title={t('us.preferences')}
            meta={t('us.preferencesHint')} />
          {/* The fix sits on the row, beside the chevron; the row itself opens Notifications. */}
          <div className={`push-row${problem === 'blocked' ? ' push-row--fix' : ''}`}>
            <ListRow to="/us/notifications" tile="accent" icon={<Icon name="bell" size={18} />} title={t('notifications.title')}
              meta={problem ? <span className="push-row__problem">{t(problem === 'blocked' ? 'us.notificationsBlocked' : 'us.notificationsInstall')}</span>
                : push === 'on' ? t('us.notificationsOn') : push ? t('us.notificationsOff') : undefined} />
            {problem === 'blocked' && (
              <button type="button" className="chip push-row__fix" onClick={() => setFixing(true)}>{t('us.howToFix')}</button>
            )}
          </div>
        </div>

        <div className="list">
          <ListRow to="/us/profile" tile="plain" icon={<Icon name="gear" size={18} />} title={t('profile.title')}
            meta={`${LOCALE_NAMES[locale]} · ${t(`profile.themeSummary.${getTheme()}`)}`} />
          <ListRow to="/us/account" tile="plain" icon={<Icon name="key" size={18} />} title={t('us.account')}
            meta={session?.user.email} />
          {isCatalogAdmin && (
            <ListRow to="/us/catalog" tile="plain" icon={<Icon name="book" size={18} />} title={t('admin.entry')} meta={t('admin.entryHint')} />
          )}
        </div>
      </div>
      <PushFixSheet open={fixing} onClose={() => setFixing(false)} />
    </Screen>
  );
}

/** Us › Preferences: allergies, your tastes, your goals. */
function Preferences() {
  const { t, tn } = useI18n();
  const { goals } = useSession();
  const save = useSave();
  const { rules, reload } = usePeople();
  const nameOf = useRuleName();
  const [sheet, setSheet] = useState<TasteVerdict | null>(null);
  const tastes = rules.filter((r) => r.kind === 'love' || r.kind === 'never')
    // Likes first, then avoids, each in the order they were added.
    .sort((a, b) => Number(a.kind === 'never') - Number(b.kind === 'never'));

  const remove = async (r: TasteRule) => {
    if (await save(supabase.from('taste_rules').delete().eq('id', r.id))) await reload();
  };

  return (
    <Screen back="/us" title={t('us.preferences')}>
      <div className="stack stack--blocks">
        <AllergiesCard />

        <section className="card stack">
          <Link to="/us/tastes" className="row row--between tastes-card__head">
            <span className="card__title">{t('us.yourTastes')}</span>
            <span className="chevron"><Icon name="chevron" size={18} /></span>
          </Link>
          {tastes.length > 0 ? (
            <div className="chips">
              {tastes.map((r) => (
                <button key={r.id} type="button" className={`chip taste-chip taste-chip--${r.kind}`}
                  aria-label={`${t('app.delete')} ${nameOf(r)}`} onClick={() => void remove(r)}>
                  <Icon name={r.kind === 'love' ? 'heart' : 'ban'} filled={r.kind === 'love'} size={13} />
                  {nameOf(r)}
                </button>
              ))}
            </div>
          ) : <p className="muted t-callout m-0">{t('us.nothingYet')}</p>}
          <div className="row taste-buttons">
            <Button variant="secondary" onClick={() => setSheet('love')}>
              <span className="text-accent"><Icon name="heart" filled size={15} /></span> {t('us.like')}
            </Button>
            <Button variant="secondary" onClick={() => setSheet('never')}>
              <Icon name="ban" size={15} /> {t('us.avoid')}
            </Button>
          </div>
        </section>

        <div className="list">
          <ListRow to="/us/goals" tile="accent" icon={<Icon name="target" size={18} />} title={t('us.yourGoals')}
            meta={goals ? [
              goals.dinner_kcal != null && `${goals.dinner_kcal} ${t('goals.kcalUnit')}`,
              goals.dinner_protein_g != null && `${goals.dinner_protein_g} ${t('goals.gramsUnit')} ${t('goals.proteinShort')}`,
              // A calorie goal sizes the plate by itself: servings only count without one (plateServings).
              goals.dinner_kcal == null && tn('recipe.servings', goals.servings),
            ].filter(Boolean).join(' · ') : t('goals.none')} />
        </div>
      </div>
      <TasteSheet kind={sheet} rules={rules} onClose={() => setSheet(null)} onSaved={() => void reload()} />
    </Screen>
  );
}
