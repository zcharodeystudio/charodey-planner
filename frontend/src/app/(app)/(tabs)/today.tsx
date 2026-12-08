import { Ionicons } from '@expo/vector-icons';
import { Href, router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, type TaskListItem } from '@/api/client';
import { leaveTo } from '@/components/back-button';
import { PeriodSheet } from '@/components/period-sheet';
import { TaskList } from '@/components/task-list';
import { Screen } from '@/components/ui/screen';
import { formatDayLabel, formatLongDate, todayISO, type ViewRange } from '@/lib/dates';
import { t } from '@/lib/i18n';
import { useAndroidBack } from '@/lib/android-back';
import { useLocale } from '@/store/locale-context';
import { useSelectedDate } from '@/store/date-context';
import { SORTS, usePlanner, type TaskLayout, type TaskScope } from '@/store/planner-context';
import { useTheme } from '@/store/theme-context';
import { colors, radii, spacing } from '@/theme/theme';

const FILTERS: Array<{ kind: 'range'; id: ViewRange } | { kind: 'scope'; id: Exclude<TaskScope, 'all'> }> = [
  { kind: 'range', id: 'all' },
  { kind: 'range', id: 'day' },
  { kind: 'range', id: 'week' },
  { kind: 'range', id: 'month' },
  { kind: 'range', id: 'custom' },
  { kind: 'scope', id: 'favorites' },
  { kind: 'scope', id: 'overdue' },
  { kind: 'scope', id: 'untimed' },
];

const LAYOUTS: { id: TaskLayout }[] = [{ id: 'list' }, { id: 'dates' }, { id: 'calendar' }];

function filterLabel(item: (typeof FILTERS)[number]) {
  if (item.kind === 'scope') {
    if (item.id === 'favorites') return t('favorites');
    if (item.id === 'overdue') return t('overdue');
    return t('untimed');
  }
  if (item.id === 'all') return t('all');
  if (item.id === 'day') return t('today');
  if (item.id === 'week') return t('week');
  if (item.id === 'month') return t('month');
  return t('custom');
}

function layoutLabel(id: TaskLayout) {
  if (id === 'dates') return t('layoutDates');
  if (id === 'calendar') return t('layoutCalendar');
  return t('layoutList');
}

export default function TodayScreen() {
  const { t } = useLocale();
  const theme = useTheme();
  const planner = usePlanner();
  const { date, setDate } = useSelectedDate();
  const insets = useSafeAreaInsets();
  const [calendar, setCalendar] = useState(false);
  const [periodOpen, setPeriodOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [lists, setLists] = useState<TaskListItem[]>([]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      api
        .lists()
        .then((next) => {
          if (active) setLists(next);
        })
        .catch(() => undefined);
      return () => {
        active = false;
      };
    }, []),
  );

  const onHardwareBack = useCallback(() => {
    if (menu) {
      setMenu(false);
      return true;
    }
    if (periodOpen) {
      setPeriodOpen(false);
      return true;
    }
    if (calendar) {
      setCalendar(false);
      return true;
    }
    if (planner.listId) {
      planner.apply({ listId: null, scope: 'all' });
      leaveTo(() => router.navigate('/(app)/(tabs)/lists' as Href));
      return true;
    }
    return false;
  }, [calendar, menu, periodOpen, planner]);
  useAndroidBack(onHardwareBack);

  const listName = lists.find((list) => list.id === planner.listId)?.name;
  const period =
    planner.scope === 'favorites'
      ? t('favorites')
      : planner.scope === 'overdue'
        ? t('overdue')
        : planner.scope === 'untimed'
          ? t('untimed')
          : planner.range === 'all'
            ? t('all')
            : planner.range === 'week'
              ? t('week')
              : planner.range === 'month'
                ? t('month')
                : planner.range === 'custom' && planner.rangeFrom && planner.rangeTo && planner.rangeFrom !== planner.rangeTo
                  ? `${formatLongDate(planner.rangeFrom)} — ${formatLongDate(planner.rangeTo)}`
                  : planner.range === 'custom' && planner.rangeFrom
                    ? formatDayLabel(planner.rangeFrom)
                    : planner.range === 'custom'
                      ? t('custom')
                      : t('today');
  const title =
    planner.scope === 'favorites' ? t('favorites') : planner.scope === 'overdue' ? t('overdue') : planner.scope === 'untimed' ? t('untimed') : listName || t('tasks');

  return (
    <Screen>
      <View style={styles.header}>
        <View style={styles.headerCopy}>
          {planner.listId ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('allLists')}
              onPress={() => {
                planner.apply({ listId: null, scope: 'all' });
                leaveTo(() => router.navigate('/(app)/(tabs)/lists' as Href));
              }}
              hitSlop={8}
              style={styles.back}
            >
              <Ionicons name="chevron-back" size={22} color={colors.text} />
              <Text style={styles.backText}>{t('allLists')}</Text>
            </Pressable>
          ) : null}
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          <View style={styles.periodRow}>
            <Pressable accessibilityRole="button" accessibilityLabel={t('period')} onPress={() => setPeriodOpen(true)} style={styles.periodBtn}>
              <Text style={[styles.periodText, { color: theme.primaryPressed }]} numberOfLines={1}>
                {period}
              </Text>
              <Ionicons name="chevron-down" size={16} color={theme.primaryPressed} />
            </Pressable>
            {planner.scope === 'all' && planner.range === 'custom' ? (
              <Pressable accessibilityRole="button" accessibilityLabel={t('calendar')} onPress={() => setCalendar(true)} hitSlop={8} style={styles.iconBtn}>
                <Ionicons name="calendar-outline" size={22} color={colors.text} />
              </Pressable>
            ) : null}
          </View>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={t('lists')} onPress={() => router.navigate('/(app)/(tabs)/lists' as Href)} hitSlop={8} style={styles.iconBtn}>
          <Ionicons name="list-outline" size={22} color={colors.text} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t('more')} onPress={() => setMenu(true)} hitSlop={8} style={styles.iconBtn}>
          <Ionicons name="ellipsis-vertical" size={22} color={colors.text} />
        </Pressable>
      </View>
      <TaskList date={date} tools />
      <PeriodSheet visible={calendar} onClose={() => setCalendar(false)} />
      <Modal visible={periodOpen} transparent animationType="fade" onRequestClose={() => setPeriodOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setPeriodOpen(false)}>
          <View style={[styles.dropdown, { marginTop: insets.top + 72 }]}>
            {FILTERS.map((item) => {
              const active = item.kind === 'scope' ? planner.scope === item.id : planner.scope === 'all' && planner.range === item.id;
              const label = filterLabel(item);
              return (
                <Pressable
                  key={item.id}
                  onPress={() => {
                    if (item.kind === 'scope') planner.apply({ scope: item.id, listId: null, rangePinned: true });
                    else {
                      if (item.id === 'day') setDate(todayISO());
                      planner.apply({ range: item.id, scope: 'all', rangePinned: true });
                    }
                    setPeriodOpen(false);
                  }}
                  style={[styles.dropdownItem, active && { backgroundColor: theme.primaryMuted }]}
                >
                  <Text style={[styles.dropdownText, active && { color: theme.primaryPressed }]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Modal>
      <Modal visible={menu} transparent animationType="fade" onRequestClose={() => setMenu(false)}>
        <Pressable style={styles.backdrop} onPress={() => setMenu(false)}>
          <View style={[styles.dropdown, styles.menuDrop, { marginTop: insets.top + 8 }]}>
            <Text style={styles.menuLabel}>{t('sort')}</Text>
            {SORTS.map((item) => {
              const active = pending === item.id || (!pending && planner.sort === item.id);
              return (
                <Pressable
                  key={item.id}
                  disabled={pending !== null}
                  onPress={() => {
                    if (pending) return;
                    setPending(item.id);
                    setTimeout(() => {
                      planner.setSort(item.id);
                      setMenu(false);
                      setPending(null);
                    }, 160);
                  }}
                  style={[styles.dropdownItem, active && { backgroundColor: theme.primaryMuted }, pending !== null && pending !== item.id && styles.dimmed]}
                >
                  <Text style={[styles.dropdownText, active && { color: theme.primaryPressed }]}>{item.id === 'important' ? t('sortImportant') : t('sortTime')}</Text>
                </Pressable>
              );
            })}
            <Text style={styles.menuLabel}>{t('howToShow')}</Text>
            {LAYOUTS.map((item) => {
              const active = pending === item.id || (!pending && planner.layout === item.id);
              const label = layoutLabel(item.id);
              return (
                <Pressable
                  key={item.id}
                  disabled={pending !== null}
                  onPress={() => {
                    if (pending) return;
                    setPending(item.id);
                    setTimeout(() => {
                      planner.apply({ layout: item.id });
                      setMenu(false);
                      setPending(null);
                    }, 160);
                  }}
                  style={[styles.dropdownItem, active && { backgroundColor: theme.primaryMuted }, pending !== null && pending !== item.id && styles.dimmed]}
                >
                  <Text style={[styles.dropdownText, active && { color: theme.primaryPressed }]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    zIndex: 2,
  },
  headerCopy: { flex: 1, gap: 4 },
  back: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', minHeight: 32 },
  backText: { fontSize: 16, fontWeight: '700', color: colors.text },
  periodRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  periodBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    maxWidth: '80%',
    minHeight: 36,
    paddingHorizontal: 2,
  },
  periodText: { fontWeight: '700', fontSize: 14, flexShrink: 1 },
  dimmed: { opacity: 0.35 },
  iconBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 28, fontWeight: '800', color: colors.text },
  backdrop: { flex: 1, backgroundColor: 'rgba(26, 8, 48, 0.28)' },
  dropdown: {
    alignSelf: 'flex-start',
    marginLeft: spacing.lg,
    minWidth: 180,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    paddingVertical: spacing.xs,
  },
  menuDrop: { alignSelf: 'flex-end', marginRight: spacing.lg, marginLeft: 0 },
  menuLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.textSecondary,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: 4,
  },
  dropdownItem: { paddingHorizontal: spacing.md, paddingVertical: 12 },
  dropdownText: { fontSize: 15, fontWeight: '700', color: colors.ink },
});
