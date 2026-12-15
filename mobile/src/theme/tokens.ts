// Household Warm v2 for React Native, read from the same files the web app's
// tokens.css is generated from (design/tokens.json + design/tokens.app.json),
// so a new tokens file from the design system restyles both apps.

import ds from '@design/tokens.json';
import app from '@design/tokens.app.json';
import type { TextStyle } from 'react-native';

export type Scheme = 'light' | 'dark';

type Value = string | { light: string; dark: string };
const pick = (v: Value, scheme: Scheme) => (typeof v === 'string' ? v : v[scheme]);
const px = (v: string) => parseFloat(v);

function palette(scheme: Scheme) {
  const out: Record<string, string> = {};
  for (const t of ds.color.tokens) out[t.name] = pick(t.value as Value, scheme);
  for (const [name, v] of Object.entries(app.color)) out[name] = pick(v as Value, scheme);
  app.member.forEach((c, i) => (out[`member-${i}`] = c));
  return out;
}

/** Colour names as in tokens.json: c.paper, c['accent-soft'], c['ink-2']… */
export type Colors = Record<
  (typeof ds.color.tokens)[number]['name'] | keyof typeof app.color | `member-${number}`,
  string
>;

export const colors: Record<Scheme, Colors> = {
  light: palette('light') as Colors,
  dark: palette('dark') as Colors,
};

/** space(1) … space(10): 4, 6, 8, 12, 14, 16, 20, 24, 32, 40. */
const spaceTable: Record<string, number> = {};
for (const t of ds.spacing.tokens) spaceTable[t.name] = px(t.value);
for (const [name, v] of Object.entries(app.spacing)) spaceTable[name] = px(v);
export const space = (n: number): number => spaceTable[`space-${n}`] ?? 0;

export const radius = Object.fromEntries(ds.radius.tokens.map((t) => [t.name.replace('radius-', ''), px(t.value)])) as Record<
  'sm' | 'chip' | 'md' | 'lg' | 'xl' | '2xl' | 'full',
  number
>;

type Style = { name: string; fontSize: string; lineHeight: string; fontWeight: number; letterSpacing?: string };
const styles: Style[] = [
  ...ds.type.groups.flatMap((g) => g.styles as Style[]),
  ...Object.entries(app.type).map(([name, s]) => ({ name, ...s }) as Style),
];

export type TypeName = 'title-l' | 'title-m' | 'title-s' | 'section' | 'headline' | 'body' | 'callout' | 'label' | 'caption' | 'tab' | 'footnote';

/** Text styles: type.body, type['title-l']… (letter spacing in em turned into points). */
export const type = Object.fromEntries(
  styles.map((s) => {
    const size = px(s.fontSize);
    const tracking = s.letterSpacing?.endsWith('em') ? parseFloat(s.letterSpacing) * size : 0;
    const style: TextStyle = {
      fontSize: size,
      lineHeight: px(s.lineHeight),
      fontWeight: String(s.fontWeight) as TextStyle['fontWeight'],
      letterSpacing: tracking,
    };
    return [s.name, style];
  }),
) as Record<TypeName, TextStyle>;

const NO_SHADOW = '0 0 0 transparent';

/** CSS box shadows (React Native's boxShadow takes the same syntax). */
export const shadows: Record<Scheme, Record<'card' | 'raised' | 'accent' | 'bar' | 'control' | 'knob', string>> = {
  light: {
    card: ds.shadow.tokens.find((t) => t.name === 'shadow-card')!.value,
    raised: ds.shadow.tokens.find((t) => t.name === 'shadow-raised')!.value,
    accent: ds.shadow.tokens.find((t) => t.name === 'shadow-accent')!.value,
    bar: app.shadow['shadow-bar'].light,
    control: app.shadow['shadow-control'].light,
    knob: app.shadow['shadow-knob'].light,
  },
  // Dark is flat: layers part by colour alone, so cards, buttons and controls
  // cast nothing (an invisible shadow, so the ones built into longer strings
  // still parse). The floating tab bar keeps its shadow.
  dark: {
    card: NO_SHADOW,
    raised: NO_SHADOW,
    accent: NO_SHADOW,
    control: NO_SHADOW,
    bar: app.shadow['shadow-bar'].dark,
    knob: app.shadow['shadow-knob'].dark,
  },
};

export const touch = px(app['touch-target']);
