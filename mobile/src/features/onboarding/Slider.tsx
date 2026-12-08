// A slider (the web app's input type=range .slider): a terracotta fill, a
// white knob, dragged or tapped anywhere on the track; VoiceOver and
// TalkBack step it with swipe up / down.
import { useRef, useState } from 'react';
import { PanResponder, View, type GestureResponderEvent } from 'react-native';
import { useTheme } from '@/theme/index.tsx';

const KNOB = 28;

export function Slider({ value, min, max, step, onChange, label, valueText }: {
  value: number; min: number; max: number; step: number; onChange: (v: number) => void; label: string; valueText?: string;
}) {
  const { c, shadow } = useTheme();
  const [width, setWidth] = useState(0);
  const latest = useRef({ width, min, max, step, onChange, value });
  latest.current = { width, min, max, step, onChange, value };

  const fromX = (x: number) => {
    const { width: w, min: lo, max: hi, step: s } = latest.current;
    const usable = Math.max(1, w - KNOB);
    const ratio = Math.min(1, Math.max(0, (x - KNOB / 2) / usable));
    const raw = lo + ratio * (hi - lo);
    return Math.min(hi, Math.max(lo, Math.round((raw - lo) / s) * s + lo));
  };
  const move = (e: GestureResponderEvent) => {
    const v = fromX(e.nativeEvent.locationX);
    if (v !== latest.current.value) latest.current.onChange(v);
  };
  const responder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: move,
    onPanResponderMove: move,
  })).current;

  const pct = (value - min) / (max - min);
  const x = pct * Math.max(0, width - KNOB);
  return (
    <View accessible accessibilityRole="adjustable" accessibilityLabel={label}
      accessibilityValue={{ min, max, now: value, text: valueText }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => onChange(Math.min(max, Math.max(min, value + (e.nativeEvent.actionName === 'increment' ? step : -step))))}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ height: 40, justifyContent: 'center' }} {...responder.panHandlers}>
      <View pointerEvents="none" style={{ height: 6, borderRadius: 3, marginHorizontal: KNOB / 2, backgroundColor: c.line, overflow: 'hidden' }}>
        <View style={{ width: x, height: '100%', backgroundColor: c.accent }} />
      </View>
      <View pointerEvents="none" style={{
        position: 'absolute', left: x, width: KNOB, height: KNOB, borderRadius: KNOB / 2,
        backgroundColor: c['on-accent'], boxShadow: shadow.knob,
      }} />
    </View>
  );
}
