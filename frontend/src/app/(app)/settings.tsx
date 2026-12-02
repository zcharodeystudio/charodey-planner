import { passwordSchema } from '@charodey/validation';
import { Ionicons } from '@expo/vector-icons';
import { Href, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton } from '@/components/back-button';
import { PaletteButton } from '@/components/color-wheel';
import { Button } from '@/components/ui/button';
import { PasswordInput } from '@/components/ui/input';
import { Screen } from '@/components/ui/screen';
import { getErrorMessage } from '@/lib/errors';
import { remindersEnabled, setRemindersEnabled } from '@/lib/notifications';
import { showToast } from '@/lib/toast';
import { useAuth } from '@/store/auth-context';
import { SORTS, usePlanner } from '@/store/planner-context';
import { useTheme } from '@/store/theme-context';
import { colors, radii, spacing } from '@/theme/theme';

export default function SettingsScreen() {
  const theme = useTheme();
  const planner = usePlanner();
  const { changePassword, deleteAccount } = useAuth();
  const insets = useSafeAreaInsets();
  const [reminders, setReminders] = useState(true);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [nextPassword, setNextPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [changing, setChanging] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    void remindersEnabled().then(setReminders);
  }, []);

  const chooseSort = (id: (typeof SORTS)[number]['id']) => {
    planner.setSort(id);
    setSortOpen(false);
  };

  const toggleReminders = (on: boolean) => {
    setReminders(on);
    void setRemindersEnabled(on).then((state) => {
      if (state === 'denied') {
        setReminders(false);
        void setRemindersEnabled(false);
        showToast('Уведомления запрещены в настройках телефона');
      }
    });
  };

  const editCurrentPassword = (value: string) => {
    setCurrentPassword(value);
    setPasswordError('');
  };

  const openPassword = () => {
    setCurrentPassword('');
    setNextPassword('');
    setPasswordError('');
    setPasswordOpen(true);
  };

  const closePassword = () => {
    if (changing) return;
    setPasswordOpen(false);
  };

  const savePassword = async () => {
    const parsed = passwordSchema.safeParse(nextPassword);
    if (!currentPassword) {
      setPasswordError('Введите текущий пароль');
      return;
    }
    if (!parsed.success) {
      setPasswordError(parsed.error.issues[0]?.message ?? 'Введите новый пароль');
      return;
    }
    setPasswordError('');
    setChanging(true);
    try {
      await changePassword(currentPassword, parsed.data);
      setCurrentPassword('');
      setNextPassword('');
      setPasswordOpen(false);
      showToast('Пароль изменён');
    } catch (error) {
      setPasswordError(getErrorMessage(error));
    } finally {
      setChanging(false);
    }
  };

  const removeAccount = async () => {
    if (!deletePassword) {
      setDeleteError('Введите пароль');
      return;
    }
    setDeleteError('');
    setDeleting(true);
    try {
      await deleteAccount(deletePassword);
      router.replace('/(auth)/welcome' as Href);
    } catch (error) {
      setDeleting(false);
      setDeleteError(getErrorMessage(error));
    }
  };

  return (
    <Screen>
      <View style={styles.top}>
        <BackButton label="Профиль" fallback="/(app)/(tabs)/profile" />
        <Text style={styles.heading}>Настройки</Text>
      </View>
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + spacing.xl }]}>
        <View style={styles.card}>
          <View style={styles.row}>
            <View style={styles.copy}>
              <Text style={styles.title}>Уведомления</Text>
              <Text style={styles.hint}>Напоминание приходит в шторку телефона в выбранное время</Text>
            </View>
            <Switch value={reminders} onValueChange={toggleReminders} trackColor={{ true: theme.primary, false: colors.border }} thumbColor={colors.white} />
          </View>
        </View>
        <View style={styles.card}>
          <View style={styles.row}>
            <View style={styles.copy}>
              <Text style={styles.title}>Новые задачи сверху</Text>
              <Text style={styles.hint}>Выключено: в течение дня задачи идут по времени, с раннего к позднему</Text>
            </View>
            <Switch value={planner.newOnTop} onValueChange={planner.setNewOnTop} trackColor={{ true: theme.primary, false: colors.border }} thumbColor={colors.white} />
          </View>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Сортировка" onPress={() => setSortOpen(true)} style={styles.card}>
          <View style={styles.row}>
            <View style={styles.copy}>
              <Text style={styles.title}>Сортировка</Text>
              <Text style={styles.hint}>{SORTS.find((item) => item.id === planner.sort)?.label ?? 'По времени'}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
          </View>
        </Pressable>
        <View style={styles.card}>
          <View style={styles.row}>
            <View style={styles.copy}>
              <Text style={styles.title}>Цвет</Text>
              <Text style={styles.hint}>Акцент кнопок и вкладок</Text>
            </View>
            <PaletteButton color={theme.primary} open={paletteOpen} onOpenChange={setPaletteOpen} onColor={theme.setAccentColor} />
          </View>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Пароль" onPress={openPassword} style={styles.card}>
          <View style={styles.row}>
            <View style={styles.copy}>
              <Text style={styles.title}>Пароль</Text>
              <Text style={styles.hint}>Сменить пароль</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
          </View>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => setDeleteOpen(true)} style={styles.deleteRow}>
          <Text style={styles.delete}>Удалить аккаунт</Text>
          <Text style={styles.hint}>Задачи, заметки и списки удалятся вместе с аккаунтом</Text>
        </Pressable>
      </ScrollView>
      <Modal visible={sortOpen} transparent animationType="fade" onRequestClose={() => setSortOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setSortOpen(false)}>
          <Pressable style={styles.dialog} onPress={() => undefined}>
            <Text style={styles.title}>Сортировка</Text>
            {SORTS.map((item) => {
              const active = planner.sort === item.id;
              return (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  onPress={() => chooseSort(item.id)}
                  style={styles.option}
                >
                  <Text style={[styles.optionText, active && styles.optionOn, active && { color: theme.primaryPressed }]}>{item.label}</Text>
                  {active ? <Ionicons name="checkmark" size={18} color={theme.primary} /> : null}
                </Pressable>
              );
            })}
          </Pressable>
        </Pressable>
      </Modal>
      <Modal visible={passwordOpen} transparent animationType="fade" onRequestClose={closePassword}>
        <Pressable style={styles.backdrop} onPress={closePassword}>
          <Pressable style={styles.dialog} onPress={() => undefined}>
            <Text style={styles.title}>Пароль</Text>
            <PasswordInput
              label="Текущий пароль"
              value={currentPassword}
              onChangeText={editCurrentPassword}
            />
            <PasswordInput label="Новый пароль" value={nextPassword} onChangeText={setNextPassword} error={passwordError} />
            <Button title="Сохранить" onPress={() => void savePassword()} loading={changing} />
          </Pressable>
        </Pressable>
      </Modal>
      <Modal visible={deleteOpen} transparent animationType="fade" onRequestClose={() => setDeleteOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setDeleteOpen(false)}>
          <Pressable style={styles.dialog} onPress={() => undefined}>
            <Text style={styles.title}>Удалить аккаунт?</Text>
            <Text style={styles.hint}>Это нельзя отменить. Введите пароль.</Text>
            <PasswordInput
              label="Пароль"
              value={deletePassword}
              onChangeText={(value) => {
                setDeletePassword(value);
                setDeleteError('');
              }}
              error={deleteError}
            />
            <Button title="Удалить" variant="danger" onPress={() => void removeAccount()} loading={deleting} />
          </Pressable>
        </Pressable>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.xs },
  heading: { fontSize: 28, fontWeight: '800', color: colors.text },
  body: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, gap: spacing.sm },
  card: { backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  copy: { flex: 1, gap: 4 },
  title: { fontSize: 16, fontWeight: '700', color: colors.text },
  hint: { fontSize: 13, lineHeight: 18, color: colors.textSecondary },
  option: { flexDirection: 'row', alignItems: 'center', minHeight: 40 },
  optionText: { flex: 1, fontSize: 16, color: colors.text },
  optionOn: { fontWeight: '800' },
  deleteRow: { gap: 4, paddingVertical: spacing.sm },
  delete: { fontSize: 16, fontWeight: '700', color: colors.error },
  backdrop: { flex: 1, backgroundColor: 'rgba(26, 8, 48, 0.45)', justifyContent: 'center', padding: spacing.lg },
  dialog: { backgroundColor: colors.surface, borderRadius: radii.xl, padding: spacing.lg, gap: spacing.sm },
});
