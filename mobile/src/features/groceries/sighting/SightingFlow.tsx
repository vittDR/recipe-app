// A price check ("relevé", design handoff "Prix manquants", screens 10–18),
// opened from an item's sheet on Groceries: how it's sold (packaged with a
// barcode, or loose), the barcode, then one form: the photo of the price
// (always needed: the barcode only says which product), the price read from
// it on the phone and checked by the person, the store picked from a list,
// today's date. Sent to Open Prices under Dineamite's account by the
// price-sightings function; "Use this price for my household" sets Your
// price at the same time. The steps slide in from the right, and back out;
// the first one comes up with the sheet, without sliding.
//
// Only for the shared catalogue's items with a price category (what Open
// Prices files loose prices under); loose only for what's priced by the kg
// or the piece (Open Prices has no price per litre).
import { useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Reanimated, {
  Easing, LayoutAnimationConfig, useSharedValue, withTiming,
  type EntryAnimationsValues, type ExitAnimationsValues, type LayoutAnimation,
} from 'react-native-reanimated';
import { Image } from 'expo-image';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { extractTextFromImage, isSupported as ocrSupported } from 'expo-text-extractor';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { perUnitOfPack, priceFromText, priceUnitOf, type PriceUnit } from '@logic/prices.ts';
import type { Product } from '@logic/products.ts';
import { DAILY_SIGHTINGS, OPEN_FOOD_FACTS_TERMS_URL, OPEN_PRICES_APP_URL, otherProduct, type ScannedProduct, type Store } from '@logic/sightings.ts';
import { useI18n } from '@platform/i18n';
import { lookUpBarcode, rememberStore, sendSighting, SightingLimit } from '@shared/lib/householdPrices.ts';
import type { Prices } from '@shared/lib/prices.ts';
import * as WebBrowser from 'expo-web-browser';
import { Button, confirmSheet, Icon, IconTile, Press, Switch, T, toast, ToastHost } from '@/components/ui.tsx';
import { useStill } from '@/lib/motion.ts';
import { radius, space, type, useTheme } from '@/theme/index.tsx';
import { CameraStep } from './CameraStep.tsx';
import { StorePicker } from './StorePicker.tsx';

type Step = 'type' | 'scan' | 'form' | 'photo' | 'store';

/** How long a step takes to slide in or out. */
const SLIDE_MS = 260;
const SLIDE_EASING = Easing.out(Easing.cubic);
/** The headers' height, so a toast shows under the back button, not over it. */
const HEADER = 48;

/** Long side of the photo sent: the price stays readable, the upload small. */
const PHOTO_SIDE = 1600;

async function preparePhoto(uri: string): Promise<{ uri: string; base64: string }> {
  const source = await ImageManipulator.manipulate(uri).renderAsync();
  const scale = Math.min(1, PHOTO_SIDE / Math.max(source.width, source.height));
  const image = scale < 1
    ? await ImageManipulator.manipulate(source).resize({ width: Math.round(source.width * scale), height: Math.round(source.height * scale) }).renderAsync()
    : source;
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.8, base64: true });
  return { uri: saved.uri, base64: saved.base64 ?? '' };
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function SightingFlow({ product, name, prices, onDone }: {
  product: Product;
  /** The item's name as the list shows it. */
  name: string;
  prices: Prices;
  /** Closes the flow; `sent` when the check went out. */
  onDone: (sent: boolean) => void;
}) {
  const { t, locale } = useI18n();
  const { c } = useTheme();
  const still = useStill();
  const insets = useSafeAreaInsets();
  const unit: PriceUnit = priceUnitOf(product.price_unit, product.default_unit);
  const looseOk = unit === 'kg' || unit === 'piece';

  const [steps, setSteps] = useState<Step[]>([looseOk ? 'type' : 'scan']);
  // Which way the steps slide: 1 forward, -1 back. A shared value, read on the
  // UI thread when a step leaves: a prop would be the leaving step's last
  // render, from before the move, so it slid out the wrong way.
  const direction = useSharedValue(1);
  const step = steps[steps.length - 1];
  const go = (s: Step) => {
    direction.value = 1;
    setSteps((xs) => [...xs, s]);
  };
  const back = () => {
    direction.value = -1;
    if (steps.length <= 1) onDone(false);
    else setSteps((xs) => xs.slice(0, -1));
  };
  /** Replaces the whole history (a scan done, a kind changed). */
  const reset = (xs: Step[]) => {
    direction.value = 1;
    setSteps(xs);
  };

  const [kind, setKind] = useState<'packaged' | 'loose' | null>(looseOk ? null : 'packaged');
  const [scanned, setScanned] = useState<ScannedProduct | null>(null);
  const [looking, setLooking] = useState(false);
  const [photo, setPhoto] = useState<{ uri: string; base64: string } | null>(null);
  const [priceText, setPriceText] = useState('');
  const [fromPhoto, setFromPhoto] = useState(false);
  const [store, setStore] = useState<Store | null>(null);
  const [useForHousehold, setUseForHousehold] = useState(true);
  const [sending, setSending] = useState(false);

  const price = Number(priceText.replace(',', '.').replace(/[^0-9.]/g, ''));
  const priceOk = price > 0 && price < 100000;
  const unitPrice = !priceOk ? null : kind === 'loose' ? price : perUnitOfPack(price, scanned?.quantity, scanned?.quantityUnit, unit);
  const perUnit = (v: number) => `${prices.formatOne(v)} / ${t(`prices.per.${unit}`)}`;
  const ready = !!photo && priceOk && !!store && !!kind && !sending;

  const scannedCode = async (code: string) => {
    setKind('packaged');
    setLooking(true);
    reset(looseOk ? ['type', 'form'] : ['form']);
    let found: ScannedProduct;
    try {
      found = await lookUpBarcode(code);
    } catch {
      found = { barcode: code, name: null, image: null, quantity: null, quantityUnit: null };
    }
    setScanned(found);
    setLooking(false);
    // Another product than the item (a skyr for thyme): its price would go to
    // the wrong item. Open Food Facts' categories can be incomplete, so it's
    // a question, not a refusal.
    if (otherProduct(found, product.price_category)) {
      const rescan = await confirmSheet(t('sighting.otherTitle', { name }), {
        detail: t('sighting.otherBody', { name, product: found.name ?? t('sighting.unknownProduct', { code }) }),
        confirmLabel: t('sighting.rescan'), cancelLabel: t('sighting.keepProduct'),
      });
      if (rescan) {
        setScanned(null);
        reset(looseOk ? ['type', 'scan'] : ['scan']);
      }
    }
  };

  // The photo is published, so it must be a shelf tag: one with no price
  // readable on it (a face, a room, anything else) is refused on the phone,
  // and the camera stays open for another try. The flow only runs where the
  // phone can read text (the web goes to Open Prices instead).
  const tookPhoto = async (uri: string) => {
    try {
      const p = await preparePhoto(uri);
      const lines = ocrSupported ? await extractTextFromImage(p.uri).catch(() => [] as string[]) : [];
      const read = priceFromText(lines, kind === 'loose' ? (unit === 'kg' ? 'kg' : 'piece') : 'pack');
      if (read === null) {
        toast(t('sighting.noPriceRead'));
        return;
      }
      setPhoto(p);
      setPriceText(new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false }).format(read));
      setFromPhoto(true);
      direction.value = -1;
      setSteps((xs) => xs.slice(0, -1));
    } catch {
      toast(t('sighting.error'));
    }
  };

  const send = async () => {
    if (!ready || !photo || !store || !kind) return;
    // The licence, once more, right before the photo leaves the phone.
    const ok = await confirmSheet(t('sighting.publishTitle'), {
      confirmLabel: t('sighting.publish'), detail: t('sighting.publishBody'),
      link: { label: t('sighting.publishTerms'), url: OPEN_FOOD_FACTS_TERMS_URL },
    });
    if (!ok) return;
    setSending(true);
    try {
      const status = await sendSighting({
        product_id: product.id, kind, barcode: kind === 'packaged' ? scanned?.barcode ?? null : null,
        price, price_per: kind === 'loose' ? (unit === 'kg' ? 'kg' : 'piece') : null,
        unit_price: unitPrice, store, date: today(), photo: photo.base64, use_for_household: useForHousehold && unitPrice !== null,
      });
      rememberStore(store);
      toast(t(status === 'sent' ? 'sighting.sent' : status === 'held' ? 'sighting.held' : 'sighting.failed'));
      onDone(status === 'sent');
    } catch (e) {
      setSending(false);
      if (e instanceof SightingLimit) {
        if (await offerOpenPrices(t('sighting.limitTitle'), t('sighting.limitBody', { count: DAILY_SIGHTINGS }), t('sighting.openPrices'))) onDone(false);
      } else {
        toast(t('sighting.error'));
      }
    }
  };

  // --- steps ------------------------------------------------------------------

  const sheetHeader = (
    <View style={[styles.header, { paddingTop: space(4) }]}>
      {steps.length > 1
        ? <Press onPress={back} accessibilityLabel={t('sighting.back')} hitSlop={8} style={styles.headerButton}><Icon name="back" size={22} color={c.ink} /></Press>
        : <Press onPress={() => onDone(false)} accessibilityLabel={t('sighting.close')} hitSlop={8} style={styles.headerButton}><Icon name="x" size={22} color={c.ink} /></Press>}
      <T weight="600" style={{ fontSize: 16 }} accessibilityRole="header">{t('sighting.title')}</T>
      <View style={styles.headerButton} />
    </View>
  );
  const sheet = (children: ReactNode) => (
    <View style={{ flex: 1, backgroundColor: c.paper }}>
      {sheetHeader}
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space(7), paddingBottom: insets.bottom + space(8), gap: space(4) }}>
        {children}
      </ScrollView>
    </View>
  );

  let body: ReactNode;
  if (step === 'scan' || step === 'photo') {
    body = (
      <CameraStep mode={step === 'scan' ? 'scan' : 'photo'} onBack={back}
        onBarcode={(code) => void scannedCode(code)} onPhoto={tookPhoto}
        onSkip={looseOk ? () => {
          setKind('loose');
          setScanned(null);
          reset(['type', 'form', 'photo']);
        } : undefined} />
    );
  } else if (step === 'type') {
    body = sheet(
      <>
        <T v="title-s" style={{ fontSize: 24, lineHeight: 30, marginBottom: space(2) }}>{t('sighting.typeTitle')}</T>
        <Option icon="barcode" tone="sage" title={t('sighting.packaged')} sub={t('sighting.packagedSub')} onPress={() => go('scan')} />
        <Option icon="leaf" tone="plain" title={t('sighting.loose')} sub={t('sighting.looseSub')} onPress={() => {
          setKind('loose');
          setScanned(null);
          reset(['type', 'form', 'photo']);
        }} />
      </>,
    );
  } else if (step === 'store') {
    body = sheet(<StorePicker onPick={(s) => {
      setStore(s);
      back();
    }} />);
  } else {
    body = sheet(
      <>
        {/* What's priced */}
        <View style={[styles.card, styles.row, { backgroundColor: c.surface, paddingVertical: space(4) }]}>
          {kind === 'packaged' && scanned?.image
            ? <Image source={{ uri: scanned.image }} style={styles.thumb} contentFit="cover" accessibilityIgnoresInvertColors />
            : <IconTile name={kind === 'packaged' ? 'barcode' : 'leaf'} tone={kind === 'packaged' ? 'sage' : 'plain'} />}
          <View style={{ flex: 1, gap: 2 }}>
            {looking ? <T v="callout" color="muted">{t('sighting.looking')}</T> : (
              <T weight="600" numberOfLines={2}>
                {kind === 'loose' ? t('sighting.looseName', { name }) : scanned?.name ?? t('sighting.unknownProduct', { code: scanned?.barcode ?? '' })}
              </T>
            )}
            {kind === 'packaged' && <T v="footnote" color="muted">{t('sighting.ingredient', { name })}</T>}
          </View>
          {kind === 'loose' && looseOk
            ? <Button small variant="text" onPress={() => reset(['type'])} style={{ paddingHorizontal: 0 }}>{t('sighting.change')}</Button>
            : !looking && <Icon name="check" size={20} color={c['sage-strong']} />}
        </View>

        {/* The check */}
        <View style={[styles.card, { backgroundColor: c.surface }]}>
          {photo ? (
            <View style={[styles.row, styles.line]}>
              <Image source={{ uri: photo.uri }} style={styles.thumb} contentFit="cover" accessibilityIgnoresInvertColors />
              <T style={{ flex: 1 }}>{t('sighting.photoDone')}</T>
              <Press onPress={() => go('photo')} accessibilityLabel={t('sighting.retake')}
                style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: c['accent-tile'], alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="reset" size={18} color={c['accent-text']} />
              </Press>
            </View>
          ) : (
            <Press onPress={() => go('photo')} accessibilityLabel={t('sighting.photo')}
              style={[styles.slot, { borderColor: c['accent-border'], backgroundColor: c['accent-tile'] }]}>
              <Icon name="camera" size={24} color={c['accent-text']} />
              <View style={{ flex: 1 }}>
                <T weight="600" color="accent-text">{t('sighting.photo')}</T>
                <T v="footnote" color="muted">{t('sighting.photoSub')}</T>
              </View>
            </Press>
          )}

          <View style={[styles.row, styles.line, styles.divider, { borderTopColor: c.line, opacity: photo ? 1 : 0.5 }]}>
            <View style={{ flex: 1, gap: 2 }}>
              <T>{t('sighting.price')}</T>
              {photo && <T v="footnote" color="muted">{t(fromPhoto ? 'sighting.priceOcr' : 'sighting.priceType')}</T>}
            </View>
            <View style={{ alignItems: 'flex-end', gap: 2 }}>
              <View style={[styles.field, { borderColor: photo ? c['accent-border'] : c.line, backgroundColor: c.surface }]}>
                <TextInput value={priceText} onChangeText={(v) => {
                  setPriceText(v);
                  setFromPhoto(false);
                }} editable={!!photo} keyboardType="decimal-pad" placeholder="0,00" placeholderTextColor={c.faint}
                  accessibilityLabel={t('sighting.price')}
                  style={[type.body, { color: c.ink, fontWeight: '600', minWidth: 56, textAlign: 'right', padding: 0 }]} />
                <T v="callout" color="muted">{prices.symbol}</T>
              </View>
              {kind === 'loose' && <T v="footnote" color="muted">{t(unit === 'kg' ? 'sighting.perKg' : 'sighting.perPiece')}</T>}
              {kind === 'packaged' && unitPrice !== null && <T v="footnote" color="muted">{t('sighting.perUnit', { price: perUnit(unitPrice) })}</T>}
            </View>
          </View>

          <Press onPress={() => go('store')} accessibilityLabel={t('sighting.store')}>
            <View style={[styles.row, styles.line, styles.divider, { borderTopColor: c.line }]}>
              <T style={{ flex: 1 }}>{t('sighting.store')}</T>
              <T weight={store ? '600' : '400'} color={store ? 'ink' : 'faint'} numberOfLines={1} style={{ flexShrink: 1 }}>
                {store?.name ?? t('sighting.choose')}
              </T>
              <Icon name="chevron" size={16} color={c.faint} />
            </View>
          </Press>

          <View style={[styles.row, styles.line, styles.divider, { borderTopColor: c.line }]}>
            <T style={{ flex: 1 }}>{t('sighting.date')}</T>
            <T weight="600">{t('sighting.today')}</T>
          </View>
        </View>

        <View style={[styles.row, { paddingHorizontal: space(1) }]}>
          <T style={{ flex: 1 }}>{t('sighting.useForHousehold')}</T>
          <Switch checked={useForHousehold && (unitPrice !== null || !priceOk)} disabled={priceOk && unitPrice === null}
            onChange={setUseForHousehold} label={t('sighting.useForHousehold')} />
        </View>

        <T v="footnote" color="muted" style={{ marginHorizontal: space(1) }}>{t('sighting.shareNote')}</T>
        <Button block disabled={!ready} onPress={() => void send()}>
          {t('sighting.send')}
        </Button>
      </>,
    );
  }

  // Both read the direction when they run, so the step coming in and the one
  // going out always slide the same way.
  const enter = (v: EntryAnimationsValues): LayoutAnimation => {
    'worklet';
    return {
      initialValues: { transform: [{ translateX: direction.value * v.windowWidth }] },
      animations: { transform: [{ translateX: withTiming(0, { duration: SLIDE_MS, easing: SLIDE_EASING }) }] },
    };
  };
  const exit = (v: ExitAnimationsValues): LayoutAnimation => {
    'worklet';
    return {
      initialValues: { transform: [{ translateX: 0 }] },
      animations: { transform: [{ translateX: withTiming(-direction.value * v.windowWidth, { duration: SLIDE_MS, easing: SLIDE_EASING }) }] },
    };
  };
  return (
    <View style={{ flex: 1, overflow: 'hidden', backgroundColor: c.paper }}>
      {/* The first step rises with the sheet: sliding it in too made it come in diagonally. */}
      <LayoutAnimationConfig skipEntering>
        <Reanimated.View key={`${steps.length}:${step}`} entering={still ? undefined : enter} exiting={still ? undefined : exit}
          style={StyleSheet.absoluteFill}>
          {body}
        </Reanimated.View>
      </LayoutAnimationConfig>
      {/* The sheet covers the app's toasts: its own show over it, the camera included. */}
      <ToastHost offset={HEADER} />
    </View>
  );
}

/** One way it's sold: an icon tile, a title and a line, a chevron. */
function Option({ icon, tone, title, sub, onPress }: {
  icon: 'barcode' | 'leaf'; tone: 'sage' | 'plain'; title: string; sub: string; onPress: () => void;
}) {
  const { c } = useTheme();
  return (
    <Press onPress={onPress} accessibilityLabel={title}>
      <View style={[styles.card, styles.row, { backgroundColor: c.surface, paddingVertical: space(5) }]}>
        <View style={{ width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center',
          backgroundColor: tone === 'sage' ? c['sage-soft'] : c.sunken }}>
          <Icon name={icon} size={22} color={tone === 'sage' ? c['sage-strong'] : c['ink-2']} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <T weight="600" style={{ fontSize: 16.5 }}>{title}</T>
          <T v="callout" color="muted">{sub}</T>
        </View>
        <Icon name="chevron" size={18} color={c.faint} />
      </View>
    </Press>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space(5), paddingBottom: space(4) },
  headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  card: { borderRadius: radius.xl, paddingHorizontal: space(5) },
  row: { flexDirection: 'row', alignItems: 'center', gap: space(4) },
  line: { minHeight: 56, paddingVertical: space(3) },
  divider: { borderTopWidth: StyleSheet.hairlineWidth },
  thumb: { width: 44, height: 44, borderRadius: 10 },
  slot: { flexDirection: 'row', alignItems: 'center', gap: space(4), marginVertical: space(4), padding: space(4), borderRadius: radius.lg, borderWidth: 1.5, borderStyle: 'dashed' },
  field: { flexDirection: 'row', alignItems: 'center', gap: space(1), height: 34, paddingHorizontal: space(3), borderRadius: 10, borderWidth: 1.6 },
});

/**
 * Past the day's checks, and on the web (no text reading to check the photo),
 * the person is sent to the Open Prices app instead. True when they went.
 */
export async function offerOpenPrices(title: string, body: string, label: string): Promise<boolean> {
  const go = await confirmSheet(title, { confirmLabel: label, detail: body });
  if (go) await WebBrowser.openBrowserAsync(OPEN_PRICES_APP_URL).catch(() => undefined);
  return go;
}
