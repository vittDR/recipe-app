// Three illustrated recipe cards fanned out (the web app's .ob-fan): left,
// right, and the one in front. Account, taste quiz intro and Done.
import { View } from 'react-native';
import { Image } from 'expo-image';
import type { Fan as FanArt } from '@web/lib/onboardingArt.ts';
import { radius, space, useTheme } from '@/theme/index.tsx';

const W = 150;
const H = 190;

export function Fan({ art }: { art: FanArt }) {
  const { shadow } = useTheme();
  const [left, right, front] = art;
  const card = (src: string, transform: object[], z: number) => (
    <Image source={src} contentFit="cover"
      style={{ position: 'absolute', width: W, height: H, borderRadius: radius.xl, boxShadow: shadow.raised, zIndex: z, transform: transform as never }} />
  );
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants"
      style={{ height: 250, marginTop: space(6), marginBottom: space(4), alignItems: 'center', justifyContent: 'center' }}>
      {card(left, [{ translateX: -46 }, { rotate: '-12deg' }], 1)}
      {card(right, [{ translateX: 46 }, { translateY: -8 }, { rotate: '9deg' }], 2)}
      {card(front, [{ translateY: 6 }, { rotate: '-2deg' }], 3)}
    </View>
  );
}
