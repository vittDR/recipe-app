// Adding a recipe, shared by both apps (web screens/recipes/Import.tsx, the
// native app's app/recipes/new.tsx, the reference): read a link (the
// import-recipe edge function reads the page's structured data) or type it,
// the draft and its lines and tags matched once the catalogues have loaded,
// and the save. The photo is the platform's: a Blob on the web, a picked file
// on the phone, uploaded by `upload`. Platform-free.
import { useEffect, useRef, useState } from 'react';
import type { Difficulty } from '@logic/facets.ts';
import { useCatalog } from '@platform/hooks';
import { useI18n } from '@platform/i18n';
import { useSession } from '@platform/session';
import { callFunction } from '@platform/supabase';
import { draftFromLine, type DraftIngredient } from './draftIngredient.ts';
import { useGroceryCatalog } from './products.ts';
import { useTags } from './tags.ts';

export interface Draft<P> {
  title: string;
  servings: string;
  minutes: string;
  prep: string;
  cook: string;
  ingredients: DraftIngredient[];
  /** Lines read from the page, matched once the catalogue has loaded. */
  pendingLines: string[] | null;
  steps: string[];
  /** Tag names; new words become the household's own tags on save. */
  tags: string[];
  /** Tags read from the page, matched once the tag catalogue has loaded. */
  pendingTags: string[] | null;
  source_url: string | null;
  source_type: 'web' | 'instagram' | 'tiktok' | 'typed';
  /** Who posted it ("@name" for Instagram and TikTok), shown as the source. */
  source_name: string | null;
  image_url: string | null;
  /** A photo picked on the device, shrunk, uploaded on save. */
  photo: P | null;
  language: string | null;
  difficulty: Difficulty | null;
  /** 0 = not said. */
  pots: number;
  oven: boolean;
  special: string[];
}

/** "myblog.com" from a page's address, for a notice. */
function siteName(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** Where a link is from, for a recipe typed in after its page couldn't be read. */
function sourceOf(link: string): Draft<never>['source_type'] {
  if (/(^|\.)(instagram\.com|instagr\.am)\//.test(link.replace(/^https?:\/\//, ''))) return 'instagram';
  if (/(^|\.)tiktok\.com\//.test(link.replace(/^https?:\/\//, ''))) return 'tiktok';
  return 'web';
}

const EMPTY: Draft<never> = {
  title: '', servings: '2', minutes: '', prep: '', cook: '', ingredients: [], pendingLines: null, steps: [], tags: [], pendingTags: null,
  source_url: null, source_type: 'typed', source_name: null, image_url: null, photo: null, language: null,
  difficulty: null, pots: 0, oven: false, special: [],
};

interface Preview {
  title: string;
  ingredients: string[];
  steps: string[];
  servings: number | null;
  totalMin: number | null;
  prepMin: number | null;
  cookMin: number | null;
  imageUrl: string | null;
  tags: string[];
  language: string | null;
  source_url: string;
  source_type: 'web' | 'instagram' | 'tiktok';
  source_name?: string | null;
  /** Read from a caption loosely or by AI: worth a look before saving. */
  check?: boolean;
  /** The recipe page the post's caption linked to, when the recipe was read from there. */
  linked_url?: string | null;
}

export interface RecipeImportOptions<P> {
  /** Typing from the start (?mode=type), and a link shared to the app (?url= or ?text=). */
  startTyping: boolean;
  startUrl: string;
  /** Uploads a picked photo; its public URL. */
  upload: (householdId: string, photo: P) => Promise<string>;
  /** Saved (a haptic). */
  onSaved?: () => void;
  toast: (message: string) => void;
}

export function useRecipeImport<P>({ startTyping, startUrl, upload, onSaved, toast }: RecipeImportOptions<P>) {
  const { t, tn, locale } = useI18n();
  const { household } = useSession();
  const { data: catalog } = useGroceryCatalog(household!.id);
  const ingredientCatalog = useCatalog();
  const { tags: tagCatalog, reload: reloadTags } = useTags(household!.id);
  const [mode, setMode] = useState<'link' | 'type'>(startTyping ? 'type' : 'link');
  // A link's recipe shows as a summary first; the full form on request.
  const [reviewing, setReviewing] = useState(false);
  const [saved, setSaved] = useState<{ id: string; title: string; image: string | null; facts: string } | null>(null);
  const [url, setUrl] = useState(startUrl);
  const [draft, setDraft] = useState<Draft<P> | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const read = async () => {
    setBusy(true);
    setNotice(null);
    const link = url.match(/https?:\/\/\S+/)?.[0] ?? url.trim();
    try {
      const { recipe } = await callFunction<{ recipe: Preview }>('import-recipe', { action: 'preview', url: link });
      setDraft({
        ...EMPTY,
        title: recipe.title,
        servings: String(recipe.servings ?? 2),
        minutes: recipe.totalMin ? String(recipe.totalMin) : '',
        prep: recipe.prepMin ? String(recipe.prepMin) : '',
        cook: recipe.cookMin ? String(recipe.cookMin) : '',
        pendingLines: recipe.ingredients,
        steps: recipe.steps,
        pendingTags: recipe.tags,
        source_url: recipe.source_url,
        source_type: recipe.source_type,
        source_name: recipe.source_name ?? null,
        image_url: recipe.imageUrl,
        language: recipe.language,
      });
      if (recipe.check) setNotice(t('import.checkCaption'));
      else if (recipe.linked_url) setNotice(t('import.fromLinkedPage', { site: siteName(recipe.linked_url) }));
    } catch (e) {
      const code = e instanceof Error ? e.message : '';
      if (code === 'no_recipe_data' || code === 'no_caption_recipe') {
        setNotice(t(code === 'no_caption_recipe' ? 'import.noCaptionRecipe' : 'import.noData'));
        setDraft({ ...EMPTY, source_url: link, source_type: sourceOf(link) });
        setMode('type');
        setReviewing(true);
      } else {
        setNotice(t('import.fetchFailed'));
      }
    } finally {
      setBusy(false);
    }
  };

  // A link shared from another app (Instagram, TikTok, a browser) is read straight away.
  const autoRead = useRef(false);
  useEffect(() => {
    if (autoRead.current || mode !== 'link' || !/https?:\/\//.test(startUrl)) return;
    autoRead.current = true;
    void read();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Imported lines arrive pre-matched: exact matches, suggestions to check, new items.
  useEffect(() => {
    if (!draft?.pendingLines || !catalog || !ingredientCatalog) return;
    // Functional: the tags effect below may update the same draft in this commit.
    setDraft((d) => (d?.pendingLines
      ? { ...d, pendingLines: null, ingredients: d.pendingLines.map((l) => l.trim()).filter(Boolean).map((l) => draftFromLine(l, catalog, ingredientCatalog)) }
      : d));
  }, [draft, catalog, ingredientCatalog]);

  // Page tags in any language land on catalogue tags; ingredients and filler words go.
  useEffect(() => {
    if (!draft?.pendingTags || !tagCatalog) return;
    setDraft((d) => (d?.pendingTags ? { ...d, pendingTags: null, tags: tagCatalog.normalise(d.pendingTags).tags } : d));
  }, [draft, tagCatalog]);

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setNotice(null);
    const minutes = (s: string) => (s.trim() && Number(s) >= 0 ? Math.round(Number(s)) : null);
    try {
      const imageUrl = draft.photo ? await upload(household!.id, draft.photo) : draft.image_url;
      const res = await callFunction<{ recipe_id: string; unknown_ingredients: string[] }>('import-recipe', {
        action: 'save',
        recipe: {
          title: draft.title,
          source_type: draft.source_type,
          source_url: draft.source_url,
          source_name: draft.source_name,
          image_url: imageUrl,
          servings: Number(draft.servings) || 2,
          total_min: minutes(draft.minutes),
          prep_min: minutes(draft.prep),
          cook_min: minutes(draft.cook),
          steps: draft.steps.map((s) => s.trim()).filter(Boolean),
          tags: draft.tags,
          language: draft.language ?? locale,
          difficulty: draft.difficulty,
          equipment: draft.pots || draft.oven || draft.special.length
            ? { pots: draft.pots, oven: draft.oven, special: draft.special } : null,
          // The item each line is: chosen, matched (suggestions count as accepted), or new.
          ingredients: draft.ingredients.map((i) => ({
            text: i.text, original_text: i.original_text ?? null, guessed: i.guessed,
            product_id: i.product_id, new_item: i.match === 'new',
          })),
        },
      });
      void reloadTags();
      onSaved?.();
      if (res.unknown_ingredients.length) toast(t('import.unknown', { items: res.unknown_ingredients.slice(0, 3).join(', ') }));
      setSaved({
        id: res.recipe_id, title: draft.title, image: imageUrl,
        facts: [minutes(draft.minutes) != null && t('swipe.minutes', { n: minutes(draft.minutes)! }),
          draft.difficulty && t(`recipe.${draft.difficulty}`), tn('import.people', Number(draft.servings) || 2)].filter(Boolean).join(' · '),
      });
      setBusy(false);
    } catch (e) {
      setNotice(e instanceof Error && e.message === 'already_imported' ? t('import.already') : t('app.error'));
      setBusy(false);
    }
  };

  const form: Draft<P> | null = draft ?? (mode === 'type' ? EMPTY : null);
  const update = (patch: Partial<Draft<P>>) => setDraft((d) => ({ ...(d ?? EMPTY), ...patch }));
  const toggleSpecial = (item: string) => update({
    special: form!.special.includes(item) ? form!.special.filter((x) => x !== item) : [...form!.special, item],
  });
  /** Typing a recipe from scratch. */
  const write = () => {
    setMode('type');
    setDraft(EMPTY);
  };
  /** After a save: another one, from a link. */
  const another = () => {
    setSaved(null);
    setDraft(null);
    setReviewing(false);
    setUrl('');
    setMode('link');
  };

  const minutesOf = (s: string) => Number(s) || 0;
  const total = form ? minutesOf(form.minutes) || minutesOf(form.prep) + minutesOf(form.cook) : 0;
  const canSave = !!form && !busy && !!form.title.trim() && form.ingredients.length > 0;
  const toCheck = form ? form.ingredients.filter((i) => i.match === 'close' || (i.match === 'new' && i.suggestion_id)).length : 0;
  const summary = !!draft?.source_url && !reviewing && mode === 'link';

  return {
    catalog, tagCatalog, mode, setMode, reviewing, setReviewing, saved, url, setUrl, draft, busy, notice,
    read, save, form, update, toggleSpecial, write, another, total, canSave, toCheck, summary,
  };
}
