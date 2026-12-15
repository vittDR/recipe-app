// Allergies on Nous: everyone's, as tags by person, and a sheet to edit your
// own: the region's major allergens (the EU's 14, the US's 9) then the rest, an ingredient group ("Cheese (all)") or any
// catalogue item. Each allergen stands for
// its linked ingredients and preparations; the screens never explain that.
// NoEatPicker is the "I don't eat…" step's picker, shared with Us.
import { useState } from 'react';
import { productName, searchGroups, type IngredientGroup } from '@logic/products.ts';
import { useI18n } from '../i18n/index.tsx';
import { useSave } from '../lib/hooks.ts';
import { useAllergies, useNoEat, type MemberAllergy, type NoEatExtra } from '../lib/noEat.ts';
import { groupName, searchProducts, useGroceryCatalog, useIngredientGroups } from '../lib/products.ts';
import { useSession } from '../lib/session.tsx';
import { supabase } from '../lib/supabase.ts';
import { Icon } from './Icon.tsx';
import { Avatar, Button, Chip, ListRow, SearchField, Section, Sheet, SheetHeader, Tag, toast } from './ui.tsx';

export { useAllergies };

export function AllergiesCard() {
  const { t, locale } = useI18n();
  const { userId, members, household, memberName, memberColor } = useSession();
  const { data: catalog } = useGroceryCatalog(household!.id);
  const { data, reload } = useAllergies();
  const { data: groups } = useIngredientGroups();
  const [open, setOpen] = useState(false);

  const label = (a: MemberAllergy) => {
    if (a.allergen) {
      const x = data?.allergens.find((e) => e.key === a.allergen);
      return x ? (locale === 'fr' ? x.name_fr : x.name_en) : a.allergen;
    }
    if (a.group_key) {
      const g = groups?.find((x) => x.key === a.group_key);
      return g ? groupName(g, locale) : a.group_key;
    }
    const p = a.ingredient ? catalog?.index.ofIngredient(a.ingredient) : undefined;
    return p ? productName(p, locale) : a.ingredient ?? '';
  };
  // You first, then the others.
  const people = [...members].sort((a, b) => (a.user_id === userId ? -1 : b.user_id === userId ? 1 : 0));
  const any = (data?.mine.length ?? 0) > 0;

  return (
    <>
      <button type="button" className="card allergies-card" onClick={() => setOpen(true)}>
        <span className="row row--between">
          <span className="card__title">{t('allergies.title')}</span>
          <span className="chevron"><Icon name="chevron" size={18} /></span>
        </span>
        {any ? (
          <span className="chips">
            {people.flatMap((m) => (data?.mine ?? []).filter((a) => a.user_id === m.user_id).map((a, k) => (
              <span key={a.id} className="row allergy-tag">
                {k === 0 && <Avatar name={memberName(m.user_id)} color={memberColor(m.user_id)} size="sm" />}
                <Tag tone={m.user_id === userId ? 'accent' : 'iris'}>{label(a)}</Tag>
              </span>
            )))}
          </span>
        ) : <span className="t-callout muted">{t('allergies.none')}</span>}
      </button>
      <AllergiesSheet open={open} onClose={() => { setOpen(false); void reload(); }} label={label} />
    </>
  );
}

function AllergiesSheet({ open, onClose, label }: { open: boolean; onClose: () => void; label: (a: MemberAllergy) => string }) {
  const { t, locale } = useI18n();
  const { userId, household } = useSession();
  const { data: catalog } = useGroceryCatalog(household!.id);
  const { data, set } = useAllergies();
  const { data: groups } = useIngredientGroups();
  const save = useSave();
  const [query, setQuery] = useState('');
  const mine = (data?.mine ?? []).filter((a) => a.user_id === userId);
  const custom = mine.filter((a) => a.ingredient || a.group_key);

  const add = async (fields: { allergen?: string; ingredient?: string; group_key?: string }) => {
    const { data: row, error } = await supabase.from('member_allergies').insert(fields).select('id, user_id, allergen, ingredient, group_key').single();
    if (error || !row) toast(t('app.error'));
    else set((d) => d && { ...d, mine: [...d.mine, row as MemberAllergy] });
  };
  const remove = async (a: MemberAllergy) => {
    set((d) => d && { ...d, mine: d.mine.filter((x) => x.id !== a.id) });
    await save(supabase.from('member_allergies').delete().eq('id', a.id));
  };

  // Catalogue items that stand for an ingredient, not already chosen.
  const taken = new Set(custom.map((a) => a.ingredient));
  const results = searchProducts(catalog, query, { limit: 6 }).results.filter((p) => p.ingredient && !taken.has(p.ingredient));
  // Groups first ("Cheese (all)"), as in the never search.
  const takenGroups = new Set(custom.map((a) => a.group_key));
  const groupResults = searchGroups(groups ?? [], query).filter((g) => !takenGroups.has(g.key));
  const addGroup = (g: IngredientGroup) => { void add({ group_key: g.key }); setQuery(''); };

  return (
    <Sheet open={open} onClose={onClose} label={t('allergies.yours')} className="sheet--fixed">
      <SheetHeader title={t('allergies.yours')} action={<Button small variant="text" onClick={onClose}>{t('app.done')}</Button>} />
      {/* The region's major allergens (the EU's 14, the US's 9), then the rest. */}
      {([true, false] as const).map((major) => {
        const shown = (data?.allergens ?? []).filter((a) => a.major === major);
        return shown.length > 0 && (
          <Section key={String(major)} label={t(major ? 'allergies.common' : 'allergies.otherAllergens')} flush={major}>
            <div className="chips">
              {shown.map((a) => {
                const chosen = mine.find((m) => m.allergen === a.key);
                return (
                  <Chip key={a.key} pressed={!!chosen} onClick={() => void (chosen ? remove(chosen) : add({ allergen: a.key }))}>
                    {locale === 'fr' ? a.name_fr : a.name_en}
                  </Chip>
                );
              })}
            </div>
          </Section>
        );
      })}
      <Section label={t('allergies.others')}>
        <div className="stack">
          {custom.length > 0 && (
            <div className="chips">
              {custom.map((a) => (
                <Chip key={a.id} pressed onRemove={() => void remove(a)} removeLabel={`${t('app.delete')} ${label(a)}`}>{label(a)}</Chip>
              ))}
            </div>
          )}
          <SearchField value={query} onChange={setQuery} placeholder={t('allergies.search')} label={t('allergies.search')}
            onEnter={() => (groupResults[0] ? addGroup(groupResults[0])
              : results[0] && void add({ ingredient: results[0].ingredient! }).then(() => setQuery('')))} />
          {query.trim() && results.length + groupResults.length > 0 && (
            <div className="list" role="listbox" aria-label={t('allergies.search')}>
              {groupResults.map((g) => (
                <ListRow key={g.key} role="option" title={groupName(g, locale)} meta={t('tastes.groupMeta', { n: g.ingredients.length })}
                  trailing={<Icon name="plus" size={20} />} onClick={() => addGroup(g)} />
              ))}
              {results.map((p) => (
                <ListRow key={p.id} role="option" title={productName(p, locale)} trailing={<Icon name="plus" size={20} />}
                  onClick={() => { void add({ ingredient: p.ingredient! }); setQuery(''); }} />
              ))}
            </div>
          )}
        </div>
      </Section>
    </Sheet>
  );
}

/**
 * "I don't eat…": a search for anything, then two groups of one-tap chips,
 * each with its line icon: Allergies (the nine common allergens) and Often
 * skipped. Picks found by search show on, after the chips, with a remove
 * button. Used by the onboarding step and Us > Preferences > Allergies.
 */
export function NoEatPicker() {
  const { t, locale } = useI18n();
  const [query, setQuery] = useState('');
  const noEat = useNoEat(query, () => toast(t('app.error')));
  const { groups, products } = noEat.results;
  const extras = noEat.extras(locale);
  const pick = (run: Promise<void>) => { setQuery(''); void run; };

  const extraChip = (x: NoEatExtra) => (
    <Chip key={x.id} pressed onRemove={() => void x.remove()} removeLabel={`${t('app.delete')} ${x.label}`}>{x.label}</Chip>
  );

  return (
    <div className="stack no-eat">
      <SearchField value={query} onChange={setQuery} placeholder={t('allergies.searchAny')} label={t('allergies.searchAny')}
        onEnter={() => (groups[0] ? pick(noEat.addGroup(groups[0])) : products[0] && pick(noEat.addProduct(products[0])))} />
      {query.trim() && (
        groups.length + products.length > 0 ? (
          <div className="list" role="listbox" aria-label={t('allergies.searchAny')}>
            {groups.map((g) => (
              <ListRow key={g.key} role="option" title={groupName(g, locale)} meta={t('tastes.groupMeta', { n: g.ingredients.length })}
                trailing={<Icon name="plus" size={20} />} onClick={() => pick(noEat.addGroup(g))} />
            ))}
            {products.map((p) => (
              <ListRow key={p.id} role="option" title={productName(p, locale)} trailing={<Icon name="plus" size={20} />}
                onClick={() => pick(noEat.addProduct(p))} />
            ))}
          </div>
        ) : <p className="small muted">{t('allergies.noResult')}</p>
      )}
      <section className="ob-group">
        <h2 className="ob-group__label">{t('allergies.title')}</h2>
        <div className="chips">
          {noEat.allergyChips.map((c) => (
            <Chip key={c.key} pressed={c.on} onClick={() => void noEat.toggle(c)}>
              <Icon name={c.icon} size={18} />{t(`allergies.chips.${c.key}`)}
            </Chip>
          ))}
          {extras.allergies.map(extraChip)}
        </div>
      </section>
      <section className="ob-group">
        <h2 className="ob-group__label">{t('allergies.often')}</h2>
        <div className="chips">
          {noEat.oftenChips.map((c) => (
            <Chip key={c.key} pressed={c.on} onClick={() => void noEat.toggle(c)}>
              <Icon name={c.icon} size={18} />{t(`allergies.chips.${c.key}`)}
            </Chip>
          ))}
          {extras.never.map(extraChip)}
        </div>
        {noEat.garlic && <p className="small muted" role="status">{t('tastes.garlicWarning')}</p>}
      </section>
    </div>
  );
}
