// 01 Landing's deck, swiped by itself (design/onboarding/HANDOFF.md §4): four
// cards go left or right under a NON / OUI stamp, then the fifth is a match,
// 12 s on a loop. The web app does it in CSS keyframes (app.css "Landing");
// here one Animated clock drives every part with the same timings. Reduced
// motion shows the match, still.
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { useI18n } from '@platform/i18n';
import { LANDING_CARDS as CARDS } from '@web/lib/onboardingArt.ts';
import { AvatarPair } from '@/components/ui.tsx';
import { colors, radius, space, useTheme } from '@/theme/index.tsx';

const LOOP_MS = 12_000;
const CARD_W = 286;
/** The card's photo, cropped to this ratio in src/assets/landing (web). */
const ART_RATIO = 360 / 314;
/** Swipe windows (fraction of the loop) of the four swiped cards; the stamp shows 3 % before. */
const SWIPES = [0.06, 0.2, 0.34, 0.48];
const SWIPE_LEN = 0.08;
/** Cards jump back, invisibly, here. */
const RESET = 0.955;
/** The stage, in design points: 390 wide; everything drawn on it (cards, their throw, confetti) fits 410 tall. */
const STAGE_W = 390;
const STAGE_H = 410;

/** Six confetti pieces around the match, left/top on the 390 pt stage. */
const CONFETTI = [
  { left: 60, top: 60, w: 9, h: 16, c: 'accent', d: 0 },
  { left: 318, top: 70, w: 8, h: 8, c: 'star', d: 0.1 },
  { left: 40, top: 250, w: 8, h: 14, c: 'sage', d: 0.2 },
  { left: 330, top: 230, w: 10, h: 10, c: 'iris', d: 0.05 },
  { left: 90, top: 380, w: 8, h: 8, c: 'star', d: 0.15 },
  { left: 300, top: 370, w: 9, h: 15, c: 'accent', d: 0.25 },
] as const;

/** The deck's cards are pastel: their text is always the light theme's ink. */
const CARD_INK = colors.light.ink;

export function LandingDeck({ you, partner }: { you: string; partner: string }) {
  const { c, shadow } = useTheme();
  const { t } = useI18n();
  const { width } = useWindowDimensions();
  // The room the screen leaves it (it takes what the title and buttons don't).
  const [room, setRoom] = useState(0);
  const [still, setStill] = useState(false);
  const clock = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((on) => alive && setStill(on));
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setStill);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);

  useEffect(() => {
    if (still) {
      // The final match state.
      clock.setValue(0.8);
      return;
    }
    clock.setValue(0);
    const loop = Animated.loop(Animated.timing(clock, { toValue: 1, duration: LOOP_MS, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [still, clock]);

  // Scaled down to the room it has, so the title and buttons always fit above the home indicator.
  const scale = Math.min(1, (width - space(6) * 2) / 330, room / STAGE_H);
  const at = (input: number[], output: number[] | string[]) =>
    clock.interpolate({ inputRange: input, outputRange: output as number[], extrapolate: 'clamp' });

  const stageOpacity = at([0, 0.92, 0.95, 0.96, 1], [1, 1, 0, 0, 1]);

  return (
    <Animated.View accessible={false} importantForAccessibility="no-hide-descendants"
      onLayout={(e) => setRoom(e.nativeEvent.layout.height)}
      style={{ flex: 1, minHeight: 0, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', opacity: stageOpacity, overflow: 'visible' }}>
      {room > 0 && (
        <View style={{ width: STAGE_W, height: STAGE_H, transform: [{ scale }] }}>
          {CONFETTI.map((piece, i) => {
            const s = 0.66 + piece.d * 0.02;
            return (
              <Animated.View key={i} style={{
                position: 'absolute', left: piece.left, top: piece.top, width: piece.w, height: piece.h, borderRadius: 3,
                backgroundColor: c[piece.c],
                opacity: at([0, s, s + 0.04, 0.9, 0.94, 1], [0, 0, 1, 1, 0, 0]),
                transform: [
                  { translateY: at([0, s, 0.9, 1], [10, 10, -30, -30]) },
                  { rotate: at([0, s, 0.9, 1], ['0deg', '0deg', '160deg', '160deg']) },
                ],
              }} />
            );
          })}

          {CARDS.map((card, i) => {
            const z = CARDS.length - i;
            const start = SWIPES[i];
            const tilt = `${card.tilt}deg`;
            let transform;
            let stampOpacity: Animated.AnimatedInterpolation<number> | null = null;
            if (start != null) {
              const dir = card.swipe === 'right' ? 1 : -1;
              const range = [0, start, start + SWIPE_LEN, RESET - 0.0005, RESET, 1];
              transform = [
                { translateX: at(range, [0, 0, 460 * dir, 460 * dir, 0, 0]) },
                { translateY: at(range, [0, 0, 40, 40, 0, 0]) },
                { rotate: at(range, [tilt, tilt, `${24 * dir}deg`, `${24 * dir}deg`, tilt, tilt]) },
              ];
              stampOpacity = at([0, start - 0.03, start + 0.02, start + 0.08, start + 0.09, 1], [0, 0, 1, 1, 0, 0]);
            } else {
              transform = [{ scale: at([0, 0.64, 0.68, 0.92, 0.95, 1], [1, 1, 1.04, 1.04, 1, 1]) }];
            }
            return (
              <Animated.View key={card.name} style={{
                position: 'absolute', left: (STAGE_W - CARD_W) / 2, top: 24, width: CARD_W, zIndex: z,
                borderRadius: 26, overflow: 'hidden', backgroundColor: card.bg, boxShadow: shadow.raised, transform,
              }}>
                <Image source={card.img} contentFit="cover" contentPosition="top" style={{ width: CARD_W, height: CARD_W / ART_RATIO }} />
                <View style={{ gap: 3, paddingTop: 12, paddingHorizontal: space(6), paddingBottom: space(6) }}>
                  <Text style={{ fontSize: 19, fontWeight: '700', letterSpacing: -0.2, color: CARD_INK }}>{t(card.name)}</Text>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: CARD_INK, opacity: 0.62 }}>{t(card.meta)}</Text>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: CARD_INK, opacity: 0.62 }}>
                    {t('recipe.kcal', { n: card.kcal })} · {t('recipe.protein', { n: card.protein })}
                  </Text>
                </View>
                {stampOpacity && (
                  <Animated.View style={[styles.stamp, {
                    opacity: stampOpacity,
                    borderColor: card.swipe === 'right' ? colors.light['sage-strong'] : colors.light['accent-text'],
                    backgroundColor: colors.light.surface,
                  }, card.swipe === 'right'
                    ? { left: 18, transform: [{ rotate: '-12deg' }] }
                    : { right: 18, transform: [{ rotate: '12deg' }] }]}>
                    <Text style={[styles.stampText, { color: card.swipe === 'right' ? colors.light['sage-strong'] : colors.light['accent-text'] }]}>
                      {t(card.swipe === 'right' ? 'ob.landing.yes' : 'ob.landing.no')}
                    </Text>
                  </Animated.View>
                )}
              </Animated.View>
            );
          })}

          <Animated.View style={{
            position: 'absolute', top: -6, left: 0, right: 0, alignItems: 'center', zIndex: 20,
            opacity: at([0, 0.66, 0.7, 0.92, 0.95, 1], [0, 0, 1, 1, 0, 0]),
            transform: [{ scale: at([0, 0.66, 0.7, 0.73, 1], [0.6, 0.6, 1.08, 1, 1]) }],
          }}>
            <View style={{
              flexDirection: 'row', alignItems: 'center', gap: space(3), paddingVertical: 6, paddingLeft: 6, paddingRight: 14,
              borderRadius: radius.xl, backgroundColor: c.accent, boxShadow: shadow.accent,
            }}>
              <AvatarPair people={[
                { id: 'you', name: you, color: c['person-1'] },
                { id: 'partner', name: partner, color: c.iris },
              ]} />
              <Text style={{ fontSize: 16, fontWeight: '800', color: c['on-accent'] }}>{t('ob.landing.match')}</Text>
            </View>
          </Animated.View>
        </View>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  stamp: { position: 'absolute', top: 22, paddingVertical: 6, paddingHorizontal: 12, borderRadius: 10, borderWidth: 3 },
  stampText: { fontSize: 20, fontWeight: '800', letterSpacing: 0.8 },
});
