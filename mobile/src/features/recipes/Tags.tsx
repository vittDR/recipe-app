// Recipe tags in the app's language, as on the web (web/src/components/Tags.tsx):
// shown on a recipe (a household's own tag with no label in this language can
// be translated in place) and picked when adding a recipe. Rules live in @logic/tags.ts.
import { useState } from 'react';
import { View } from 'react-native';
import { MAX_TAGS, newTagName, tagKey, type TagCatalog } from '@logic/tags.ts';
import { useI18n } from '@platform/i18n';
import { supabase } from '@platform/supabase';
import { Button, Chip, Field, Input, Sheet, SheetHeader, T, Tag, toast } from '@/components/ui.tsx';
import { space } from '@/theme/index.tsx';

export function RecipeTags({ names, tags, householdId, onTranslated }: {
  names: string[];
  tags: TagCatalog | null;
  householdId: string;
  onTranslated: () => void;
}) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState<string | null>(null);
  const [text, setText] = useState('');
  const label = (name: string) => tags?.label(name, locale) ?? name;

  const save = async () => {
    if (!open || !text.trim()) return;
    const { error } = await supabase.from('tag_catalog')
      .update(locale === 'fr' ? { name_fr: text.trim() } : { name_en: text.trim() })
      .eq('household_id', householdId).eq('name', open);
    if (error) toast(t('app.error'));
    else onTranslated();
    setOpen(null);
  };

  return (
    <>
      {names.map((name) => tags?.untranslated(name, locale) ? (
        <Chip key={name} icon="pencil" onPress={() => { setOpen(name); setText(''); }}>{label(name)}</Chip>
      ) : <Tag key={name}>{label(name)}</Tag>)}
      <Sheet open={!!open} onClose={() => setOpen(null)} label={open ? t('tags.translateTitle', { tag: label(open) }) : ''}>
        <View style={{ gap: space(4) }}>
          {open && <SheetHeader title={t('tags.translateTitle', { tag: label(open) })} />}
          <Field label={t(locale === 'fr' ? 'tags.inFrench' : 'tags.inEnglish')}>
            <Input autoFocus value={text} onChangeText={setText} returnKeyType="done" onSubmitEditing={() => void save()} />
          </Field>
          <Button block disabled={!text.trim()} onPress={() => void save()}>{t('tags.save')}</Button>
        </View>
      </Sheet>
    </>
  );
}

/** Picks a recipe's tags: catalogue tags by their label in either language,
 *  or new words, which become the household's own tags on save. */
export function TagEditor({ value, onChange, tags }: {
  value: string[];
  onChange: (names: string[]) => void;
  tags: TagCatalog | null;
}) {
  const { t, locale } = useI18n();
  const [text, setText] = useState('');
  const [hint, setHint] = useState<string | null>(null);
  const label = (name: string) => tags?.label(name, locale) ?? name;

  const add = (list: string[]) => {
    const next = [...value];
    let ingredient: string | null = null;
    for (const words of list) {
      if (!tagKey(words)) continue;
      const entry = tags?.find(words);
      if (entry?.kind === 'ingredient') ingredient = words.trim();
      if (entry && entry.kind !== 'tag') continue;
      const name = entry?.name ?? newTagName(words);
      if (!next.includes(name) && next.length < MAX_TAGS) next.push(name);
    }
    setHint(ingredient && t('tags.isIngredient', { tag: ingredient }));
    if (next.length !== value.length) onChange(next);
  };

  const key = tagKey(text);
  const suggestions = key && tags
    ? tags.choices(locale).filter((c) => !value.includes(c.name) && (tagKey(c.label).includes(key) || tagKey(c.name).includes(key))).slice(0, 6)
    : [];

  return (
    <View style={{ gap: space(4) }}>
      {value.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
          {value.map((name) => (
            <Chip key={name} onRemove={() => onChange(value.filter((x) => x !== name))} removeLabel={t('tags.remove', { tag: label(name) })}>
              {`${label(name)}${tags && !tags.find(name) ? ` · ${t('tags.new')}` : ''}`}
            </Chip>
          ))}
        </View>
      )}
      {value.length < MAX_TAGS && (
        <Input value={text} placeholder={t('tags.add')} accessibilityLabel={t('tags.add')} returnKeyType="done" autoCapitalize="none"
          submitBehavior="blurAndSubmit"
          onChangeText={(v) => {
            // Typing or pasting "a, b, c" adds each finished word.
            const parts = v.split(',');
            if (parts.length > 1) add(parts.slice(0, -1));
            setText(parts[parts.length - 1]);
          }}
          // Return or leaving the field keeps what was typed (tapping a suggestion doesn't take focus).
          onBlur={() => { add([text]); setText(''); }} />
      )}
      {suggestions.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
          {suggestions.map((c) => (
            <Chip key={c.name} onPress={() => { add([c.name]); setText(''); }}>{c.label}</Chip>
          ))}
        </View>
      )}
      {hint && <T v="footnote" color="muted">{hint}</T>}
    </View>
  );
}
