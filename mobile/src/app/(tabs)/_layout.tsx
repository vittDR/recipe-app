// The four tabs, in a floating glass bar like the web app's: Ce soir,
// Recipes, Groceries, Us. Swiping a deck keeps the bar (deck/[id] lives here).

import { Tabs, type BottomTabBarProps } from 'expo-router/tabs';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useI18n } from '@platform/i18n';
import { Icon, type IconName } from '@/components/Icon.tsx';
import { space, type, useTheme } from '@/theme/index.tsx';

const TABS: { name: string; icon: IconName; label: 'tabs.tonight' | 'tabs.recipes' | 'tabs.groceries' | 'tabs.us' }[] = [
  { name: 'index', icon: 'bowlSteam', label: 'tabs.tonight' },
  { name: 'recipes', icon: 'book', label: 'tabs.recipes' },
  { name: 'groceries', icon: 'basket', label: 'tabs.groceries' },
  { name: 'us', icon: 'people', label: 'tabs.us' },
];

function TabBar({ state, navigateToTab }: BottomTabBarProps) {
  const { c, shadow } = useTheme();
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const current = state.routes[state.index]?.name;
  // A deck belongs to Ce soir.
  const active = current?.startsWith('deck') ? 'index' : current;
  return (
    <View style={{ position: 'absolute', left: space(7), right: space(7), bottom: insets.bottom + 18, flexDirection: 'row', padding: 6, borderRadius: 999, backgroundColor: c.glass, boxShadow: shadow.bar, borderWidth: 0.5, borderColor: c.line }}>
      {TABS.map((tab) => {
        const on = tab.name === active;
        const color = on ? c['accent-text'] : c['ink-2'];
        return (
          <Pressable key={tab.name} accessibilityRole="tab" accessibilityState={{ selected: on }}
            onPress={() => {
              const route = state.routes.find((r) => r.name === tab.name);
              if (route) navigateToTab(route.key);
            }}
            style={{ flex: 1, height: 50, borderRadius: 999, alignItems: 'center', justifyContent: 'center', gap: 3, backgroundColor: on ? c['accent-soft'] : undefined }}>
            <Icon name={tab.icon} color={color} />
            <Text style={[type.tab, { color }]}>{t(tab.label)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function TabsLayout() {
  const { c } = useTheme();
  return (
    <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: c.paper } }}>
      {TABS.map((tab) => <Tabs.Screen key={tab.name} name={tab.name} />)}
      {/* Not href: null. Expo Router redirects away from a focused hidden tab,
          which bounced every deck straight back to Ce soir. TabBar only draws TABS. */}
      <Tabs.Screen name="deck/[id]" />
    </Tabs>
  );
}
