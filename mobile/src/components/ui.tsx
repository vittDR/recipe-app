// Household Warm components for React Native. Colours and sizes come from the tokens only.

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import {
  ActivityIndicator, Animated, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput,
  useWindowDimensions, View, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { Image } from 'expo-image';
import { scheduleOnRN } from 'react-native-worklets';
import Reanimated, { cancelAnimation, Easing, FadeIn, FadeOut, interpolateColor, LayoutAnimationConfig, LinearTransition, SlideInLeft, SlideInRight, SlideOutLeft, SlideOutRight, useAnimatedStyle, useSharedValue, withRepeat, withTiming, type SharedValue } from 'react-native-reanimated';
import { useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as WebBrowser from 'expo-web-browser';
import { useI18n } from '@platform/i18n';
import { radius, selectable, space, touch, type, useTheme, type Colors, type TypeName } from '@/theme/index.tsx';
import { useStill } from '@/lib/motion.ts';
import { TAB_BAR } from './Frosted.tsx';
import { Icon, type IconName } from './Icon.tsx';
import { useConfirmHost } from './toast.tsx';
import { recipeEmoji } from '@shared/lib/recipeText.ts';
import { resolvePhoto, resolveThumb, type PhotoOrigins } from '@shared/lib/photoUrl.ts';

export { confirmSheet, dismissToast, toast, ToastHost } from './toast.tsx';
export { Icon, type IconName };
/** Emoji placeholder for recipes without a photo (shared: @shared/lib/recipeText.ts). */
export { recipeEmoji };

type ColorName = keyof Colors;

/** Text in one of the type styles: <T v="label" color="muted">. */
export function T({ v = 'body', color = 'ink', weight, center, style, numberOfLines, adjustsFontSizeToFit, minimumFontScale, children, accessibilityRole }: {
  v?: TypeName;
  color?: ColorName | (string & {});
  weight?: TextStyle['fontWeight'];
  center?: boolean;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  /** With numberOfLines: shrink down to minimumFontScale before truncating. */
  adjustsFontSizeToFit?: boolean;
  minimumFontScale?: number;
  children: ReactNode;
  accessibilityRole?: 'header' | 'text';
}) {
  const { c } = useTheme();
  const tint = (c as Record<string, string>)[color] ?? color;
  return (
    <Text numberOfLines={numberOfLines} adjustsFontSizeToFit={adjustsFontSizeToFit} minimumFontScale={minimumFontScale} accessibilityRole={accessibilityRole}
      style={[type[v], { color: tint }, weight ? { fontWeight: weight } : null, center ? { textAlign: 'center' } : null, style]}>
      {children}
    </Text>
  );
}

/** Pressable that dims and shrinks a little while held, like the web buttons' :active. Every tappable thing needs a pressed state. */
/**
 * 0 → 1 as `on` turns true (and back), over `duration` ms: a selection
 * changes, never jumps. Reanimated skips it when the system reduces motion.
 */
export function useOn(on: boolean, duration = 180): SharedValue<number> {
  const v = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    v.set(withTiming(on ? 1 : 0, { duration, easing: Easing.out(Easing.cubic) }));
  }, [on, v, duration]);
  return v;
}

/** The pressed look of `Press`, for a raw Pressable that can't use it. */
export const PRESSED = { transform: [{ scale: 0.97 }], opacity: 0.7 } as const;

export function Press({ onPress, disabled, style, children, accessibilityLabel, accessibilityRole = 'button', accessibilityState, hitSlop, onLongPress }: {
  onPress?: () => void;
  onLongPress?: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle> | ((pressed: boolean) => StyleProp<ViewStyle>);
  children: ReactNode;
  accessibilityLabel?: string;
  accessibilityRole?: 'button' | 'link' | 'checkbox' | 'switch' | 'tab' | 'radio' | 'menuitem';
  accessibilityState?: { checked?: boolean; selected?: boolean; disabled?: boolean; busy?: boolean };
  hitSlop?: number;
}) {
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} disabled={disabled} hitSlop={hitSlop}
      accessibilityRole={accessibilityRole} accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled, ...accessibilityState }}
      style={({ pressed }) => [typeof style === 'function' ? style(pressed) : style, pressed && !disabled ? PRESSED : null]}>
      {children}
    </Pressable>
  );
}

/**
 * One `primary` per screen. `secondary` is the alternative under it, `iris`
 * an action aimed at the partner, `sage` the compact action of a groceries
 * card, `text` a tertiary link and `danger` a destructive text button.
 */
/** `inCard`: the secondary on a white card, where a white button would vanish. */
export type ButtonVariant = 'primary' | 'dark' | 'secondary' | 'inCard' | 'iris' | 'sage' | 'text' | 'danger';

export function Button({ variant = 'primary', block, small, disabled, loading, onPress, icon, strokeWidth, children, accessibilityLabel, style }: {
  variant?: ButtonVariant;
  block?: boolean;
  small?: boolean;
  disabled?: boolean;
  /** The action is running: a spinner takes the label's place and taps do nothing. */
  loading?: boolean;
  onPress?: () => void;
  icon?: IconName;
  /** The icon's stroke, where a page draws heavier (the recipe page: 2.5). */
  strokeWidth?: number;
  children: ReactNode;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { c, shadow } = useTheme();
  const look: Record<ButtonVariant, { bg?: string; fg: string; shadow?: string; border?: string }> = {
    primary: { bg: c['accent-button'], fg: c['on-accent'], shadow: shadow.accent },
    dark: { bg: c.surface, fg: c.ink, shadow: shadow.card },
    secondary: { bg: c.surface, fg: c.ink, shadow: shadow.card },
    inCard: { bg: c.sunken, fg: c.ink, border: c['line-strong'] },
    iris: { bg: c.iris, fg: c['on-accent'] },
    sage: { bg: c['sage-fill'], fg: c['on-accent'] },
    text: { fg: c['accent-text'] },
    danger: { fg: c.danger },
  };
  const l: { bg?: string; fg: string; shadow?: string; border?: string } = disabled && variant !== 'text' && variant !== 'danger' ? { bg: c.line, fg: c.faint } : look[variant];
  const plain = variant === 'text' || variant === 'danger';
  return (
    <Press onPress={onPress} disabled={disabled || loading} accessibilityState={loading ? { busy: true, disabled: true } : undefined}
      accessibilityLabel={accessibilityLabel ?? (loading && typeof children === 'string' ? children : undefined)}
      style={[{
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space(3),
        minHeight: small ? 36 : plain ? touch : 52,
        paddingHorizontal: small ? space(5) : plain ? space(3) : space(7),
        borderRadius: small ? 12 : radius.lg,
        backgroundColor: l.bg,
        boxShadow: disabled ? undefined : l.shadow,
        borderWidth: l.border ? StyleSheet.hairlineWidth * 2 : 0, borderColor: l.border,
        alignSelf: block ? 'stretch' : 'auto',
      }, style]}>
      {icon && !loading && <Icon name={icon} size={20} color={l.fg} strokeWidth={strokeWidth} />}
      {loading ? <ActivityIndicator color={l.fg} /> : typeof children === 'string' ? (
        <Text style={[small || plain ? type.callout : type.body, { color: l.fg, fontWeight: small ? '700' : plain ? '500' : '600' },
          plain ? { fontSize: 15 } : null]}>{children}</Text>
      ) : children}
    </Press>
  );
}

/** A round icon button: plain (44 pt) or `filled` (a white 38 pt disc, for bars over content). */
export function IconButton({ name, onPress, label, filled, color, size = 22, strokeWidth }: {
  name: IconName; onPress: () => void; label: string; filled?: boolean; color?: string; size?: number; strokeWidth?: number;
}) {
  const { c, shadow } = useTheme();
  return (
    <Press onPress={onPress} accessibilityLabel={label} hitSlop={filled ? 3 : 0}
      style={{
        width: filled ? 38 : touch, height: filled ? 38 : touch, margin: filled ? 3 : 0, borderRadius: 999,
        alignItems: 'center', justifyContent: 'center',
        backgroundColor: filled ? c.surface : undefined, boxShadow: filled ? shadow.card : undefined,
      }}>
      <Icon name={name} size={size} color={color ?? c['ink-2']} strokeWidth={strokeWidth} />
    </Press>
  );
}

/**
 * Chips are for choosing. `dashed`: a value not set yet or an entry to more
 * options; `suggested`: a value the app filled in; `fact`: a recipe fact
 * (time, difficulty, kcal, protein), read-only.
 */
export function Chip({ pressed, onPress, children, onRemove, removeLabel, variant, icon, iconSize = 16 }: {
  pressed?: boolean;
  onPress?: () => void;
  children: ReactNode;
  onRemove?: () => void;
  /** The remove button's label; "Delete <the chip's text>" by default. */
  removeLabel?: string;
  variant?: 'dashed' | 'suggested' | 'fact';
  icon?: IconName;
  /** 18 for the line icons of "I don't eat…". */
  iconSize?: number;
}) {
  const { t } = useI18n();
  const { c, shadow } = useTheme();
  const fact = variant === 'fact';
  const on = pressed || variant === 'suggested';
  const fg = on ? c['accent-strong'] : c.ink;
  // A plain chip's selection fades in: the soft fill and its ring over the white, the label's colour with it.
  const plain = !variant && !onRemove;
  const p = useOn(on);
  const fill = useAnimatedStyle(() => ({ opacity: p.get() }));
  const ink = useAnimatedStyle(() => ({ color: interpolateColor(p.get(), [0, 1], [c.ink, c['accent-strong']]) }));
  const box: ViewStyle = {
    flexDirection: 'row', alignItems: 'center', gap: space(2),
    minHeight: fact ? 34 : 38, paddingHorizontal: fact ? space(4) : space(5), borderRadius: radius.chip,
    // A plain chip draws its picked look on the fading layer below, so its box stays the resting one (shadow off once picked).
    ...(fact ? { backgroundColor: c.sunken } : variant === 'dashed' ? null
      : plain ? { backgroundColor: c.surface, boxShadow: on ? undefined : shadow.card } : selectable({ c, shadow }, on)),
    borderWidth: variant === 'dashed' ? 1.5 : 0, borderStyle: 'dashed', borderColor: c['line-strong'],
  };
  const label = (
    <>
      {icon && <Icon name={icon} size={iconSize} color={fact ? c.accent : fg} />}
      {typeof children === 'string' || typeof children === 'number'
        ? plain
          ? <Reanimated.Text style={[type.callout, { fontWeight: '600' }, ink]}>{children}</Reanimated.Text>
          : <Text style={[type.callout, { color: variant === 'dashed' ? c['ink-2'] : fg, fontWeight: '600' }]}>{children}</Text>
        : children}
    </>
  );
  if (fact) return <View style={box}>{label}</View>;
  if (onRemove) {
    return (
      <View style={[box, { paddingRight: space(2) }]}>
        {label}
        <Press onPress={onRemove} hitSlop={8}
          accessibilityLabel={removeLabel ?? (typeof children === 'string' ? `${t('app.delete')} ${children}` : undefined)}>
          <Icon name="x" size={16} color={fg} />
        </Press>
      </View>
    );
  }
  return (
    <Press onPress={onPress} style={box} accessibilityState={{ selected: !!pressed }}>
      {plain && (
        <Reanimated.View pointerEvents="none"
          style={[StyleSheet.absoluteFill, { borderRadius: radius.chip }, selectable({ c, shadow }, true), fill]} />
      )}
      {label}
    </Press>
  );
}

/** Read-only state. Colour by meaning: success (sage) = at home, accent = to buy, iris = about the partner, warning (star) = indispensable. */
export function Tag({ children, tone, icon }: { children: ReactNode; tone?: 'success' | 'warning' | 'accent' | 'iris'; icon?: IconName }) {
  const { c } = useTheme();
  const tones = {
    none: [c.sunken, c['ink-2']],
    success: [c['sage-soft'], c['sage-strong']],
    warning: [c['star-soft'], c['star-text']],
    accent: [c['accent-soft'], c['accent-strong']],
    iris: [c['iris-soft'], c['iris-strong']],
  } as const;
  const [bg, fg] = tones[tone ?? 'none'];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(1), minHeight: 24, paddingHorizontal: space(3), borderRadius: radius.sm, backgroundColor: bg, alignSelf: 'flex-start' }}>
      {icon && <Icon name={icon} size={14} color={fg} />}
      <Text style={[type.caption, { color: fg }]}>{children}</Text>
    </View>
  );
}

/** A white card on paper. `tone` tints it (tinted cards take no shadow). */
export function Card({ children, style, tone, flush }: {
  children: ReactNode; style?: StyleProp<ViewStyle>; tone?: 'accent' | 'sage' | 'iris' | 'star'; flush?: boolean;
}) {
  const { c, shadow } = useTheme();
  const bg = tone ? c[`${tone}-soft` as ColorName] : c.surface;
  return (
    <View style={[{ backgroundColor: bg, borderRadius: radius.xl, boxShadow: tone ? undefined : shadow.card, padding: flush ? 0 : space(5), overflow: flush ? 'hidden' : 'visible' }, style]}>
      {children}
    </View>
  );
}

/** A group of ListRows in one card, divided by hairlines. */
/** How an item comes and goes in a list or a row of chips: it fades, and the others close up or make room. */
export const ITEM = {
  entering: FadeIn.duration(200),
  exiting: FadeOut.duration(150),
  layout: LinearTransition.duration(220).easing(Easing.out(Easing.cubic)),
} as const;

/**
 * Each child in a Reanimated view that fades in when added and out when
 * removed, the rest sliding into place (for chips, which move but keep their
 * size; a List closes its rows itself). Not on first render: the list is
 * simply there when the screen opens.
 */
export function Items({ children, style }: { children: ReactNode; style?: (i: number) => StyleProp<ViewStyle> }) {
  const items = (Array.isArray(children) ? children.flat(Infinity) : [children]).filter((x) => x !== null && x !== undefined && x !== false && x !== '');
  return (
    <LayoutAnimationConfig skipEntering>
      {items.map((item, i) => (
        <Reanimated.View key={(item as { key?: string })?.key ?? i} {...ITEM} style={style?.(i)}>{item as ReactNode}</Reanimated.View>
      ))}
    </LayoutAnimationConfig>
  );
}

type Row = { key: string; node: ReactNode; leaving: boolean; entering: boolean };

/** The rows to show: the current ones, plus removed ones kept where they were (after the row before them) until they have closed. */
function mergeRows(prev: Row[], current: { key: string; node: ReactNode }[]): Row[] {
  const now = new Set(current.map((r) => r.key));
  const before = new Set(prev.map((r) => r.key));
  const rows: Row[] = current.map((r) => ({ ...r, leaving: false, entering: !before.has(r.key) }));
  prev.forEach((r, i) => {
    if (now.has(r.key)) return;
    const after = prev.slice(0, i).reverse().find((p) => rows.some((x) => x.key === p.key));
    rows.splice(after ? rows.findIndex((x) => x.key === after.key) + 1 : 0, 0, { ...r, leaving: true, entering: false });
  });
  return rows;
}

/**
 * A list's rows, coming and going: a new row opens from nothing and fades
 * in, a removed one fades and closes, and the rows below follow. Heights,
 * not transforms, so it looks the same on the web (where Reanimated's layout
 * transitions scale what they resize). Not on first render.
 */
function Rows({ children, style }: { children: ReactNode; style: (i: number) => StyleProp<ViewStyle> }) {
  const items = (Array.isArray(children) ? children.flat(Infinity) : [children]).filter((x) => x !== null && x !== undefined && x !== false && x !== '');
  const current = items.map((node, i) => ({ key: String((node as { key?: string | null })?.key ?? `#${i}`), node: node as ReactNode }));
  const [seen, setSeen] = useState(children);
  const [rows, setRows] = useState<Row[]>(() => current.map((r) => ({ ...r, leaving: false, entering: false })));
  if (children !== seen) {
    setSeen(children);
    setRows(mergeRows(rows, current));
  }
  return rows.map((r, i) => (
    <RowPresence key={r.key} entering={r.entering} leaving={r.leaving} style={style(i)}
      onGone={() => setRows((now) => now.filter((x) => !(x.key === r.key && x.leaving)))}>
      {r.node}
    </RowPresence>
  ));
}

/** A row's height limit once it is open: more than any row is tall. */
const OPEN = 100_000;

function RowPresence({ entering, leaving, onGone, style, children }: {
  entering: boolean; leaving: boolean; onGone: () => void; style: StyleProp<ViewStyle>; children: ReactNode;
}) {
  // -1: its own height. Otherwise the height it is opening or closing through.
  const h = useSharedValue(entering ? 0 : -1);
  const o = useSharedValue(entering ? 0 : 1);
  const measured = useRef(0);
  const opened = useRef(!entering);
  useEffect(() => {
    const ease = Easing.out(Easing.cubic);
    if (leaving) {
      if (h.get() < 0) h.set(measured.current);
      o.set(withTiming(0, { duration: 150, easing: ease }));
      h.set(withTiming(0, { duration: 220, easing: ease }, (done) => { if (done) scheduleOnRN(onGone); }));
    } else if (h.get() >= 0 && opened.current) {
      // Back before it had closed: open again.
      o.set(withTiming(1, { duration: 200, easing: ease }));
      h.set(withTiming(measured.current, { duration: 220, easing: ease }, (done) => { if (done) h.set(-1); }));
    }
    // onGone is a new function each render; only `leaving` matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving]);
  // Always the same keys, only their values change: on native, a key the
  // animated style stops setting falls back to its value on the first render
  // at the next React commit, so a row that opened from nothing would shut
  // again at the next keystroke (maxHeight 0, opacity 0). Open: no real limit.
  const animated = useAnimatedStyle(() => {
    const open = h.get() < 0;
    return { maxHeight: open ? OPEN : h.get(), overflow: open ? 'visible' : 'hidden', opacity: o.get() };
  });
  return (
    <Reanimated.View style={[style, animated]} pointerEvents={leaving ? 'none' : 'auto'}>
      <View onLayout={(e) => {
        const height = e.nativeEvent.layout.height;
        measured.current = height;
        if (opened.current) return;
        opened.current = true;
        const ease = Easing.out(Easing.cubic);
        o.set(withTiming(1, { duration: 200, easing: ease }));
        h.set(withTiming(height, { duration: 220, easing: ease }, (done) => { if (done) h.set(-1); }));
      }}>
        {children}
      </View>
    </Reanimated.View>
  );
}

export function List({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { c, shadow } = useTheme();
  return (
    <View style={[{ backgroundColor: c.surface, borderRadius: radius.xl, boxShadow: shadow.card, overflow: 'hidden' }, style]}>
      <Rows style={(i) => (i > 0 ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line } : null)}>{children}</Rows>
    </View>
  );
}

/**
 * One row of a List: an optional leading icon or avatar, a title and a line
 * of detail, then trailing controls or a chevron. A link with `href`, a
 * button with `onPress`, otherwise a plain row (its controls are in `trailing`).
 */
/** What a tile's colour means: terracotta for tonight and actions, sage for groceries and home, iris for the partner. */
export type Tone = 'accent' | 'sage' | 'iris' | 'plain';

/** Each tone's tile background and the icon colour on it. */
export function toneColors(c: Colors): Record<Tone, readonly [bg: string, fg: string]> {
  return {
    accent: [c['accent-tile'], c['accent-text']], sage: [c['sage-soft'], c['sage-strong']],
    iris: [c['iris-soft'], c['iris-strong']], plain: [c.sunken, c['ink-2']],
  };
}

/** A rounded tile holding an icon, tinted by meaning: 34 pt in rows, 40 pt on cards. */
export function IconTile({ name, tone = 'accent', size = 40, iconSize = size >= 40 ? 20 : 18, filled, solid }: {
  name: IconName; tone?: Tone; size?: number; iconSize?: number; filled?: boolean;
  /** The tone's strong colour with a white icon (the groceries card). */
  solid?: boolean;
}) {
  const { c } = useTheme();
  const tones = toneColors(c);
  const [bg, fg] = solid ? [tone === 'sage' ? c['sage-fill'] : tones[tone][1], c['on-accent']] : tones[tone];
  return (
    <View style={{ width: size, height: size, borderRadius: size >= 40 ? 12 : 10, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={name} size={iconSize} filled={filled} color={fg} />
    </View>
  );
}

export function ListRow({ icon, title, badge, meta, href, onPress, trailing, chevron = !!href, accent, value, tile, checked, numberOfLines }: {
  /** A node, or with `tile` an icon name. */
  icon?: ReactNode | IconName;
  /** Pass a string: the row then styles it (bold with a tile or a meta line). */
  title: ReactNode;
  /** A tag after the title ("Le plus rapide"); keeps the title's card-heading weight. */
  badge?: ReactNode;
  meta?: ReactNode;
  href?: Href;
  onPress?: () => void;
  trailing?: ReactNode;
  chevron?: boolean;
  /** Accent-coloured, for an action row such as "Invite someone". */
  accent?: boolean;
  /** A muted value before the chevron ("17:30", "14 articles"). */
  value?: ReactNode;
  /** Puts the icon in a 34 pt tile in this section colour (settings rows); an icon name is then drawn in the tile's colour. */
  tile?: Tone;
  /** Struck through and muted (a bought grocery). */
  checked?: boolean;
  numberOfLines?: number;
}) {
  // A settings row (a tile) and a row with a meta line are card headings: their title is bold, the meta muted under it.
  const { c } = useTheme();
  const router = useRouter();
  const body = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(4), minHeight: 48, paddingVertical: space(3), paddingHorizontal: space(6) }}>
      {icon && (tile && typeof icon === 'string'
        ? <IconTile name={icon as IconName} tone={tile} size={34} />
        : tile
          ? <View style={{ width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: toneColors(c)[tile][0] }}>{icon}</View>
          : <View style={{ minWidth: 24, alignItems: 'center', justifyContent: 'center' }}>{icon}</View>)}
      <View style={{ flex: 1, minWidth: 0 }}>
        {(() => {
          const text = typeof title === 'string'
            ? <T numberOfLines={numberOfLines} color={accent ? 'accent-text' : checked ? 'muted' : 'ink'} weight={accent || tile || meta != null ? '600' : undefined}
                style={checked ? { textDecorationLine: 'line-through' } : null}>{title}</T>
            : title;
          return badge
            ? <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space(2) }}>{text}{badge}</View>
            : text;
        })()}
        {meta != null && (typeof meta === 'string' ? <T v="footnote" color="muted">{meta}</T> : meta)}
      </View>
      {value != null && (typeof value === 'string' || typeof value === 'number' ? <T v="callout" color="muted">{value}</T> : value)}
      {trailing}
      {chevron && <Icon name="chevron" size={18} color={c.faint} />}
    </View>
  );
  if (href || onPress) {
    return (
      <Pressable accessibilityRole={href ? 'link' : 'button'} onPress={() => (href ? router.push(href) : onPress?.())}
        style={({ pressed }) => ({ backgroundColor: pressed ? c.sunken : undefined })}>
        {body}
      </Pressable>
    );
  }
  return body;
}

/** "Create “…”": the last row of a results list, when nothing matches exactly. */
export function CreateRow({ title, meta, onPress }: { title: string; meta?: string; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <View style={{ backgroundColor: c['accent-wash'] }}>
      <ListRow icon={<Icon name="squarePlus" color={c['accent-text']} />} title={title} meta={meta} onPress={onPress} accent
        trailing={<Icon name="plus" size={20} color={c['accent-text']} />} />
    </View>
  );
}

/** A row of chips (or pills, tags) that wraps. */
export function ChipRow({ children, gap = 2, style }: { children: ReactNode; gap?: number; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flexDirection: 'row', flexWrap: 'wrap', gap: space(gap) }, style]}><Items>{children}</Items></View>;
}

/** A labelled part of a screen: the small label, an optional hint, then its content. */
export function Section({ label, hint, action, children, flush, style }: {
  label: string; hint?: string; action?: ReactNode; children: ReactNode; flush?: boolean; style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={style}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: flush ? 0 : space(8), marginBottom: space(3), marginHorizontal: space(1) }}>
        <T v="label" color="muted" accessibilityRole="header">{label}</T>
        {action}
      </View>
      {hint && <T v="footnote" color="muted" style={{ marginHorizontal: space(1), marginTop: -space(2), marginBottom: space(3) }}>{hint}</T>}
      {children}
    </View>
  );
}

/**
 * A highlight under one of `count` equal cells in a row with `inset` padding,
 * sliding to `index` when it changes (placed at once on the first layout).
 */
export function useSlidingThumb(index: number, count: number, inset: number) {
  const width = useSharedValue(0);
  const x = useSharedValue(0);
  const placed = useRef(false);
  useEffect(() => {
    if (!placed.current) return;
    x.set(withTiming(index * width.get(), { duration: 240, easing: Easing.out(Easing.cubic) }));
  }, [index, x, width]);
  const style = useAnimatedStyle(() => ({ width: width.get(), opacity: width.get() ? 1 : 0, transform: [{ translateX: x.get() }] }));
  const onLayout = (e: { nativeEvent: { layout: { width: number } } }) => {
    const w = (e.nativeEvent.layout.width - inset * 2) / count;
    width.set(w);
    x.set(index * w);
    placed.current = true;
  };
  return { style, onLayout };
}

export function Segmented<T extends string>({ value, options, onChange, label, disabled }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string; disabled?: boolean;
}) {
  const { c, shadow } = useTheme();
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  const thumb = useSlidingThumb(index, options.length, 3);
  return (
    <View accessibilityRole="tablist" accessibilityLabel={label} onLayout={thumb.onLayout}
      style={{ flexDirection: 'row', padding: 3, borderRadius: radius.md, backgroundColor: c.stack, opacity: disabled ? 0.5 : 1 }}>
      {/* The white thumb slides to the picked option. */}
      <Reanimated.View pointerEvents="none"
        style={[{ position: 'absolute', top: 3, bottom: 3, left: 3, borderRadius: radius.md - 3, backgroundColor: c['segment-on'], boxShadow: shadow.control }, thumb.style]} />
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} accessibilityRole="tab" accessibilityState={{ selected: on, disabled }} disabled={disabled} onPress={() => onChange(o.value)}
            style={({ pressed }) => ({ flex: 1, minHeight: 36, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md - 3, backgroundColor: pressed && !on ? c.sunken : undefined, opacity: pressed && on ? 0.7 : 1 })}>
            <Text style={[type.callout, { fontWeight: '600', color: on ? c.ink : c['ink-2'] }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Checkbox({ checked, onChange, label, color, disabled, ring }: {
  checked: boolean; onChange: (v: boolean) => void; label: string; color?: string; disabled?: boolean;
  /** A 24px box with a muted ring that reads on white, ticked in sage (the grocery list), not the faint default. */
  ring?: boolean;
}) {
  const { c } = useTheme();
  const fill = color ?? (ring ? c.sage : c.accent);
  const d = ring ? 24 : 26;
  // Ticking: the fill grows from the middle over the ring, the tick with it.
  const p = useOn(checked, 160);
  const dot = useAnimatedStyle(() => ({ opacity: p.get(), transform: [{ scale: 0.5 + 0.5 * p.get() }] }));
  return (
    <Pressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked, disabled }} disabled={disabled}
      hitSlop={ring ? 10 : 9} onPress={() => onChange(!checked)}
      style={({ pressed }) => ({ ...(pressed ? PRESSED : null), width: d, height: d, borderRadius: d / 2, borderWidth: 2, borderColor: ring ? c['check-ring'] : c['line-strong'], alignItems: 'center', justifyContent: 'center' })}>
      <Reanimated.View pointerEvents="none"
        style={[{ position: 'absolute', top: -2, left: -2, width: d, height: d, borderRadius: d / 2, backgroundColor: fill, alignItems: 'center', justifyContent: 'center' }, dot]}>
        <Icon name="check" size={ring ? 14 : 16} strokeWidth={ring ? 2.6 : 3} color={c['on-accent']} />
      </Reanimated.View>
    </Pressable>
  );
}

export function Switch({ checked, onChange, label, disabled }: {
  checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean;
}) {
  const { c, shadow } = useTheme();
  const x = useRef(new Animated.Value(checked ? 20 : 0)).current;
  useEffect(() => {
    Animated.timing(x, { toValue: checked ? 20 : 0, duration: 200, useNativeDriver: true }).start();
  }, [checked, x]);
  return (
    <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked, disabled }} disabled={disabled}
      onPress={() => onChange(!checked)}
      style={({ pressed }) => ({ width: 51, height: 31, borderRadius: 999, backgroundColor: checked ? c.accent : c['line-strong'], opacity: disabled ? 0.5 : pressed ? 0.7 : 1 })}>
      <Animated.View style={{ position: 'absolute', top: 2, left: 2, width: 27, height: 27, borderRadius: 14, backgroundColor: c['on-accent'], boxShadow: shadow.knob, transform: [{ translateX: x }] }} />
    </Pressable>
  );
}

/**
 * A person's initial on their colour. `size` is sm (20), lg (40), the default
 * 30, or any diameter; `border` is the ring's colour, the paper by default
 * (the surface it sits on, so overlapping avatars stay apart).
 */
export function Avatar({ name, color, size, border }: { name: string; color: string; size?: 'sm' | 'lg' | number; border?: string }) {
  const { c } = useTheme();
  const d = typeof size === 'number' ? size : size === 'lg' ? 40 : size === 'sm' ? 20 : 30;
  const small = d <= 22;
  return (
    <View accessible={false} style={{ width: d, height: d, borderRadius: d / 2, backgroundColor: color, alignItems: 'center', justifyContent: 'center', borderWidth: small ? 1.5 : 2, borderColor: border ?? c.paper }}>
      <Text style={[d >= 40 ? type.headline : type.label, { color: c['on-accent'], fontWeight: '700' }, small ? { fontSize: 10, lineHeight: 12 } : null]}>
        {(name || '?').slice(0, 1).toUpperCase()}
      </Text>
    </View>
  );
}

/** Overlapping avatars of the household, you first. */
export function AvatarPair({ people, size, border, overlap = 8 }: {
  people: { id: string; name: string; color: string }[]; size?: 'sm' | 'lg' | number; border?: string; overlap?: number;
}) {
  return (
    <View style={{ flexDirection: 'row' }}>
      {people.map((p, i) => (
        <View key={p.id} style={i > 0 ? { marginLeft: -overlap } : null}><Avatar name={p.name} color={p.color} size={size} border={border} /></View>
      ))}
    </View>
  );
}

/**
 * A full-screen page on paper, clear of the notch and the home indicator:
 * `top` and `bottom` are added to the safe area (bottom: none, the content
 * reaches the edge), `x` pads both sides.
 */
export function usePaperPage({ top = space(4), bottom, x }: { top?: number; bottom?: number; x?: number } = {}): ViewStyle {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return {
    flex: 1, backgroundColor: c.paper, paddingTop: insets.top + top,
    paddingBottom: bottom == null ? undefined : insets.bottom + bottom, paddingHorizontal: x,
  };
}

/** Goes back, or to `fallback` when there's nothing to go back to (opened from a link or a notification). */
export function useBack(fallback: Href = '/') {
  const router = useRouter();
  return () => (router.canGoBack() ? router.back() : router.replace(fallback));
}

/**
 * A scrolling screen on paper: an optional bar (back on the left, `right`),
 * a large title and subtitle, then the content. `back` can name where to go
 * when there's no history. `footer` stays pinned under the scroll (a primary button);
 * `floating` floats over it at the bottom, just above the tab bar on a tab screen.
 */
export function Screen({ title, subtitle, back, right, children, footer, floating, scroll = true, tabs, refreshControl, contentStyle }: {
  title?: string;
  subtitle?: string;
  back?: boolean | Href;
  right?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** The main action, over the content, which fades out under it. */
  floating?: ReactNode;
  scroll?: boolean;
  /** Leaves room for the floating tab bar. */
  tabs?: boolean;
  refreshControl?: React.ComponentProps<typeof ScrollView>['refreshControl'];
  contentStyle?: StyleProp<ViewStyle>;
}) {
  const { c } = useTheme();
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const goBack = useBack(typeof back === 'string' || typeof back === 'object' ? back : '/');
  const [floatingH, setFloatingH] = useState(0);
  const head = (
    <>
      {(back || right) && (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: touch, marginHorizontal: -space(2) }}>
          {back ? <IconButton name="back" filled label={t('app.back')} onPress={goBack} /> : <View />}
          {right}
        </View>
      )}
      {title && <T v="title-m" accessibilityRole="header" style={{ marginTop: space(4) }}>{title}</T>}
      {subtitle && <T v="callout" color="muted" style={{ marginTop: space(2) }}>{subtitle}</T>}
    </>
  );
  const padding: ViewStyle = {
    paddingTop: insets.top + space(4),
    paddingHorizontal: space(7),
    paddingBottom: floating ? floatingH + space(5) : (footer ? space(7) : insets.bottom + space(7)) + (tabs ? 110 : 0),
  };
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.paper }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {scroll ? (
        <ScrollView contentContainerStyle={[padding, contentStyle]} keyboardShouldPersistTaps="handled" refreshControl={refreshControl}>
          {head}
          {children}
        </ScrollView>
      ) : (
        <View style={[{ flex: 1 }, padding, contentStyle]}>
          {head}
          {children}
        </View>
      )}
      {floating && (
        <View pointerEvents="box-none" onLayout={(e) => setFloatingH(e.nativeEvent.layout.height)}
          style={{
            position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: space(7), paddingTop: space(9),
            paddingBottom: insets.bottom + (tabs ? TAB_BAR.bottom + TAB_BAR.height + space(4) : space(5)),
            backgroundImage: `linear-gradient(to top, ${c.paper} 0%, ${c.paper} 70%, ${c.paper}00 100%)`,
          }}>
          {floating}
        </View>
      )}
      {footer && <View style={{ paddingHorizontal: space(7), paddingTop: space(4), paddingBottom: insets.bottom + space(5), gap: space(3) }}>{footer}</View>}
    </KeyboardAvoidingView>
  );
}

/** The bar of a full-screen mode (cooking, swiping): close on the left, what's on screen in the middle. */
export function ModeBar({ title, onClose, right }: { title: ReactNode; onClose: () => void; right?: ReactNode }) {
  const { t } = useI18n();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: touch }}>
      <IconButton name="x" label={t('app.close')} onPress={onClose} />
      {typeof title === 'string' ? <T v="headline" numberOfLines={1} style={{ flex: 1, textAlign: 'center' }}>{title}</T> : title}
      <View style={{ width: touch, alignItems: 'flex-end' }}>{right}</View>
    </View>
  );
}

/** The top of a tab screen: an overline, the large title, and something on the right (avatars, a + button). */
export function TabHeader({ overline, title, right }: { overline?: ReactNode; title: string; right?: ReactNode }) {
  // 4pt of padding above and below, taken back by the margins: the layout is
  // the same, but a 44pt button on the title's 36pt line (the groceries' sync
  // icon) lies inside the row, where Android delivers its taps.
  // `right` is centred on the title's first line, so it stays up top when a
  // long title ("Dans 14 jours") wraps onto a second.
  return (
    <View style={{ marginTop: space(8) - 4, marginBottom: space(6) - 4, paddingVertical: 4 }}>
      {overline != null && (typeof overline === 'string' ? <T v="callout" color="muted" weight="500" style={{ fontSize: 15 }}>{overline}</T> : overline)}
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: space(4) }}>
        <T v="title-l" accessibilityRole="header" style={{ flexShrink: 1 }}>{title}</T>
        {right != null && <View style={{ height: type['title-l'].lineHeight, justifyContent: 'center' }}>{right}</View>}
      </View>
    </View>
  );
}

/** A heading inside a scrolling page, with an optional count badge ("Ingrédients 9"). */
export function SectionHeading({ children, count, action }: { children: ReactNode; count?: number; action?: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), marginTop: space(8), marginBottom: space(4) }}>
      <T v="section" accessibilityRole="header">{children}</T>
      {count != null && (
        <View style={{ minWidth: 24, height: 22, paddingHorizontal: space(2), borderRadius: 999, backgroundColor: c.sunken, alignItems: 'center', justifyContent: 'center' }}>
          <T v="caption" color="ink-2">{count}</T>
        </View>
      )}
      {action && <View style={{ flex: 1 }} />}
      {action}
    </View>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <View style={{ gap: space(3) }}>
      <T v="label" color="muted" style={{ marginHorizontal: space(1) }}>{label}</T>
      {children}
      {hint && <T v="footnote" color="muted">{hint}</T>}
    </View>
  );
}

/**
 * On the web a TextInput is an <input>, as wide as the browser makes it (about
 * 20 characters) whatever it holds; on iOS and Android it fits its text. For a
 * field that sits inline (a number before its unit), this sizes it to `text`
 * on the web too. Use with tabular figures.
 */
export function fitText(text: string, minChars = 1): TextStyle | null {
  if (Platform.OS !== 'web') return null;
  return { width: `${Math.max(minChars, text.length) + 0.5}ch` as unknown as number };
}

/**
 * A number typed in place, its unit after it: tapping it opens the number pad
 * (up to 4 digits), and it applies on blur or Done. `onCommit` gets the
 * number, or null for an empty field; the caller clamps it.
 */
export function NumberField({ value, shown = String(value), onCommit, label, unit, v = 'headline', unitV = 'callout', minChars = 1 }: {
  value: number;
  /** The value as shown when not editing (formatted for the locale). */
  shown?: string;
  onCommit: (n: number | null) => void;
  label: string;
  unit: string;
  v?: TypeName;
  unitV?: TypeName;
  /** The web width, in digits, it never shrinks below. */
  minChars?: number;
}) {
  const { c } = useTheme();
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? shown;
  const commit = () => {
    if (draft === null) return;
    const n = Number.parseInt(draft, 10);
    onCommit(Number.isFinite(n) ? n : null);
    setDraft(null);
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space(1) }}>
      <TextInput accessibilityLabel={label} value={text} keyboardType="number-pad" returnKeyType="done" selectTextOnFocus
        onFocus={() => setDraft(String(value))} onChangeText={(t) => setDraft(t.replace(/\D/g, '').slice(0, 4))}
        onBlur={commit} onSubmitEditing={commit}
        style={[type[v], { color: c.ink, fontVariant: ['tabular-nums'], padding: 0, minWidth: 12, textAlign: 'right' }, fitText(text, minChars)]} />
      <T v={unitV} color="muted">{unit}</T>
    </View>
  );
}

/** A small round − or + on a sunken disc, dimmed when it can't go further. */
export function RoundStep({ name, label, onPress, disabled, size = 32 }: {
  name: IconName; label: string; onPress: () => void; disabled?: boolean; size?: number;
}) {
  const { c } = useTheme();
  return (
    <Press onPress={onPress} disabled={disabled} accessibilityLabel={label} hitSlop={size >= 32 ? 6 : 8}
      style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: c.sunken, opacity: disabled ? 0.4 : 1 }}>
      <Icon name={name} size={size >= 32 ? 18 : 16} color={c.ink} />
    </Press>
  );
}

/**
 * − value +, in a row: two RoundSteps round the value (`children`: a number,
 * or a field to type it). Labelled "<label> −" and "<label> +".
 */
export function InlineStepper({ label, onMinus, onPlus, minusDisabled, plusDisabled, size, children }: {
  label: string; onMinus: () => void; onPlus: () => void; minusDisabled?: boolean; plusDisabled?: boolean; size?: number; children: ReactNode;
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3) }}>
      <RoundStep name="minus" label={`${label} −`} onPress={onMinus} disabled={minusDisabled} size={size} />
      {children}
      <RoundStep name="plus" label={`${label} +`} onPress={onPlus} disabled={plusDisabled} size={size} />
    </View>
  );
}

/**
 * A round button with one icon (most often +): `accent` filled (the main add),
 * `soft` on the accent wash, `surface` a white card. Disabled, it greys out.
 */
export function RoundButton({ icon = 'plus', label, onPress, disabled, tone = 'accent', size = 44, iconSize, strokeWidth, hitSlop, style }: {
  icon?: IconName; label: string; onPress: () => void; disabled?: boolean; tone?: 'accent' | 'soft' | 'surface';
  size?: number; iconSize?: number; strokeWidth?: number; hitSlop?: number; style?: ViewStyle;
}) {
  const { c, shadow } = useTheme();
  const look = {
    accent: { bg: disabled ? c.line : c.accent, fg: disabled ? c.faint : c['on-accent'], shadow: disabled ? undefined : shadow.accent },
    soft: { bg: c['accent-soft'], fg: c['accent-text'], shadow: undefined },
    surface: { bg: disabled ? c.sunken : c.surface, fg: disabled ? c.faint : c['accent-text'], shadow: disabled ? undefined : shadow.card },
  }[tone];
  return (
    <Press onPress={onPress} disabled={disabled} accessibilityLabel={label} hitSlop={hitSlop}
      style={[{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: look.bg, boxShadow: look.shadow }, style]}>
      <Icon name={icon} size={iconSize} strokeWidth={strokeWidth} color={look.fg} />
    </Press>
  );
}

/** Up and down arrows for a row in a list the person orders; dimmed (and inert) at the ends. */
export function ReorderButtons({ index, count, onMove, upLabel, downLabel }: {
  index: number; count: number; onMove: (by: -1 | 1) => void; upLabel: string; downLabel: string;
}) {
  const arrow = (name: 'up' | 'down', label: string, by: -1 | 1, end: boolean) => (
    <View style={{ opacity: end ? 0.3 : 1 }} pointerEvents={end ? 'none' : 'auto'}>
      <IconButton name={name} size={18} label={label} onPress={() => onMove(by)} />
    </View>
  );
  return (
    <>
      {arrow('up', upLabel, -1, index === 0)}
      {arrow('down', downLabel, 1, index === count - 1)}
    </>
  );
}

/** A text box on a white card. */
export function Input({ style, ...props }: TextInputProps) {
  const { c, shadow, scheme } = useTheme();
  return (
    <TextInput placeholderTextColor={c.faint} keyboardAppearance={scheme}
      style={[type.body, { minHeight: 50, paddingVertical: space(4), paddingHorizontal: space(5), borderRadius: radius.md, backgroundColor: c.surface, boxShadow: shadow.card, color: c.ink }, style]}
      {...props} />
  );
}

/** A password box with an eye at its end that shows or hides what's typed. */
export function PasswordInput({ showLabel, hideLabel, ...props }: Omit<TextInputProps, 'secureTextEntry'> & { showLabel: string; hideLabel: string; ref?: Ref<ComponentRef<typeof TextInput>> }) {
  const { c, shadow, scheme } = useTheme();
  const [shown, setShown] = useState(false);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 50, borderRadius: radius.md, backgroundColor: c.surface, boxShadow: shadow.card }}>
      <TextInput placeholderTextColor={c.faint} keyboardAppearance={scheme} secureTextEntry={!shown} autoCapitalize="none" autoCorrect={false}
        style={[type.body, { flex: 1, paddingVertical: space(4), paddingLeft: space(5), color: c.ink }]} {...props} />
      <Press onPress={() => setShown(!shown)} accessibilityLabel={shown ? hideLabel : showLabel} hitSlop={8}
        style={{ alignSelf: 'stretch', justifyContent: 'center', paddingHorizontal: space(4) }}>
        <Icon name={shown ? 'eyeOff' : 'eye'} size={20} color={c.muted} />
      </Press>
    </View>
  );
}

/** The search box: a magnifier, the field, Return to pick the first result. */
export function SearchField({ value, onChange, placeholder, label, onEnter, onFocus, autoFocus }: {
  value: string; onChange: (v: string) => void; placeholder: string; label: string; onEnter?: () => void; onFocus?: () => void; autoFocus?: boolean;
}) {
  const { c, shadow, scheme } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space(3), minHeight: 50, paddingHorizontal: space(5), borderRadius: radius.md, backgroundColor: c.surface, boxShadow: shadow.card }}>
      <Icon name="search" size={18} color={c.muted} />
      <TextInput value={value} onChangeText={onChange} placeholder={placeholder} accessibilityLabel={label} placeholderTextColor={c.faint}
        autoCorrect={false} autoCapitalize="none" returnKeyType="done" autoFocus={autoFocus} onFocus={onFocus} keyboardAppearance={scheme}
        onSubmitEditing={onEnter} clearButtonMode="while-editing" style={[type.body, { flex: 1, color: c.ink, paddingVertical: space(4) }]} />
    </View>
  );
}

/** A thin bar filled to value / max. `track` tints the empty part (default `line`). */
export function ProgressBar({ value, max, color, track }: { value: number; max: number; color?: string; track?: string }) {
  const { c } = useTheme();
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <View style={{ height: 6, borderRadius: 3, backgroundColor: track ?? c.line, overflow: 'hidden' }}>
      <View style={{ width: `${pct}%`, height: '100%', backgroundColor: color ?? c.accent, borderRadius: 3 }} />
    </View>
  );
}

export function Stepper({ value, onChange, step, min, max, unit, label, format }: {
  value: number; onChange: (v: number) => void; step: number; min: number; max: number; unit: string; label: string; format?: (v: number) => string;
}) {
  return (
    <Card style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: space(3) }}>
      <IconButton name="down" filled label={`${label} −`} onPress={() => onChange(Math.max(min, +(value - step).toFixed(2)))} />
      <View style={{ alignItems: 'center' }}>
        <T v="footnote" color="muted">{label}</T>
        <T v="title-s">{format ? format(value) : value} <T v="footnote" color="muted">{unit}</T></T>
      </View>
      <IconButton name="up" filled label={`${label} +`} onPress={() => onChange(Math.min(max, +(value + step).toFixed(2)))} />
    </Card>
  );
}

/** Scrolls the sheet around back to its top (a new step starts there). */
const SheetTop = createContext<() => void>(() => undefined);

/** A step of a sheet sliding in, as long as the app's screens take. */
const STEP_MS = 280;

/**
 * The steps of one sheet (a list, then the calendar for one of its rows): a
 * deeper step slides in from the right and back out to the right, the one
 * before it leaving to the left, while the sheet grows or shrinks to the new
 * step's height. Never swap a sheet's content without it.
 */
export function SheetSteps({ step, depth, full, children }: {
  /** Which step is showing. */
  step: string;
  /** How deep it is: 0 for the first, 1 for one opened from it. */
  depth: number;
  /** At least a full sheet's height: a step with a search, whose results come and go. */
  full?: boolean;
  children: ReactNode;
}) {
  const { height: screen } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Sheet's own 90 %, less its grabber and the safe area.
  const minHeight = full ? screen * 0.9 - (space(3) + 5 + space(4)) - insets.bottom : undefined;
  const toTop = useContext(SheetTop);
  // The height shown; -1 (its own) until the first step is measured.
  const h = useSharedValue(-1);
  const style = useAnimatedStyle(() => ({ height: h.get() < 0 ? 'auto' : h.get() }));
  const first = useRef(step);
  useEffect(() => {
    if (first.current === step) return;
    first.current = step;
    toTop();
  }, [step, toTop]);
  // A step always comes from, and leaves to, its own side: no direction to
  // remember, which a leaving view would read too late.
  const [enter, exit] = depth > 0 ? [SlideInRight, SlideOutRight] : [SlideInLeft, SlideOutLeft];
  const ease = Easing.out(Easing.cubic);
  return (
    // Out to the sheet's edges, so a step slides past them rather than being cut at the padding.
    <Reanimated.View style={[{ marginHorizontal: -space(7), marginBottom: -space(7), overflow: 'hidden' }, style]}>
      <LayoutAnimationConfig skipEntering>
        <Reanimated.View key={step} entering={enter.duration(STEP_MS).easing(ease)} exiting={exit.duration(STEP_MS).easing(ease)}
          onLayout={(e) => {
            const { height } = e.nativeEvent.layout;
            h.set(h.get() < 0 ? height : withTiming(height, { duration: STEP_MS, easing: ease }));
          }}
          // The room under it is for the last card's or button's shadow, which the clipping would cut.
          style={{ minHeight, paddingHorizontal: space(7), paddingBottom: space(8) }}>
          {children}
        </Reanimated.View>
      </LayoutAnimationConfig>
    </Reanimated.View>
  );
}

/**
 * A sheet that slides up from the bottom over a scrim. Tap the scrim, drag
 * the grabber down or use the system back to close it.
 */
export function Sheet({ open, onClose, onClosed, children, label, full }: {
  open: boolean; onClose: () => void; children: ReactNode; label: string;
  /**
   * Once the sheet is all the way gone, its native modal dismissed. Navigate
   * from here, not from onClose: on iOS, a parent modal (a Moment) torn down
   * while this one is still presented leaves a black screen that eats touches.
   */
  onClosed?: () => void;
  /** Full height whatever the content. */
  full?: boolean;
}) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  /** In the tree. */
  const [mounted, setMounted] = useState(open);
  /** The native modal up: false once the slide down ends, then unmounted when iOS says it's dismissed. */
  const [presented, setPresented] = useState(open);
  const shownChildren = useRef(children);
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const [toTop] = useState(() => () => scroller.current?.scrollTo({ y: 0, animated: false }));
  if (open) shownChildren.current = children;
  const y = useRef(new Animated.Value(1)).current;
  const openRef = useRef(open);
  const onClosedRef = useRef(onClosed);
  useLayoutEffect(() => {
    openRef.current = open;
    onClosedRef.current = onClosed;
  });
  const finish = () => {
    if (openRef.current) return; // reopened meanwhile
    setMounted(false);
    onClosedRef.current?.();
  };

  useEffect(() => {
    if (open) {
      setMounted(true);
      setPresented(true);
      Animated.spring(y, { toValue: 0, useNativeDriver: true, friction: 10, tension: 70 }).start();
    } else if (presented) {
      // Only once it's all the way down: reopened mid-close, the spring above stops this.
      Animated.timing(y, { toValue: 1, duration: 220, useNativeDriver: true }).start(({ finished }) => finished && setPresented(false));
    }
  }, [open, presented, y]);
  // Android has no onDismiss: the modal is gone with the render. On iOS, in
  // case the dismissal is never reported, finish anyway after a while.
  useEffect(() => {
    if (!mounted || presented) return;
    if (Platform.OS !== 'ios') {
      finish();
      return;
    }
    const timer = setTimeout(finish, 600);
    return () => clearTimeout(timer);
  }, [mounted, presented]);

  // Drag the grabber down to close.
  const drag = useRef(new Animated.Value(0)).current;
  const startY = useRef(0);

  if (!mounted) return null;
  return (
    <Modal transparent visible={presented} animationType="none" onRequestClose={onClose} onDismiss={finish}
      statusBarTranslucent navigationBarTranslucent>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim, opacity: y.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel={label} accessibilityRole="button" />
      </Animated.View>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'flex-end' }} pointerEvents="box-none">
        <Animated.View accessibilityViewIsModal accessibilityLabel={label}
          style={{
            maxHeight: '90%', height: full ? '90%' : undefined, backgroundColor: c.paper,
            borderTopLeftRadius: radius['2xl'], borderTopRightRadius: radius['2xl'],
            transform: [{ translateY: Animated.add(y.interpolate({ inputRange: [0, 1], outputRange: [0, 800] }), drag) }],
          }}>
          <View
            onStartShouldSetResponder={() => true}
            onResponderGrant={(e) => {
              startY.current = e.nativeEvent.pageY;
            }}
            onResponderMove={(e) => drag.setValue(Math.max(0, e.nativeEvent.pageY - startY.current))}
            onResponderRelease={(e) => {
              const dy = e.nativeEvent.pageY - startY.current;
              if (dy > 120) {
                onClose();
                setTimeout(() => drag.setValue(0), 260);
              } else Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start();
            }}
            style={{ alignItems: 'center', paddingTop: space(3), paddingBottom: space(4) }}>
            <View style={{ width: 36, height: 5, borderRadius: 3, backgroundColor: c['line-strong'] }} />
          </View>
          <ScrollView ref={scroller} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space(7), paddingBottom: insets.bottom + space(7) }}>
            <SheetTop.Provider value={toTop}>{open ? children : shownChildren.current}</SheetTop.Provider>
          </ScrollView>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** The title of a sheet and an optional line under it; for a step inside the sheet, back above it on the left. */
export function SheetHeader({ title, subtitle, action, onBack, onDone, onClose }: {
  title: ReactNode; subtitle?: ReactNode; action?: ReactNode;
  /** Back to the sheet's step before: top left, over the title, as on a screen. */
  onBack?: () => void;
  /** A "Done" text button on the right, in place of `action`. */
  onDone?: () => void;
  /** A round ✕ on the right, for a sheet with nothing to confirm (read-only), in place of `action`. */
  onClose?: () => void;
}) {
  const { t } = useI18n();
  const { c } = useTheme();
  const head = (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: space(4), marginBottom: space(5) }}>
      <View style={{ flex: 1 }}>
        {typeof title === 'string' ? <T v="title-s" accessibilityRole="header">{title}</T> : title}
        {subtitle != null && (typeof subtitle === 'string' ? <T v="callout" color="muted" style={{ marginTop: space(2) }}>{subtitle}</T> : subtitle)}
      </View>
      {onDone ? <Button small variant="text" onPress={onDone}>{t('app.done')}</Button>
        : onClose ? (
          <Press onPress={onClose} accessibilityLabel={t('app.close')} hitSlop={7}
            style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: c.sunken }}>
            <Icon name="x" size={15} strokeWidth={2.4} color={c['ink-2']} />
          </Press>
        ) : action}
    </View>
  );
  if (!onBack) return head;
  return (
    <View>
      <View style={{ alignItems: 'flex-start', marginLeft: -space(2), marginBottom: space(3) }}>
        <IconButton name="back" filled label={t('app.back')} onPress={onBack} />
      </View>
      {head}
    </View>
  );
}

export function ConfirmHost() {
  const { current, answer, cancelLabel } = useConfirmHost();
  return (
    <Sheet open={!!current} onClose={() => answer(false)} label={current?.question ?? ''}>
      {current && (
        <>
          <SheetHeader title={current.question} subtitle={current.opts.detail} />
          {current.opts.link && (
            <Button variant="text" onPress={() => void WebBrowser.openBrowserAsync(current.opts.link!.url).catch(() => undefined)}
              style={{ alignSelf: 'flex-start', paddingHorizontal: 0, marginTop: -space(3), marginBottom: space(3) }}>
              {current.opts.link.label}
            </Button>
          )}
          <View style={{ gap: space(3) }}>
            <Button block onPress={() => answer(true)}>{current.opts.confirmLabel}</Button>
            <Button block variant="secondary" onPress={() => answer(false)}>{current.opts.cancelLabel ?? cancelLabel}</Button>
          </View>
        </>
      )}
    </Sheet>
  );
}

export function Spinner({ full }: { full?: boolean }) {
  const { c } = useTheme();
  const { t } = useI18n();
  return (
    <View style={full ? { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.paper } : { padding: space(8), alignItems: 'center' }}>
      <ActivityIndicator color={c.accent} accessibilityLabel={t('app.loading')} />
    </View>
  );
}

/**
 * A block standing in for content on its way, a soft light sweeping across it
 * (none with Reduce Motion). Size and corners come from `style`. Silent to
 * screen readers: whatever holds the blocks says it is loading.
 */
export function Shimmer({ style }: { style?: StyleProp<ViewStyle> }) {
  const { c } = useTheme();
  const still = useStill();
  const [width, setWidth] = useState(0);
  const sweep = useSharedValue(0);
  useEffect(() => {
    if (still) return;
    sweep.set(0);
    sweep.set(withRepeat(withTiming(1, { duration: 1300, easing: Easing.inOut(Easing.ease) }), -1));
    return () => cancelAnimation(sweep);
  }, [still, sweep]);
  const light = useAnimatedStyle(() => ({ transform: [{ translateX: (sweep.get() * 2 - 1) * width }] }));
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={[{ backgroundColor: c.sunken, borderRadius: radius.md, overflow: 'hidden' }, style]}>
      {!still && width > 0 && (
        <Reanimated.View style={[StyleSheet.absoluteFill, {
          backgroundImage: `linear-gradient(to right, ${c.surface}00, ${c.surface}99, ${c.surface}00)`,
        }, light]} />
      )}
    </View>
  );
}

/** An empty state: an icon, a line, and an optional action under it. */
export function Empty({ icon, title, detail, action }: { icon?: IconName; title: string; detail?: string; action?: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ alignItems: 'center', paddingVertical: space(10), paddingHorizontal: space(7), gap: space(3) }}>
      {icon && <Icon name={icon} size={36} color={c.faint} />}
      <T v="headline" center>{title}</T>
      {detail && <T v="callout" color="muted" center>{detail}</T>}
      {action}
    </View>
  );
}


// Photos: keys in the photo bucket (EXPO_PUBLIC_PHOTOS_URL), absolute URLs, or
// the old "/recipe-photos/…" paths the old web app served (EXPO_PUBLIC_WEB_ORIGIN),
// as in shared/lib/photoUrl.ts.
const PHOTOS: PhotoOrigins = {
  photos: (process.env.EXPO_PUBLIC_PHOTOS_URL ?? '').replace(/\/$/, ''),
  legacy: (process.env.EXPO_PUBLIC_WEB_ORIGIN ?? '').replace(/\/$/, ''),
};

/** The photo's URL when it can be shown. */
export function photoUrl(path: string | null): string | null {
  return resolvePhoto(path, PHOTOS);
}

/** The small copy of a seed photo (scripts/make_thumbnails.py); other photos as they are. */
export function thumbUrl(path: string | null): string | null {
  return resolveThumb(path, PHOTOS);
}

/**
 * Over a food photo in dark mode: a 10% black veil that takes the glare off
 * white plates and marble (a View, as iOS has no CSS filter). Nothing in light.
 * Inside the photo's box, which clips it to the photo's shape.
 */
export function PhotoDim({ radius: r }: { radius?: number }) {
  const { c, scheme } = useTheme();
  if (scheme !== 'dark') return null;
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: c['photo-dim'], borderRadius: r }]} />;
}

/** A recipe's photo, or its emoji on a warm ground. `thumb` for lists and grids. */
export function RecipePhoto({ recipe, thumb, style, emojiSize = 40 }: {
  recipe: { title: string; tags: string[]; image_path: string | null }; thumb?: boolean; style?: StyleProp<ViewStyle>; emojiSize?: number;
}) {
  const { c } = useTheme();
  const src = thumb ? thumbUrl(recipe.image_path) : photoUrl(recipe.image_path);
  return (
    <View style={[{ backgroundColor: c.sunken, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }, style]}>
      {src
        ? <><Image source={src} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} cachePolicy="disk" recyclingKey={src} /><PhotoDim /></>
        : <Text style={{ fontSize: emojiSize }}>{recipeEmoji(recipe.title, recipe.tags)}</Text>}
    </View>
  );
}
