// Add a recipe from a link (the import-recipe edge function reads the page's
// structured data) or by typing it. Web: web/src/screens/recipes/Import.tsx.
import { useState } from 'react';
import { Linking, ScrollView, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DIFFICULTIES, SPECIAL_EQUIPMENT } from '@logic/facets.ts';
import { useI18n } from '@platform/i18n';
import { type Draft as ImportDraft, useRecipeImport } from '@web/lib/recipeImport.ts';
import {
  Button, Card, Chip, Field, fitText, Icon, Input, List, ListRow, ModeBar, Press, RecipePhoto, SectionHeading, Segmented, Sheet, SheetHeader,
  Spinner, Switch, T, toast, useBack,
} from '@/components/ui.tsx';
import { IngredientEditor } from '@/features/recipes/IngredientEditor.tsx';
import { CameraDenied, pickPhoto, uploadPhoto, type PhotoSource, type PickedPhoto } from '@/features/recipes/photo.ts';
import { hostOf } from '@/features/recipes/RecipeView.tsx';
import { StepEditor } from '@/features/recipes/StepEditor.tsx';
import { TagEditor } from '@/features/recipes/Tags.tsx';
import { radius, space, type, useTheme } from '@/theme/index.tsx';

type Draft = ImportDraft<PickedPhoto>;

/** A bit of text on a photo, like the web's glass badge. */
function GlassBadge({ children }: { children: React.ReactNode }) {
  const { c, shadow } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(2), minHeight: 30, paddingHorizontal: space(4), borderRadius: 999, backgroundColor: c.glass, boxShadow: shadow.card }}>
      {children}
    </View>
  );
}

export default function ImportScreen() {
  const { t, tn, locale } = useI18n();
  const { c, shadow } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const close = useBack('/recipes');
  const params = useLocalSearchParams<{ mode?: string; url?: string; text?: string }>();
  // The draft, reading the link and saving: shared with the web app (@web/lib/recipeImport.ts).
  const {
    catalog, tagCatalog, mode, setReviewing, saved, url, setUrl, draft, busy, notice,
    read, save, form, update, toggleSpecial, write, another, total, canSave, toCheck, summary,
  } = useRecipeImport<PickedPhoto>({
    startTyping: params.mode === 'type',
    startUrl: params.url ?? params.text ?? '',
    upload: uploadPhoto,
    onSaved: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined),
    toast,
  });
  const [sheet, setSheet] = useState<'time' | 'servings' | 'difficulty' | 'details' | null>(null);

  if (saved) {
    return (
      <View style={{ flex: 1, backgroundColor: c.paper, paddingTop: insets.top, paddingHorizontal: space(7), paddingBottom: insets.bottom + space(9), gap: space(6) }}>
        <Card flush style={{ width: '74%', alignSelf: 'center', marginTop: space(10) + 20, transform: [{ rotate: '-4deg' }], boxShadow: shadow.raised }}>
          <RecipePhoto recipe={{ title: saved.title, tags: [], image_path: saved.image }} style={{ height: 150 }} />
          <View style={{ padding: space(5), gap: space(1) }}>
            <T v="headline">{saved.title}</T>
            <T v="caption" color="muted">{saved.facts}</T>
          </View>
        </Card>
        <View style={{ alignItems: 'center', gap: space(2), marginTop: space(6) }}>
          <T v="title-m" center accessibilityRole="header">{t('import.savedTitle')}</T>
          <T v="callout" color="muted" center>{t('import.savedSub')}</T>
        </View>
        <View style={{ marginTop: 'auto', alignItems: 'center', gap: space(4) }}>
          <Button block onPress={() => router.replace(`/recipes/${saved.id}`)}>{t('match.viewRecipe')}</Button>
          <Button variant="text" onPress={another}>{t('import.another')}</Button>
        </View>
      </View>
    );
  }

  const chips = { flexDirection: 'row', flexWrap: 'wrap', gap: space(2) } as const;

  return (
    <View style={{ flex: 1, backgroundColor: c.paper, paddingTop: insets.top + space(2) }}>
      <View style={{ paddingHorizontal: space(5) }}>
        <ModeBar title={t('import.newTitle')} onClose={close} />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive"
        contentContainerStyle={{ padding: space(7), paddingTop: space(4), gap: space(5) }}>
        {mode === 'link' && !draft && (
          <View style={{ gap: space(4) }}>
            <Input value={url} placeholder={t('import.linkPlaceholder')} autoFocus keyboardType="url" autoCapitalize="none" autoCorrect={false}
              textContentType="URL" returnKeyType="go" accessibilityLabel={t('import.link')} onChangeText={setUrl}
              onSubmitEditing={() => { if (!busy && /https?:\/\//.test(url)) void read(); }} />
            <Button block disabled={busy || !/https?:\/\//.test(url)} onPress={() => void read()}>{busy ? t('import.reading') : t('import.importBtn')}</Button>
          </View>
        )}

        {notice && (
          <View style={{ paddingVertical: space(4), paddingHorizontal: space(6), borderRadius: radius.md, backgroundColor: c['star-soft'] }}>
            <T v="callout" color="star-text">{notice}</T>
          </View>
        )}

        {form && summary && (
          <>
            <Card flush>
              <View style={{ height: 180 }}>
                {form.image_url
                  ? <Image source={form.image_url} style={{ flex: 1 }} contentFit="cover" transition={150} />
                  : <RecipePhoto recipe={{ title: form.title, tags: [], image_path: null }} style={{ flex: 1 }} />}
                {form.source_url && (
                  <View style={{ position: 'absolute', left: space(4), bottom: space(4) }}>
                    <GlassBadge>
                      <Icon name="link" size={14} color={c['ink-2']} />
                      <T v="caption" color="ink-2">{hostOf(form.source_url)}</T>
                    </GlassBadge>
                  </View>
                )}
              </View>
              <View style={{ padding: space(5), gap: space(3) }}>
                <T v="title-s" accessibilityRole="header">{form.title}</T>
                <View style={chips}>
                  {total > 0 && <Chip variant="fact" icon="clock">{t('swipe.minutes', { n: total })}</Chip>}
                  <Chip variant="fact">{tn('import.ingredientsCount', form.pendingLines?.length ?? form.ingredients.length)}</Chip>
                  <Chip variant="fact">{tn('import.stepsCount', form.steps.length)}</Chip>
                </View>
                {form.tags.length > 0 && (
                  <View style={chips}>
                    {form.tags.map((name) => (
                      <Chip key={name} variant="suggested" icon="sparkle" onRemove={() => update({ tags: form.tags.filter((x) => x !== name) })}
                        removeLabel={t('tags.remove', { tag: tagCatalog?.label(name, locale) ?? name })}>
                        {tagCatalog?.label(name, locale) ?? name}
                      </Chip>
                    ))}
                  </View>
                )}
              </View>
            </Card>
            {/* Sage: the app's matches, worth a look. */}
            {toCheck > 0 && (
              <Press onPress={() => setReviewing(true)} style={{ padding: space(5), borderRadius: radius.xl, backgroundColor: c['sage-soft'] }}>
                <T v="callout" weight="600" color="sage-strong">{tn('ingredients.checkShort', toCheck)}</T>
              </Press>
            )}
            <View style={{ alignItems: 'flex-start' }}>
              <Button variant="text" onPress={() => setReviewing(true)}>{`${t('import.reviewAll')} ›`}</Button>
            </View>
          </>
        )}

        {form && !summary && (
          <View>
            <PhotoPicker image={form.photo?.uri ?? form.image_url} onPick={(photo) => update({ photo })} />
            <TextInput value={form.title} placeholder={t('import.namePlaceholder')} accessibilityLabel={t('import.titleField')}
              placeholderTextColor={c.faint} onChangeText={(title) => update({ title })} returnKeyType="done"
              style={[type['title-m'], { color: c.ink, paddingVertical: space(3), marginTop: space(5) }]} />
            <View style={[chips, { marginTop: space(3) }]}>
              <Chip variant={total ? undefined : 'dashed'} icon="clock" onPress={() => setSheet('time')}>
                {total ? t('swipe.minutes', { n: total }) : t('import.time')}
              </Chip>
              <Chip icon="people" onPress={() => setSheet('servings')}>{tn('import.people', Number(form.servings) || 2)}</Chip>
              <Chip variant={form.difficulty ? undefined : 'dashed'} icon="chart" onPress={() => setSheet('difficulty')}>
                {form.difficulty ? t(`recipe.${form.difficulty}`) : t('import.difficultyField')}
              </Chip>
            </View>

            <SectionHeading count={form.ingredients.length || undefined}>{t('import.ingredientsField')}</SectionHeading>
            {form.pendingLines ? <Spinner /> : (
              <IngredientEditor items={form.ingredients} catalog={catalog} onChange={(ingredients) => update({ ingredients })} />
            )}
            <SectionHeading count={form.steps.length || undefined}>{t('import.stepsField')}</SectionHeading>
            <StepEditor steps={form.steps} onChange={(steps) => update({ steps })} />

            <List style={{ marginTop: space(8) }}>
              <ListRow tile="accent" icon={<Icon name="gear" size={18} color={c['accent-text']} />} title={t('import.details')} meta={t('import.detailsHint')}
                onPress={() => setSheet('details')} chevron />
            </List>
          </View>
        )}

        {!form && mode === 'link' && (
          <View style={{ alignItems: 'flex-start' }}>
            <Button variant="text" onPress={write}>{t('import.write')}</Button>
          </View>
        )}
      </ScrollView>

      {form && (
        <View style={{ paddingHorizontal: space(7), paddingTop: space(4), paddingBottom: insets.bottom + space(5), gap: space(3) }}>
          {!canSave && !summary && <T v="callout" color="muted" center>{t('import.needs')}</T>}
          <Button block disabled={!canSave} onPress={() => void save()}>{busy ? t('import.reading') : summary ? t('import.saveOurs') : t('import.save')}</Button>
        </View>
      )}

      {form && (
        <>
          <Sheet open={sheet === 'time'} onClose={() => setSheet(null)} label={t('import.timeTitle')}>
            <TimeSheet form={form} update={update} onDone={() => setSheet(null)} />
          </Sheet>
          <Sheet open={sheet === 'servings'} onClose={() => setSheet(null)} label={t('import.servingsTitle')}>
            <SheetHeader title={t('import.servingsTitle')} />
            <BigStepper value={Number(form.servings) || 2} min={1} max={20} step={1} unit=""
              onChange={(n) => update({ servings: String(n) })} />
            <Button block style={{ marginTop: space(6) }} onPress={() => setSheet(null)}>{t('import.validate')}</Button>
          </Sheet>
          <Sheet open={sheet === 'difficulty'} onClose={() => setSheet(null)} label={t('import.difficultyField')}>
            <SheetHeader title={t('import.difficultyField')} />
            <View style={chips}>
              {DIFFICULTIES.map((d) => (
                <Chip key={d} pressed={form.difficulty === d} onPress={() => { update({ difficulty: d }); setSheet(null); }}>{t(`recipe.${d}`)}</Chip>
              ))}
            </View>
          </Sheet>
          <Sheet open={sheet === 'details'} onClose={() => setSheet(null)} label={t('import.details')}>
            <SheetHeader title={t('import.details')} subtitle={t('import.detailsSub')} />
            <View style={{ gap: space(7) }}>
              <Field label={t('import.tagsField')}>
                {form.pendingTags ? <Spinner /> : (
                  <TagEditor value={form.tags} tags={tagCatalog} onChange={(tags) => update({ tags })} />
                )}
              </Field>
              <Field label={t('import.potsField')}>
                <Segmented label={t('import.potsField')} value={String(form.pots)} onChange={(v) => update({ pots: Number(v) })}
                  options={[1, 2, 3, 4].map((n) => ({ value: String(n), label: n === 4 ? '4+' : String(n) }))} />
              </Field>
              <List>
                <ListRow icon={<Icon name="flame" size={20} />} title={t('import.ovenField')}
                  trailing={<Switch checked={form.oven} label={t('import.ovenField')} onChange={(oven) => update({ oven })} />} />
              </List>
              <Field label={t('import.specialField')}>
                <View style={chips}>
                  {SPECIAL_EQUIPMENT.map((item) => (
                    <Chip key={item} pressed={form.special.includes(item)} onPress={() => toggleSpecial(item)}>{t(`equipment.${item}`)}</Chip>
                  ))}
                </View>
              </Field>
            </View>
            <Button block style={{ marginTop: space(7) }} onPress={() => setSheet(null)}>{t('import.done')}</Button>
          </Sheet>
        </>
      )}
    </View>
  );
}

/** A big number with − and +, for minutes and servings. Tapping the number opens the number pad. */
function BigStepper({ value, onChange, min, max, step, unit }: {
  value: number; onChange: (n: number) => void; min: number; max: number; step: number; unit: string;
}) {
  const { c, shadow, scheme } = useTheme();
  const round = (name: 'minus' | 'plus', label: string, onPress: () => void) => (
    <Press accessibilityLabel={label} onPress={() => { void Haptics.selectionAsync().catch(() => undefined); onPress(); }}
      style={{ width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface, boxShadow: shadow.card }}>
      <Icon name={name} size={20} color={c.ink} />
    </Press>
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: space(3), paddingHorizontal: space(3), paddingBottom: space(6) }}>
      {round('minus', '−', () => onChange(Math.max(min, value - step)))}
      <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
        <TextInput keyboardType="number-pad" value={value === 0 ? '' : String(value)} placeholder="0" placeholderTextColor={c.faint}
          keyboardAppearance={scheme} selectTextOnFocus maxLength={3}
          onChangeText={(v) => onChange(Math.min(max, Number(v.replace(/\D/g, '').slice(0, 3))))}
          onBlur={() => value < min && onChange(min)}
          style={[{ fontSize: 44, lineHeight: 50, fontWeight: '700', letterSpacing: -0.9, fontVariant: ['tabular-nums'], color: c.ink, textAlign: 'right', minWidth: 28, paddingVertical: 0, borderBottomWidth: 2, borderStyle: 'dashed', borderBottomColor: c['line-strong'] }, fitText(value === 0 ? '0' : String(value))]} />
        {unit ? <T v="headline" color="muted">{` ${unit}`}</T> : null}
      </View>
      {round('plus', '+', () => onChange(Math.min(max, value + step)))}
    </View>
  );
}

const PRESETS = [10, 15, 20, 30, 45, 60, 90, 120];

/** The photo block at the top of the form: add one, or change it. */
function PhotoPicker({ image, onPick }: { image: string | null; onPick: (photo: PickedPhoto) => void }) {
  const { t } = useI18n();
  const { c } = useTheme();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const take = async (source: PhotoSource) => {
    setAsking(false);
    setBusy(true);
    try {
      const photo = await pickPhoto(source);
      if (photo) onPick(photo);
    } catch (e) {
      if (e instanceof CameraDenied) toast(t('import.cameraDenied'), { action: { label: t('import.openSettings'), onClick: () => void Linking.openSettings() } });
      else toast(t('app.error'));
    } finally {
      setBusy(false);
    }
  };
  const choose = () => setAsking(true);
  // Camera or library, as the web's file input offers on a phone.
  const sheet = (
    <Sheet open={asking} onClose={() => setAsking(false)} label={t('import.addPhoto')}>
      <SheetHeader title={t('import.addPhoto')} />
      <List>
        <ListRow onPress={() => void take('camera')} tile="accent" icon={<Icon name="camera" size={18} color={c['accent-text']} />} title={t('import.takePhoto')} />
        <ListRow onPress={() => void take('library')} tile="plain" icon={<Icon name="book" size={18} color={c['ink-2']} />} title={t('import.choosePhoto')} />
      </List>
    </Sheet>
  );
  if (image) {
    return (
      <>
      <View style={{ height: 200, borderRadius: radius.xl, overflow: 'hidden', backgroundColor: c.sunken }}>
        <Image source={image} style={{ flex: 1 }} contentFit="cover" transition={150} />
        <View style={{ position: 'absolute', right: space(4), bottom: space(4) }}>
          <Press onPress={() => void choose()} accessibilityLabel={t('import.changePhoto')}>
            <GlassBadge>
              <Icon name="camera" size={16} color={c.ink} />
              <T v="callout" weight="600">{busy ? t('app.loading') : t('import.changePhoto')}</T>
            </GlassBadge>
          </Press>
        </View>
      </View>
      {sheet}
      </>
    );
  }
  return (
    <>
    <Press onPress={() => void choose()} disabled={busy}
      style={{ alignItems: 'center', gap: space(2), paddingVertical: space(8), paddingHorizontal: space(6), borderRadius: radius.xl, borderWidth: 1.5, borderStyle: 'dashed', borderColor: c['line-strong'], backgroundColor: c['accent-wash'] }}>
      <View style={{ width: 44, height: 44, borderRadius: 22, marginBottom: space(2), alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface }}>
        <Icon name="camera" size={22} color={c['accent-text']} />
      </View>
      <T v="headline">{busy ? t('app.loading') : t('import.addPhoto')}</T>
      <T v="callout" color="muted" center>{t('import.addPhotoHint')}</T>
    </Press>
    {sheet}
    </>
  );
}

/** One total time by default; prep and cooking apart only when asked. */
function TimeSheet({ form, update, onDone }: { form: Draft; update: (p: Partial<Draft>) => void; onDone: () => void }) {
  const { t } = useI18n();
  const [split, setSplit] = useState(!!(form.prep || form.cook));
  const n = (s: string) => Number(s) || 0;
  const total = n(form.minutes) || n(form.prep) + n(form.cook);
  const label = (m: number) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60}` : `${m / 60} h`);
  return (
    <>
      <SheetHeader title={t('import.timeTitle')} subtitle={t('import.timeHint')} />
      {split ? (
        <View style={{ gap: space(3) }}>
          <T v="label" color="muted">{t('import.prepShort')}</T>
          <BigStepper value={n(form.prep)} min={0} max={600} step={5} unit="min" onChange={(v) => update({ prep: String(v), minutes: '' })} />
          <T v="label" color="muted">{t('import.cookShort')}</T>
          <BigStepper value={n(form.cook)} min={0} max={600} step={5} unit="min" onChange={(v) => update({ cook: String(v), minutes: '' })} />
        </View>
      ) : (
        <>
          <BigStepper value={total || 30} min={5} max={600} step={5} unit="min" onChange={(v) => update({ minutes: String(v) })} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space(2) }}>
            {PRESETS.map((m) => (
              <Chip key={m} pressed={total === m} onPress={() => update({ minutes: String(m) })}>{m >= 120 ? '2 h +' : label(m)}</Chip>
            ))}
          </View>
        </>
      )}
      <List style={{ marginTop: space(8) }}>
        <ListRow title={t('import.split')} meta={t('import.splitHint')}
          trailing={<Switch checked={split} label={t('import.split')} onChange={(v) => {
            setSplit(v);
            if (!v) update({ minutes: String(total || 30), prep: '', cook: '' });
          }} />} />
      </List>
      <Button block style={{ marginTop: space(7) }} onPress={() => { if (!total && !split) update({ minutes: '30' }); onDone(); }}>{t('import.validate')}</Button>
    </>
  );
}
