import { StyleSheet, TextInput, View } from 'react-native';
import { PaletteButton } from '@/components/color-wheel';
import { Button } from '@/components/ui/button';
import { useLocale } from '@/store/locale-context';
import { colors, radii, spacing } from '@/theme/theme';

export function NameColorForm({
  placeholder,
  value,
  onChangeText,
  color,
  paletteOpen,
  onPaletteOpen,
  onColor,
  onSubmit,
  submitTitle,
}: {
  placeholder: string;
  value: string;
  onChangeText: (value: string) => void;
  color: string;
  paletteOpen: boolean;
  onPaletteOpen: (open: boolean) => void;
  onColor: (color: string) => void;
  onSubmit: () => void;
  submitTitle?: string;
}) {
  const { t } = useLocale();
  const action = submitTitle || t('create');
  return (
    <View style={styles.create}>
      <View style={styles.nameRow}>
        <TextInput
          value={value}
          onChangeText={onChangeText}
          onSubmitEditing={onSubmit}
          autoFocus
          maxLength={40}
          placeholder={placeholder}
          placeholderTextColor={colors.inkMuted}
          style={[styles.input, styles.flex]}
        />
        <PaletteButton color={color} open={paletteOpen} onOpenChange={onPaletteOpen} onColor={onColor} />
      </View>
      <Button title={action} onPress={onSubmit} />
    </View>
  );
}

const styles = StyleSheet.create({
  create: { gap: spacing.sm },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  flex: { flex: 1 },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    color: colors.ink,
    backgroundColor: colors.surface,
  },
});
