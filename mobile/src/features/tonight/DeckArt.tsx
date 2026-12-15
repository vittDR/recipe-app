// The illustrated deck cards fanned out: the deal card on Ce soir, a running
// deck's card, and the no-match moment. Which cards show comes from the shared
// pickDeckArt() (shared/lib/deckArt.ts), seeded so a screen keeps the same
// cards across refreshes.
import type { ComponentRef, Ref } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { pickDeckArt } from '@shared/lib/deckArt.ts';
import type { Diet, Mood } from '@shared/lib/types.ts';
import { Icon } from '@/components/ui.tsx';
import { radius, space, useTheme } from '@/theme/index.tsx';

/** The cards' artwork, 150 × 190. */
const RATIO = 150 / 190;

/**
 * Dark mode: a warm brown veil over the pastel cards, so they sit in the brown
 * panel instead of glowing on it (the design's brightness .84, sepia .14 and
 * saturate .92; iOS has no CSS filter). Better still: dark exports of the art.
 */
function ArtTint({ radius: r }: { radius: number }) {
  const { c, scheme } = useTheme();
  if (scheme !== 'dark') return null;
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: c['art-tint'], borderRadius: r }]} />;
}

function FanCard({ src, height, transform, style }: {
  src: string; height: number; transform: NonNullable<ViewStyle['transform']>; style?: StyleProp<ViewStyle>;
}) {
  const width = height * RATIO;
  return (
    <View style={[{
      position: 'absolute', left: '50%', top: '50%', width, height, marginLeft: -width / 2, marginTop: -height / 2,
      borderRadius: radius.xl, boxShadow: '0 8px 20px rgba(0, 0, 0, 0.18)', transform,
    }, style]}>
      <Image source={src} style={{ width, height, borderRadius: radius.xl }} contentFit="cover" />
      <ArtTint radius={radius.xl} />
    </View>
  );
}

/** Three cards for the deal card: the best fit for the mood in front. */
export function DealArt({ seed, mood, diet, height = 250, artRef }: {
  seed: string; mood: Mood | null; diet: Diet; height?: number;
  /** The panel, measured when the deck is dealt: its cards gather into the loader's deck (fanPoses()). */
  artRef?: Ref<ComponentRef<typeof View>>;
}) {
  const { c } = useTheme();
  const [mid, left, right] = pickDeckArt(seed, 3, mood, diet);
  const h = Math.min(190, height * 0.72);
  return (
    <View ref={artRef} accessible={false} style={{ height, borderRadius: radius.xl, overflow: 'hidden', backgroundColor: c['art-panel'] }}>
      <FanCard src={left} height={h} transform={[{ translateX: -h * 0.24 }, { rotate: '-12deg' }]} />
      <FanCard src={right} height={h} transform={[{ translateX: h * 0.24 }, { translateY: -h * 0.04 }, { rotate: '9deg' }]} />
      <FanCard src={mid} height={h} transform={[{ translateY: h * 0.03 }, { rotate: '-2deg' }]} style={{ boxShadow: '0 10px 24px rgba(0, 0, 0, 0.22)' }} />
    </View>
  );
}

const JOIN = { height: 240, card: 168, front: { x: 24, rotate: 4 } };

/**
 * Where JoinArt's front card is on screen, from the panel's place (measured
 * in the window): the deck grows from it (DeckZoom.tsx).
 */
export function joinFront(deckId: string, mood: Mood | null, diet: Diet, panel: { x: number; y: number; width: number; height: number }) {
  const [src] = pickDeckArt(deckId, 2, mood, diet);
  const height = JOIN.card;
  const width = height * RATIO;
  return {
    src, width, height, rotate: JOIN.front.rotate,
    x: panel.x + panel.width / 2 + JOIN.front.x - width / 2,
    y: panel.y + panel.height / 2 - height / 2,
  };
}

/** Two cards on a tint, for a running deck: iris when the partner launched it. Same cards as its no-match screen. */
export function JoinArt({ deckId, mood, diet, iris, artRef }: {
  deckId: string; mood: Mood | null; diet: Diet; iris?: boolean;
  /** The panel, measured when the deck opens: it grows from the front card (joinFront()). */
  artRef?: Ref<ComponentRef<typeof View>>;
}) {
  const { c } = useTheme();
  const [front, back] = pickDeckArt(deckId, 2, mood, diet);
  return (
    <View ref={artRef} accessible={false} style={{ height: JOIN.height, backgroundColor: iris ? c['iris-soft'] : c['art-panel'] }}>
      <FanCard src={back} height={JOIN.card} transform={[{ translateX: -24 }, { rotate: '-9deg' }]} />
      <FanCard src={front} height={JOIN.card} transform={[{ translateX: JOIN.front.x }, { rotate: `${JOIN.front.rotate}deg` }]} />
    </View>
  );
}

/** The no-match moment: this deck's two cards, apart, with a cross between them. */
export function NoMatchArt({ deckId, mood, diet }: { deckId: string; mood: Mood | null; diet: Diet }) {
  const { c, shadow } = useTheme();
  const [right, left] = pickDeckArt(deckId, 2, mood, diet);
  const card = (src: string, transform: NonNullable<ViewStyle['transform']>) => (
    <View style={{ position: 'absolute', top: 10, left: 100 - 52, width: 104, height: 132, borderRadius: 12, boxShadow: '0 8px 20px rgba(0, 0, 0, 0.18)', transform }}>
      <Image source={src} style={{ width: 104, height: 132, borderRadius: 12 }} contentFit="cover" />
      <ArtTint radius={12} />
    </View>
  );
  return (
    <View accessible={false} style={{ width: 200, height: 160, marginBottom: space(4) }}>
      {card(left, [{ translateX: -40 }, { translateY: 8 }, { rotate: '-10deg' }])}
      {card(right, [{ translateX: 40 }, { rotate: '9deg' }])}
      <View style={{
        position: 'absolute', left: 100 - 22, top: 52, width: 44, height: 44, borderRadius: 22,
        backgroundColor: c.surface, boxShadow: shadow.card, alignItems: 'center', justifyContent: 'center',
      }}>
        <Icon name="x" size={22} strokeWidth={2.4} color={c['ink-2']} />
      </View>
    </View>
  );
}
