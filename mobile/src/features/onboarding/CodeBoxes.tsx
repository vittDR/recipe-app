// The six boxes of an invite code: shown on Invite, typed into on Join.
import { View } from 'react-native';
import { radius, space, useTheme } from '@/theme/index.tsx';
import { T } from '@/components/ui.tsx';
import { CODE_LENGTH } from './invite.ts';

export function CodeBoxes({ code, current, error }: {
  code: string;
  /** The box the next character goes in (Join). */
  current?: number;
  error?: boolean;
}) {
  const { c, shadow } = useTheme();
  // Stretched: the boxes share the width there is, so in a parent that centres
  // its children (Invite) they would have none, and not show.
  return (
    <View accessible={false} style={{ flexDirection: 'row', gap: space(2), justifyContent: 'center', alignSelf: 'stretch' }}>
      {Array.from({ length: CODE_LENGTH }, (_, i) => {
        const on = i === current;
        return (
          <View key={i} style={{
            flex: 1, maxWidth: 52, aspectRatio: 0.82, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center',
            backgroundColor: c.surface, boxShadow: shadow.card,
            borderWidth: on || error ? 2 : 0, borderColor: error ? c.danger : c.accent,
          }}>
            <T v="title-m" style={{ fontVariant: ['tabular-nums'] }}>{code[i] ?? ''}</T>
          </View>
        );
      })}
    </View>
  );
}
