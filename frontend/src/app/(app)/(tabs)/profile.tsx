import { nameSchema } from '@charodey/validation';
import { Ionicons } from '@expo/vector-icons';
import { Href, router } from 'expo-router';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Screen } from '@/components/ui/screen';
import { getErrorMessage } from '@/lib/errors';
import { localizeMessage } from '@/lib/i18n';
import { showToast } from '@/lib/toast';
import { useAuth } from '@/store/auth-context';
import { useLocale } from '@/store/locale-context';
import { useTheme } from '@/store/theme-context';
import { colors, radii, spacing } from '@/theme/theme';

export default function ProfileScreen() {
  const { t } = useLocale();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { user, logout, rename } = useAuth();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(user?.name ?? '');
  const [nameError, setNameError] = useState('');
  const [saving, setSaving] = useState(false);
  const initial = user?.name?.trim().charAt(0).toUpperCase() || '?';

  const openEditor = () => {
    setName(user?.name ?? '');
    setNameError('');
    setOpen(true);
  };

  const closeEditor = () => {
    if (saving) return;
    setOpen(false);
  };

  const saveName = async () => {
    const parsed = nameSchema.safeParse(name);
    if (!parsed.success) {
      setNameError(localizeMessage(parsed.error.issues[0]?.message ?? t('enterName')));
      return;
    }
    if (parsed.data === user?.name) {
      setOpen(false);
      return;
    }
    setNameError('');
    setSaving(true);
    try {
      await rename(parsed.data);
      setOpen(false);
      showToast(t('nameSaved'));
    } catch (error) {
      setNameError(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen>
      <View style={styles.scroll}>
        <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 72 }]} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <Text style={styles.heading}>{t('profile')}</Text>
          <View style={styles.card}>
            <Pressable accessibilityRole="button" accessibilityLabel={t('editProfile')} onPress={openEditor} style={styles.identity}>
              <View style={[styles.avatar, { backgroundColor: theme.primaryMuted }]}>
                <Text style={[styles.initial, { color: theme.primaryPressed }]}>{initial}</Text>
              </View>
              <Text style={styles.name} numberOfLines={1}>{user?.name}</Text>
              <Text style={styles.email}>{user?.email}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('logOut')}
              hitSlop={8}
              onPress={() => {
                void logout().then(() => router.replace('/(auth)/welcome' as Href));
              }}
              style={styles.logout}
            >
              <Ionicons name="log-out-outline" size={22} color={colors.textSecondary} />
            </Pressable>
          </View>
          <Modal visible={open} transparent animationType="fade" onRequestClose={closeEditor}>
            <Pressable style={styles.backdrop} onPress={closeEditor}>
              <Pressable style={styles.dialog} onPress={() => undefined}>
                <Text style={styles.dialogTitle}>{t('profile')}</Text>
                <Text style={styles.email}>{user?.email}</Text>
                <Input
                  label={t('name')}
                  value={name}
                  onChangeText={(value) => {
                    setName(value);
                    setNameError('');
                  }}
                  error={nameError}
                  maxLength={60}
                  autoCapitalize="words"
                />
                <Button title={t('save')} onPress={() => void saveName()} loading={saving} />
              </Pressable>
            </Pressable>
          </Modal>

          <Pressable accessibilityRole="button" onPress={() => router.push('/(app)/settings' as Href)} style={styles.link}>
            <View style={styles.linkCopy}>
              <Text style={styles.linkTitle}>{t('settings')}</Text>
              <Text style={styles.hint}>{t('settingsHint')}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
          </Pressable>
        </ScrollView>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  heading: {
    fontSize: 28,
    fontWeight: '800',
    color: colors.text,
    paddingTop: spacing.sm,
  },
  body: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.lg,
    gap: spacing.sm,
  },
  card: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.lg,
    borderRadius: radii.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.sm,
  },
  logout: { position: 'absolute', top: spacing.sm, right: spacing.sm, zIndex: 2, width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  identity: { alignItems: 'center', gap: spacing.sm, alignSelf: 'stretch' },
  avatar: {
    width: 72,
    height: 72,
    borderRadius: radii.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initial: { fontSize: 28, fontWeight: '800' },
  name: { fontSize: 20, fontWeight: '800', color: colors.ink, paddingHorizontal: spacing.lg },
  email: { fontSize: 15, color: colors.inkMuted },
  section: { fontSize: 14, fontWeight: '800', color: colors.textSecondary },
  fold: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 36 },
  settings: { gap: spacing.md },
  setting: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  link: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48 },
  linkCopy: { flex: 1, gap: 2 },
  linkTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  modeTitle: { flex: 1, fontSize: 16, fontWeight: '700', color: colors.text },
  hint: { fontSize: 13, lineHeight: 18, color: colors.textSecondary },
  backdrop: { flex: 1, backgroundColor: 'rgba(26, 8, 48, 0.45)', justifyContent: 'center', padding: spacing.lg },
  dialog: { backgroundColor: colors.surface, borderRadius: radii.xl, padding: spacing.lg, gap: spacing.sm },
  dialogTitle: { fontSize: 20, fontWeight: '800', color: colors.text },
});
