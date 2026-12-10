import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { DIFFICULTIES, SPECIAL_EQUIPMENT } from '@logic/facets.ts';
import { IngredientEditor } from '../../components/IngredientEditor.tsx';
import { StepEditor } from '../../components/StepEditor.tsx';
import { TagEditor } from '../../components/Tags.tsx';
import { Icon } from '../../components/Icon.tsx';
import {
  Button, Chip, ListRow, ModeBar, SectionHeading, Segmented, Sheet, SheetHeader, Spinner, Switch, imageStyle, recipeEmoji, toast,
} from '../../components/ui.tsx';
import { useI18n } from '../../i18n/index.tsx';
import { shrinkPhoto, uploadPhoto } from '../../lib/photo.ts';
import { type Draft as ImportDraft, useRecipeImport } from '../../lib/recipeImport.ts';

type Draft = ImportDraft<{ blob: Blob; preview: string }>;

/** Add a recipe from a link (structured page data) or by typing it. */
export function ImportScreen() {
  const { t, tn, locale } = useI18n();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // The draft, reading the link and saving (lib/recipeImport.ts, shared with the native app).
  const {
    catalog, tagCatalog, mode, setReviewing, saved, url, setUrl, draft, busy, notice,
    read, save, form, update, toggleSpecial, write, another, total, canSave, toCheck, summary,
  } = useRecipeImport<{ blob: Blob; preview: string }>({
    startTyping: params.get('mode') === 'type',
    startUrl: params.get('url') ?? params.get('text') ?? '',
    upload: (householdId, photo) => uploadPhoto(householdId, photo.blob),
    toast,
  });
  const [sheet, setSheet] = useState<'time' | 'servings' | 'difficulty' | 'details' | null>(null);

  // A picked photo's preview is an object URL: let it go once replaced or the screen closes.
  const preview = draft?.photo?.preview;
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);
  const close = () => navigate('/recipes');

  if (saved) {
    return (
      <main className="screen moment">
        <div className="saved-card card card--flush">
          <div className="match-card__photo" style={imageStyle(saved.image)}>
            {!imageStyle(saved.image) && <span aria-hidden>{recipeEmoji(saved.title)}</span>}
          </div>
          <div className="match-card__body">
            <span className="headline">{saved.title}</span>
            <span className="t-caption muted">{saved.facts}</span>
          </div>
        </div>
        <div className="moment__head moment__head--saved">
          <h1 className="t-title-m m-0">{t('import.savedTitle')}</h1>
          <p className="t-callout muted m-0">{t('import.savedSub')}</p>
        </div>
        <div className="moment__actions">
          <Button block onClick={() => navigate(`/recipes/${saved.id}`, { replace: true })}>{t('match.viewRecipe')}</Button>
          <Button variant="text" onClick={another}>{t('import.another')}</Button>
        </div>
      </main>
    );
  }


  return (
    <main className="screen create">
      <ModeBar title={t('import.newTitle')} onClose={close} />

      {mode === 'link' && !draft && (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); void read(); }}>
          <input className="input" type="url" inputMode="url" value={url} placeholder={t('import.linkPlaceholder')} autoFocus
            onChange={(e) => setUrl(e.target.value)} aria-label={t('import.link')} />
          <Button block type="submit" disabled={busy || !/https?:\/\//.test(url)}>{busy ? t('import.reading') : t('import.importBtn')}</Button>
        </form>
      )}

      {notice && <p className="notice">{notice}</p>}

      {form && summary && (
        <>
          <article className="card card--flush">
            <div className="match-card__photo import-photo" style={imageStyle(form.image_url)}>
              {!imageStyle(form.image_url) && <span aria-hidden>{recipeEmoji(form.title)}</span>}
              {form.source_url && <span className="glass-badge import-photo__link"><Icon name="link" size={14} /> {new URL(form.source_url).hostname.replace(/^www\./, '')}</span>}
            </div>
            <div className="match-card__body">
              <h2 className="t-title-s m-0">{form.title}</h2>
              <div className="facts">
                {total > 0 && <Chip variant="fact"><Icon name="clock" size={15} /> {t('swipe.minutes', { n: total })}</Chip>}
                <Chip variant="fact">{tn('import.ingredientsCount', form.pendingLines?.length ?? form.ingredients.length)}</Chip>
                <Chip variant="fact">{tn('import.stepsCount', form.steps.length)}</Chip>
              </div>
              {form.tags.length > 0 && (
                <div className="chips">
                  {form.tags.map((name) => (
                    <Chip key={name} variant="suggested" onRemove={() => update({ tags: form.tags.filter((x) => x !== name) })}
                      removeLabel={t('tags.remove', { tag: tagCatalog?.label(name, locale) ?? name })}>
                      <Icon name="sparkle" filled size={12} /> {tagCatalog?.label(name, locale) ?? name}
                    </Chip>
                  ))}
                </div>
              )}
            </div>
          </article>
          {toCheck > 0 && (
            <button type="button" className="card card--sage check-card" onClick={() => setReviewing(true)}>
              <span className="card__title">{tn('ingredients.checkShort', toCheck)}</span>
            </button>
          )}
          <Button variant="text" className="self-start" onClick={() => setReviewing(true)}>{t('import.reviewAll')} ›</Button>
        </>
      )}

      {form && !summary && (
        <div className="create__form">
          <PhotoPicker image={form.photo?.preview ?? form.image_url} onPick={(photo) => update({ photo })} />
          <input className="title-input" value={form.title} placeholder={t('import.namePlaceholder')} aria-label={t('import.titleField')}
            onChange={(e) => update({ title: e.target.value })} />
          <div className="chips">
            <Chip variant={total ? undefined : 'dashed'} onClick={() => setSheet('time')}>
              <Icon name="clock" size={16} /> {total ? t('swipe.minutes', { n: total }) : t('import.time')}
            </Chip>
            <Chip onClick={() => setSheet('servings')}><Icon name="people" size={16} /> {tn('import.people', Number(form.servings) || 2)}</Chip>
            <Chip variant={form.difficulty ? undefined : 'dashed'} onClick={() => setSheet('difficulty')}>
              <Icon name="chart" size={16} /> {form.difficulty ? t(`recipe.${form.difficulty}`) : t('import.difficultyField')}
            </Chip>
          </div>

          <SectionHeading count={form.ingredients.length || undefined}>{t('import.ingredientsField')}</SectionHeading>
          {form.pendingLines ? <Spinner /> : (
            <IngredientEditor items={form.ingredients} catalog={catalog} onChange={(ingredients) => update({ ingredients })} />
          )}
          <SectionHeading count={form.steps.length || undefined}>{t('import.stepsField')}</SectionHeading>
          <StepEditor steps={form.steps} onChange={(steps) => update({ steps })} />

          <div className="list mt-6">
            <ListRow tile="accent" icon={<Icon name="gear" size={18} />} title={t('import.details')} meta={t('import.detailsHint')}
              onClick={() => setSheet('details')} chevron />
          </div>
        </div>
      )}

      {form && (
        <div className="bottom-action">
          {!canSave && !summary && <p className="t-callout muted center m-0 mb-3">{t('import.needs')}</p>}
          <Button block disabled={!canSave} onClick={() => void save()}>{busy ? t('import.reading') : summary ? t('import.saveOurs') : t('import.save')}</Button>
        </div>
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
            <Button className="sheet__actions" block onClick={() => setSheet(null)}>{t('import.validate')}</Button>
          </Sheet>
          <Sheet open={sheet === 'difficulty'} onClose={() => setSheet(null)} label={t('import.difficultyField')}>
            <SheetHeader title={t('import.difficultyField')} />
            <div className="chips">
              {DIFFICULTIES.map((d) => (
                <Chip key={d} pressed={form.difficulty === d} onClick={() => { update({ difficulty: d }); setSheet(null); }}>{t(`recipe.${d}`)}</Chip>
              ))}
            </div>
          </Sheet>
          <Sheet open={sheet === 'details'} onClose={() => setSheet(null)} label={t('import.details')}>
            <SheetHeader title={t('import.details')} subtitle={t('import.detailsSub')} />
            <div className="stack stack--lg">
              <div className="field">
                <span className="field__label">{t('import.tagsField')}</span>
                {form.pendingTags ? <Spinner /> : (
                  <TagEditor value={form.tags} tags={tagCatalog} onChange={(tags) => update({ tags })} />
                )}
              </div>
              <div className="field">
                <span className="field__label">{t('import.potsField')}</span>
                <Segmented label={t('import.potsField')} value={String(form.pots)} onChange={(v) => update({ pots: Number(v) })}
                  options={[1, 2, 3, 4].map((n) => ({ value: String(n), label: n === 4 ? '4+' : String(n) }))} />
              </div>
              <div className="list">
                <ListRow icon={<Icon name="flame" size={20} />} title={t('import.ovenField')}
                  trailing={<Switch checked={form.oven} label={t('import.ovenField')} onChange={(oven) => update({ oven })} />} />
              </div>
              <div className="field">
                <span className="field__label">{t('import.specialField')}</span>
                <div className="chips">
                  {SPECIAL_EQUIPMENT.map((item) => (
                    <Chip key={item} pressed={form.special.includes(item)} onClick={() => toggleSpecial(item)}>{t(`equipment.${item}`)}</Chip>
                  ))}
                </div>
              </div>
            </div>
            <Button className="sheet__actions" block onClick={() => setSheet(null)}>{t('import.done')}</Button>
          </Sheet>
        </>
      )}
      {!form && mode === 'link' && (
        <Link to="/recipes/new?mode=type" className="btn btn--text self-start" onClick={write}>
          {t('import.write')}
        </Link>
      )}
    </main>
  );
}

/** A big number with − and +, for minutes and servings. */
function BigStepper({ value, onChange, min, max, step, unit }: {
  value: number; onChange: (n: number) => void; min: number; max: number; step: number; unit: string;
}) {
  return (
    <div className="big-stepper">
      <button type="button" className="swipe-btn swipe-btn--small" aria-label="−" onClick={() => onChange(Math.max(min, value - step))}>
        <Icon name="minus" size={20} />
      </button>
      <label className="big-stepper__value">
        {/* Tapping the number opens the number pad. */}
        <input className="big-stepper__input" type="text" inputMode="numeric" pattern="[0-9]*" value={value === 0 ? '' : String(value)}
          placeholder="0" style={{ width: `${Math.max(1, String(value).length)}ch` }}
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            const n = Number(e.target.value.replace(/\D/g, '').slice(0, 3));
            onChange(Math.min(max, n));
          }}
          onBlur={() => value < min && onChange(min)} />
        {unit && <span className="big-stepper__unit"> {unit}</span>}
      </label>
      <button type="button" className="swipe-btn swipe-btn--small" aria-label="+" onClick={() => onChange(Math.min(max, value + step))}>
        <Icon name="plus" size={20} />
      </button>
    </div>
  );
}

const PRESETS = [10, 15, 20, 30, 45, 60, 90, 120];

/** The photo block at the top of the form: add one, or change it. */
function PhotoPicker({ image, onPick }: { image: string | null; onPick: (photo: Draft['photo']) => void }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const input = (
    <input type="file" accept="image/*" hidden onChange={async (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      setBusy(true);
      try {
        const blob = await shrinkPhoto(file);
        onPick({ blob, preview: URL.createObjectURL(blob) });
      } catch {
        toast(t('app.error'));
      } finally {
        setBusy(false);
      }
    }} />
  );
  if (image) {
    return (
      <div className="photo-pick photo-pick--set" style={imageStyle(image)}>
        <label className="glass-badge photo-pick__change">
          <Icon name="camera" size={16} /> {t('import.changePhoto')}
          {input}
        </label>
      </div>
    );
  }
  return (
    <label className="photo-pick">
      <span className="icon-tile photo-pick__tile"><Icon name="camera" size={22} /></span>
      <span className="headline">{busy ? t('app.loading') : t('import.addPhoto')}</span>
      <span className="t-callout muted">{t('import.addPhotoHint')}</span>
      {input}
    </label>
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
        <div className="stack">
          <span className="field__label">{t('import.prepShort')}</span>
          <BigStepper value={n(form.prep)} min={0} max={600} step={5} unit="min" onChange={(v) => update({ prep: String(v), minutes: '' })} />
          <span className="field__label">{t('import.cookShort')}</span>
          <BigStepper value={n(form.cook)} min={0} max={600} step={5} unit="min" onChange={(v) => update({ cook: String(v), minutes: '' })} />
        </div>
      ) : (
        <>
          <BigStepper value={total || 30} min={5} max={600} step={5} unit="min" onChange={(v) => update({ minutes: String(v) })} />
          <div className="chips chips--center">
            {PRESETS.map((m) => (
              <Chip key={m} pressed={total === m} onClick={() => update({ minutes: String(m) })}>{m >= 120 ? '2 h +' : label(m)}</Chip>
            ))}
          </div>
        </>
      )}
      <div className="list mt-6">
        <ListRow title={t('import.split')} meta={t('import.splitHint')}
          trailing={<Switch checked={split} label={t('import.split')} onChange={(v) => {
            setSplit(v);
            if (!v) update({ minutes: String(total || 30), prep: '', cook: '' });
          }} />} />
      </div>
      <Button className="sheet__actions" block onClick={() => { if (!total && !split) update({ minutes: '30' }); onDone(); }}>{t('import.validate')}</Button>
    </>
  );
}
