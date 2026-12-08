import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { occursOn } from '@charodey/validation';
import type { Task } from '@/api/client';
import { weekdayLabels, formatDayLabel, formatMonthTitle, monthCells, parseISODate, shiftDays, startOfWeek, todayISO, weekDays } from '@/lib/dates';
import { useLocale } from '@/store/locale-context';
import { useTheme } from '@/store/theme-context';
import { colors, radii, spacing } from '@/theme/theme';

export function TaskCalendar({
  tasks,
  anchor,
  mode,
  onMode,
  onAnchor,
  onOpen,
  onOpenDay,
}: {
  tasks: Task[];
  anchor: string;
  mode: 'week' | 'month';
  onMode: (mode: 'week' | 'month') => void;
  onAnchor: (day: string) => void;
  onOpen: (task: Task) => void;
  onOpenDay?: (day: string) => void;
}) {
  const { t } = useLocale();
  const theme = useTheme();
  const weekdays = weekdayLabels();
  const today = todayISO();
  const parsed = parseISODate(anchor);
  const days = mode === 'week' ? weekDays(anchor) : [];
  const cells = mode === 'month' ? monthCells(parsed.getFullYear(), parsed.getMonth()) : [];

  const onDay = (day: string) => tasks.filter((task) => occursOn(task, day)).sort((left, right) => (left.time ?? '99:99').localeCompare(right.time ?? '99:99'));

  return (
    <View style={styles.wrap}>
      <View style={styles.toolbar}>
        <Pressable accessibilityLabel={t('back')} hitSlop={8} onPress={() => onAnchor(mode === 'week' ? shiftDays(startOfWeek(anchor), -7) : shiftMonth(anchor, -1))}>
          <Ionicons name="chevron-back" size={22} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>{mode === 'week' ? formatDayLabel(startOfWeek(anchor)) : formatMonthTitle(parsed.getFullYear(), parsed.getMonth())}</Text>
        <Pressable accessibilityLabel={t('forward')} hitSlop={8} onPress={() => onAnchor(mode === 'week' ? shiftDays(startOfWeek(anchor), 7) : shiftMonth(anchor, 1))}>
          <Ionicons name="chevron-forward" size={22} color={colors.text} />
        </Pressable>
        <View style={styles.modes}>
          {(['week', 'month'] as const).map((item) => (
            <Pressable key={item} onPress={() => onMode(item)} style={[styles.mode, mode === item && { backgroundColor: theme.primaryMuted }]}>
              <Text style={[styles.modeText, mode === item && { color: theme.primaryPressed }]}>{item === 'week' ? t('week') : t('month')}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      {mode === 'week' ? (
        <View style={styles.week}>
          {days.map((day, index) => (
            <View key={day} style={[styles.column, day === today && { borderColor: theme.primary }]}>
              <Pressable onPress={() => onOpenDay?.(day)}>
                <Text style={[styles.dayName, day === today && { color: theme.primaryPressed }]}>{weekdays[index]}</Text>
                <Text style={[styles.dayNum, day === today && { color: theme.primaryPressed }]}>{Number(day.slice(8))}</Text>
              </Pressable>
              {onDay(day).map((task) => (
                <Pressable key={task.id} onPress={() => onOpen(task)} style={[styles.chip, { backgroundColor: theme.primaryMuted }]}>
                  <Text style={[styles.chipText, task.done && styles.done]} numberOfLines={3}>
                    {task.title}
                  </Text>
                </Pressable>
              ))}
            </View>
          ))}
        </View>
      ) : (
        <View>
          <View style={styles.weekNames}>
            {weekdays.map((name) => (
              <Text key={name} style={styles.weekName}>
                {name}
              </Text>
            ))}
          </View>
          <View style={styles.grid}>
            {cells.map((day, index) => (
              <Pressable key={`${day ?? 'empty'}-${index}`} disabled={!day} onPress={() => day && (onOpenDay ? onOpenDay(day) : onAnchor(day))} style={styles.cell}>
                {day ? (
                  <>
                    <Text style={[styles.cellNum, day === today && { color: theme.primaryPressed }]}>{Number(day.slice(8))}</Text>
                    {onDay(day)
                      .slice(0, 2)
                      .map((task) => (
                        <Pressable key={task.id} onPress={() => onOpen(task)} style={[styles.mini, { backgroundColor: theme.primaryMuted }]}>
                          <Text style={styles.miniText} numberOfLines={1}>
                            {task.time ? `${task.time} ` : ''}
                            {task.title}
                          </Text>
                        </Pressable>
                      ))}
                    {onDay(day).length > 2 ? <Text style={styles.more}>+{onDay(day).length - 2}</Text> : null}
                  </>
                ) : null}
              </Pressable>
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

function shiftMonth(anchor: string, delta: number) {
  const date = parseISODate(anchor);
  const next = new Date(date.getFullYear(), date.getMonth() + delta, 1);
  const month = String(next.getMonth() + 1).padStart(2, '0');
  return `${next.getFullYear()}-${month}-01`;
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm, paddingBottom: spacing.lg },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg },
  title: { flex: 1, fontSize: 16, fontWeight: '800', color: colors.text },
  modes: { flexDirection: 'row', gap: 4 },
  mode: { borderRadius: radii.full, paddingHorizontal: 10, paddingVertical: 6 },
  modeText: { fontSize: 13, fontWeight: '700', color: colors.textSecondary },
  week: { flexDirection: 'row', paddingHorizontal: spacing.sm, gap: 4 },
  column: { flex: 1, minWidth: 0, minHeight: 180, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, padding: 4, gap: 4, backgroundColor: colors.surface },
  dayName: { fontSize: 12, fontWeight: '800', color: colors.textSecondary, textTransform: 'uppercase' },
  dayNum: { fontSize: 18, fontWeight: '800', color: colors.ink },
  chip: { borderRadius: radii.sm, paddingHorizontal: 6, paddingVertical: 4 },
  time: { fontSize: 11, fontWeight: '800', color: colors.inkMuted },
  chipText: { fontSize: 13, fontWeight: '700', color: colors.ink },
  done: { textDecorationLine: 'line-through', color: colors.inkMuted },
  weekNames: { flexDirection: 'row', paddingHorizontal: spacing.sm },
  weekName: { flex: 1, textAlign: 'center', fontSize: 12, fontWeight: '800', color: colors.textSecondary },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: spacing.sm },
  cell: { width: '14.28%', minHeight: 78, padding: 2, gap: 2 },
  cellNum: { fontSize: 12, fontWeight: '800', color: colors.ink },
  mini: { borderRadius: 4, paddingHorizontal: 3, paddingVertical: 1 },
  miniText: { fontSize: 10, fontWeight: '700', color: colors.ink },
  more: { fontSize: 10, fontWeight: '700', color: colors.textSecondary },
  anchor: { textDecorationLine: 'underline' },
});
