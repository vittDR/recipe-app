// The household's name as its page's title, changed in place: a tap turns it
// into a field in the same type; leaving the field saves it.
import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { useI18n } from '@platform/i18n';
import { Icon, Press, T } from '@/components/ui.tsx';
import { space, touch, type, useTheme } from '@/theme/index.tsx';

export function HouseholdName({ name, onRename }: {
  name: string;
  /** Saves the new name; resolves once `name` has it (or it failed). */
  onRename: (name: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const { c, scheme } = useTheme();
  const [draft, setDraft] = useState<string | null>(null);
  // The new name, shown while it saves.
  const [saving, setSaving] = useState<string | null>(null);
  const shown = saving ?? name;

  const commit = () => {
    const next = draft?.trim();
    setDraft(null);
    if (!next || next === shown) return;
    setSaving(next);
    void onRename(next).finally(() => setSaving(null));
  };

  // The line under the field is there from the start, clear, so nothing moves when it turns terracotta.
  const line = { minHeight: touch, borderBottomWidth: 2 } as const;
  if (draft !== null) {
    return (
      <View style={{ ...line, justifyContent: 'center', borderBottomColor: c.accent }}>
        <TextInput autoFocus value={draft} onChangeText={setDraft} maxLength={60} accessibilityLabel={t('household.name')}
          returnKeyType="done" keyboardAppearance={scheme} selectionColor={c.accent} onBlur={commit}
          style={[type['title-m'], { color: c.ink, padding: 0 }]} />
      </View>
    );
  }
  return (
    <Press onPress={() => setDraft(shown)} accessibilityLabel={`${t('household.name')}, ${shown}`}
      style={{ ...line, flexDirection: 'row', alignItems: 'center', gap: space(3), alignSelf: 'flex-start', borderBottomColor: 'transparent' }}>
      <T v="title-m" accessibilityRole="header" style={{ flexShrink: 1 }}>{shown}</T>
      <Icon name="pencil" size={18} color={c.muted} />
    </Press>
  );
}
