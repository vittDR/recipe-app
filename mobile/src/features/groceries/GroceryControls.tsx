// Small pieces of the Groceries tab, as on the web (web/src/components/GroceryControls.tsx):
// the + / [quantity unit ▾] [trash] module, the amount sheet (unit pills over
// a keypad), swipe to remove, the sync icon and the bold match in search results.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Pressable, ScrollView, Text, View, type ScrollViewInstance, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';
import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { GROCERY_UNITS } from '@logic/products.ts';
import { useI18n } from '@platform/i18n';
import type { SyncStatus } from '@web/lib/listQueue.ts';
import { useAmount } from '@web/lib/units.ts';
import { Button, Chip, Icon, IconButton, Input, Press, Sheet, SheetHeader, T } from '@/components/ui.tsx';
import { radius, space, type, useTheme } from '@/theme/index.tsx';

/** The amount of an item on the list, edited in place. */
export interface Amount {
  quantity: number | null;
  unit: string | null;
}

/** A light tap, like navigator.vibrate on the web. */
export function tick() {
  void Haptics.selectionAsync().catch(() => undefined);
}

/**
 * + when the item isn't on the list; once it is, the module that edits it.
 * Fixed size: it never shrinks, the name next to it wraps instead.
 */
export function AmountControl({
  name,
  amount,
  units,
  onAdd,
  onChange,
  onRemove,
  allUnits,
}: {
  name: string;
  /** Null: not on the list. */
  amount: Amount | null;
  /** Units to suggest first. */
  units: string[];
  onAdd: () => void;
  onChange: (a: Amount) => void;
  onRemove: () => void;
  /** Every unit offered, and no custom ones (recipe lines); default: the list's units plus custom ones. */
  allUnits?: readonly string[];
}) {
  const { t } = useI18n();
  const { c } = useTheme();
  const { number, unitLabel } = useAmount();
  const [editing, setEditing] = useState(false);

  if (!amount) {
    return (
      <Press onPress={onAdd} accessibilityLabel={t('groceries.addNamed', { name })} hitSlop={4}
        style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: c['accent-soft'] }}>
        <Icon name="plus" size={20} color={c['accent-text']} />
      </Press>
    );
  }
  const box: ViewStyle = { minHeight: 34, paddingHorizontal: space(3), borderRadius: radius.sm, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center' };
  return (
    <View accessibilityLabel={name}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space(1), padding: 3, borderRadius: radius.md, backgroundColor: c['accent-soft'], flexShrink: 0 }}>
      <Press onPress={() => setEditing(true)} accessibilityLabel={t('groceries.amountOf', { name })}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space(1) }}>
        <View style={[box, { minWidth: 34 }]}>
          <T v="callout" weight="600">{amount.quantity === null ? '–' : number(amount.quantity)}</T>
        </View>
        <View style={[box, { flexDirection: 'row', gap: space(1) }]}>
          <T v="callout" weight="600">{amount.unit ? unitLabel(amount.unit, amount.quantity) : '–'}</T>
          <Icon name="caret" size={14} color={c.muted} />
        </View>
      </Press>
      <Press onPress={onRemove} accessibilityLabel={t('groceries.removeItem')} hitSlop={4}
        style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="trash" size={18} color={c['accent-text']} />
      </Press>
      <AmountSheet open={editing} title={t('groceries.amountOf', { name })} value={amount} units={units} allUnits={allUnits}
        onClose={() => setEditing(false)} onDone={(a) => { setEditing(false); onChange(a); }} />
    </View>
  );
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'sep', '0', 'back'] as const;
const CUSTOM_UNITS_KEY = 'dineamite.customUnits';

const readCustomUnits = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(CUSTOM_UNITS_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((u): u is string => typeof u === 'string') : [];
  } catch {
    return [];
  }
};
const writeCustomUnits = (units: string[]) => {
  try {
    localStorage.setItem(CUSTOM_UNITS_KEY, JSON.stringify(units));
  } catch {
    // storage unavailable: the new unit lasts until the sheet closes
  }
};

/**
 * Quantity and unit in one sheet: the units as pills (the item's suggested
 * ones first, then the rest, then "New unit"), and the keypad under them.
 * Decimals allowed, empty = no quantity.
 */
export function AmountSheet({ open, title, value, units, allUnits, onClose, onDone }: {
  open: boolean;
  title: string;
  value: Amount;
  /** Units to suggest first. */
  units: string[];
  /** Every unit offered, and no custom ones; default: the list's units plus custom ones. */
  allUnits?: readonly string[];
  onClose: () => void;
  onDone: (a: Amount) => void;
}) {
  const { t, locale } = useI18n();
  const { c, shadow } = useTheme();
  const { unitLabel } = useAmount();
  const sep = locale === 'fr' ? ',' : '.';
  const [text, setText] = useState('');
  const [unit, setUnit] = useState<string | null>(null);
  // The current amount shows until the first key, which replaces it.
  const [fresh, setFresh] = useState(true);
  const [custom, setCustom] = useState<string[]>([]);
  const [naming, setNaming] = useState(false);
  const [newUnit, setNewUnit] = useState('');
  useEffect(() => {
    if (open) {
      setText(value.quantity === null ? '' : String(value.quantity).replace('.', sep));
      setUnit(value.unit);
      setFresh(true);
      setCustom(readCustomUnits());
      setNaming(false);
      setNewUnit('');
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // The chosen unit in view, also when it's far down the row.
  const pillsRef = useRef<ScrollViewInstance>(null);
  const pillX = useRef(new Map<string, { x: number; w: number }>());
  const rowWidth = useRef(0);
  const centre = () => {
    const at = unit ? pillX.current.get(unit) : undefined;
    if (at) pillsRef.current?.scrollTo({ x: Math.max(0, at.x - (rowWidth.current - at.w) / 2), animated: false });
  };
  useEffect(centre, [open, unit, naming]);

  const pills = allUnits
    ? [...new Set([...units.filter((u) => allUnits.includes(u)), ...allUnits, ...(unit ? [unit] : [])])]
    : [...new Set([...units, ...GROCERY_UNITS, ...custom, ...(unit ? [unit] : [])])];

  const press = (k: (typeof KEYS)[number]) => {
    tick();
    const s = fresh && k !== 'back' ? '' : text;
    setFresh(false);
    if (k === 'back') setText(s.slice(0, -1));
    else if (k === 'sep') setText(s.includes(sep) ? s : `${s || '0'}${sep}`);
    else setText((s === '0' ? k : `${s}${k}`).slice(0, 7));
  };
  const addUnit = () => {
    const u = newUnit.trim().toLowerCase();
    if (!u) return;
    if (!pills.includes(u)) {
      const next = [...custom, u];
      setCustom(next);
      writeCustomUnits(next);
    }
    setUnit(u);
    setNaming(false);
    setNewUnit('');
  };
  const parsed = text ? Number(text.replace(',', '.')) : null;
  const done = () => onDone({ quantity: parsed !== null && Number.isFinite(parsed) && parsed > 0 ? parsed : null, unit });
  const quantity = parsed !== null && Number.isFinite(parsed) ? parsed : null;

  return (
    <Sheet open={open} onClose={onClose} label={title}>
      <SheetHeader title={title} />
      <Text accessibilityLiveRegion="polite" style={[type['title-l'], { color: c.ink, textAlign: 'center', marginBottom: space(5) }]}>
        {text || '–'}{unit ? <Text style={[type['title-s'], { color: c.muted }]}> {unitLabel(unit, quantity)}</Text> : null}
      </Text>
      {naming ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), marginBottom: space(5) }}>
          <Input value={newUnit} placeholder={t('groceries.customUnitPlaceholder')} accessibilityLabel={t('groceries.newUnit')}
            autoFocus returnKeyType="done" autoCapitalize="none" onChangeText={setNewUnit} onSubmitEditing={addUnit}
            style={{ flex: 1 }} />
          <IconButton name="check" filled label={t('groceries.newUnit')} onPress={addUnit} color={newUnit.trim() ? c['accent-text'] : c.faint} />
        </View>
      ) : (
        <ScrollView ref={pillsRef} horizontal showsHorizontalScrollIndicator={false} accessibilityLabel={t('groceries.unit')}
          onLayout={(e) => { rowWidth.current = e.nativeEvent.layout.width; centre(); }}
          style={{ marginHorizontal: -space(7), marginBottom: space(5) }}
          contentContainerStyle={{ gap: space(2), paddingHorizontal: space(7), paddingVertical: space(1) }}>
          {pills.map((u) => (
            <View key={u} onLayout={(e) => pillX.current.set(u, { x: e.nativeEvent.layout.x, w: e.nativeEvent.layout.width })}>
              <Chip pressed={u === unit} onPress={() => setUnit(u)}>{unitLabel(u)}</Chip>
            </View>
          ))}
          {!allUnits && <Chip icon="plus" onPress={() => setNaming(true)}>{t('groceries.newUnit')}</Chip>}
        </ScrollView>
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }}>
        {KEYS.map((k) => (
          <Pressable key={k} onPress={() => press(k)} accessibilityRole="button"
            accessibilityLabel={k === 'back' ? t('app.delete') : k === 'sep' ? sep : k}
            style={({ pressed }) => ({
              width: '32%', flexGrow: 1, height: 52, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center',
              backgroundColor: k === 'back' || k === 'sep' ? undefined : pressed ? c.sunken : c.surface,
              boxShadow: k === 'back' || k === 'sep' ? undefined : shadow.card,
            })}>
            {k === 'back' ? <Icon name="backspace" color={c.ink} /> : <T v="title-s">{k === 'sep' ? sep : k}</T>}
          </Pressable>
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: space(3), marginTop: space(6) }}>
        <Button variant="secondary" style={{ flex: 1 }} onPress={() => onDone({ quantity: null, unit })}>{t('groceries.noQuantity')}</Button>
        <Button style={{ flex: 1 }} onPress={done}>{t('app.done')}</Button>
      </View>
    </Sheet>
  );
}

/** Dragged left past this (pt), the row is removed. */
const SWIPE_REMOVE = 90;

/** A list row that swipes left to remove. Taps inside still work. */
export function SwipeRow({ children, onRemove, label, style }: {
  children: ReactNode;
  onRemove: () => void;
  label: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { c } = useTheme();
  const { t } = useI18n();
  return (
    <Swipeable friction={1.5} rightThreshold={SWIPE_REMOVE} overshootRight={false}
      onSwipeableOpen={() => {
        tick();
        onRemove();
      }}
      renderRightActions={() => (
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          style={{ width: SWIPE_REMOVE + space(4), backgroundColor: c.danger, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="trash" color={c['on-accent']} />
        </View>
      )}>
      <View accessibilityLabel={label} accessibilityActions={[{ name: 'delete', label: t('groceries.removeItem') }]}
        onAccessibilityAction={(e) => e.nativeEvent.actionName === 'delete' && onRemove()}
        style={[{ backgroundColor: c.surface }, style]}>
        {children}
      </View>
    </Swipeable>
  );
}

/** Spins while changes are being saved; a warning to tap when some weren't. Hidden when all is saved. */
export function SyncIcon({ status, onRetry }: { status: SyncStatus; onRetry: () => void }) {
  const { t } = useI18n();
  const { c } = useTheme();
  const [spin] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (status !== 'syncing') return;
    const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 1000, easing: Easing.linear, useNativeDriver: true }));
    spin.setValue(0);
    loop.start();
    return () => loop.stop();
  }, [status, spin]);
  if (status === 'idle') return null;
  // 44pt to tap, but only the title's 36pt line in the layout (-4 above and
  // below), so the header doesn't grow, and the list jump, while saving.
  const slot = { marginVertical: -4 };
  if (status === 'syncing') {
    return (
      <Animated.View accessibilityRole="progressbar" accessibilityLabel={t('groceries.syncSaving')}
        style={[slot, { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }]}>
        <Icon name="sync" size={20} color={c.muted} />
      </Animated.View>
    );
  }
  return (
    <View style={slot}>
      <IconButton name="alert" size={20} color={c.danger} label={t('groceries.syncError')} onPress={onRetry} />
    </View>
  );
}

const fold = (ch: string) => ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().charAt(0) || ch;

/** The name with the part matching the query in bold (accents and case ignored, word starts first). */
export function Highlight({ text, query, style }: { text: string; query: string; style?: StyleProp<TextStyle> }) {
  const { c } = useTheme();
  const base = [type.body, { color: c.ink }, style];
  const q = [...query.trim()].map(fold).join('');
  const chars = [...text];
  const folded = chars.map(fold).join('');
  let at = -1;
  if (q) {
    for (let i = folded.indexOf(q); i !== -1; i = folded.indexOf(q, i + 1)) {
      if (i === 0 || /[\s'’-]/.test(folded[i - 1])) { at = i; break; }
      if (at === -1) at = i;
    }
  }
  if (at === -1) return <Text style={base}>{text}</Text>;
  return (
    <Text style={base}>
      {chars.slice(0, at).join('')}
      <Text style={{ fontWeight: '700' }}>{chars.slice(at, at + q.length).join('')}</Text>
      {chars.slice(at + q.length).join('')}
    </Text>
  );
}
