import { FILE_COUNT_MAX, NOTE_MAX, STEP_MAX, TITLE_MAX, taskInputSchema, type RepeatMode, type RepeatUnit } from '@charodey/validation';
import { Ionicons } from '@expo/vector-icons';
import { Href, router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, type Task, type TaskFile, type TaskListItem, type TaskStep } from '@/api/client';
import { endLeave, holdLeave, leaveTo } from '@/components/back-button';
import { TaskSteps } from '@/components/task-steps';
import { ErrorBanner } from '@/components/ui/error-banner';
import { WhenSheet } from '@/components/when-sheet';
import { PageSkeleton } from '@/components/ui/skeleton';
import { Screen } from '@/components/ui/screen';
import { adoptSavedTask, peekLatestTasks } from '@/lib/planner-cache';
import { weekdayLabels, formatLongDate, remindAtFromParts, todayISO } from '@/lib/dates';
import { useAndroidBack } from '@/lib/android-back';
import { getErrorMessage } from '@/lib/errors';
import { localizeMessage, t } from '@/lib/i18n';
import { openAttachment, pickAttachment, pickFromCamera, pickFromGallery } from '@/lib/files';
import { cancelTaskReminder, syncTaskReminder } from '@/lib/notifications';
import { showToast } from '@/lib/toast';
import { useLocale } from '@/store/locale-context';
import { usePlanner } from '@/store/planner-context';
import { useSelectedDate } from '@/store/date-context';
import { useAuth } from '@/store/auth-context';
import { useTheme } from '@/store/theme-context';
import { colors, radii, spacing } from '@/theme/theme';

const REPEAT_UNITS: RepeatUnit[] = ['day', 'week', 'month', 'year'];
const REPEATS: RepeatMode[] = ['none', 'daily', 'workdays', 'weekdays', 'weekly', 'monthly', 'yearly', 'custom'];

function unitLabel(unit: RepeatUnit) {
  if (unit === 'day') return t('unitDay');
  if (unit === 'month') return t('unitMonth');
  if (unit === 'year') return t('unitYear');
  return t('unitWeek');
}

function repeatLabel(mode: RepeatMode) {
  if (mode === 'none') return t('repeatNone');
  if (mode === 'daily') return t('repeatDaily');
  if (mode === 'workdays') return t('repeatWorkdays');
  if (mode === 'weekdays') return t('repeatWeekdays');
  if (mode === 'weekly') return t('repeatWeekly');
  if (mode === 'monthly') return t('repeatMonthly');
  if (mode === 'yearly') return t('repeatYearly');
  return t('custom');
}

function repeatCaption(mode: RepeatMode, every: number, unit: RepeatUnit) {
  if (mode === 'none') return t('repeat');
  if (mode === 'custom') return t('every', { count: Math.max(1, every || 1), unit: unitLabel(unit) });
  return repeatLabel(mode);
}

export default function TaskScreen() {
  const { t } = useLocale();
  const theme = useTheme();
  const { user } = useAuth();
  const planner = usePlanner();
  const navigation = useNavigation();
  const { setDate: setSelectedDate } = useSelectedDate();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id: string; date?: string; listId?: string; boardId?: string; statusId?: string; undated?: string }>();
  const id = params.id;
  const isNew = id === 'new';
  const openedUndated = params.undated === '1';
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [noteOpen, setNoteOpen] = useState(false);
  const [fileOpen, setFileOpen] = useState(false);
  const [date, setDate] = useState<string | null>(openedUndated ? null : typeof params.date === 'string' ? params.date : todayISO());
  const [timeOn, setTimeOn] = useState(false);
  const [hour, setHour] = useState(9);
  const [minute, setMinute] = useState(0);
  const [dateOpen, setDateOpen] = useState(false);
  const [dueDate, setDueDate] = useState<string | null>(null);
  const [reminderOn, setReminderOn] = useState(false);
  const [remindDate, setRemindDate] = useState(date ?? todayISO());
  const [remindHour, setRemindHour] = useState(9);
  const [remindMinute, setRemindMinute] = useState(0);
  const [remindOpen, setRemindOpen] = useState(false);
  const [repeatOpen, setRepeatOpen] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>('none');
  const [repeatDays, setRepeatDays] = useState<number[]>([]);
  const [repeatEvery, setRepeatEvery] = useState(1);
  const [repeatUnit, setRepeatUnit] = useState<RepeatUnit>('week');
  const [trackProgress, setTrackProgress] = useState(false);
  const [progressTotal, setProgressTotal] = useState(0);
  const [unitOpen, setUnitOpen] = useState(false);
  const [important, setImportant] = useState(false);
  const [favorite, setFavorite] = useState(false);
  const [isEvent, setEvent] = useState(false);
  const [steps, setSteps] = useState<TaskStep[]>([]);
  const [stepText, setStepText] = useState('');
  const [stepOpen, setStepOpen] = useState(false);
  const [files, setFiles] = useState<TaskFile[]>([]);
  const [lists, setLists] = useState<TaskListItem[]>([]);
  const [titleHeight, setTitleHeight] = useState(52);
  const [previewFile, setPreviewFile] = useState<TaskFile | null>(null);
  const [listId, setListId] = useState<string | null>(typeof params.listId === 'string' ? params.listId : null);
  const [listOpen, setListOpen] = useState(false);
  const [listPulse, setListPulse] = useState(0);
  const [boardId, setBoardId] = useState<string | null>(typeof params.boardId === 'string' ? params.boardId : null);
  const [statusId, setStatusId] = useState<string | null>(typeof params.statusId === 'string' ? params.statusId : null);
  const [removing, setRemoving] = useState(false);
  const [titleError, setTitleError] = useState<string>();
  const [generalError, setGeneralError] = useState<string>();
  const baseline = useRef('');
  const skipSave = useRef(false);
  const savingRef = useRef(false);
  const readyRef = useRef(isNew);
  const closeRef = useRef<(action?: unknown) => Promise<void>>(async () => undefined);
  const addStep = (text?: string) => {
    const titleText = (text ?? stepText).trim();
    if (!titleText) return;
    setSteps((current) => [...current, { id: `${Date.now()}`, title: titleText, done: false }]);
    setStepText('');
  };

  useEffect(() => {
    void api.lists().then(setLists).catch(() => undefined);
  }, []);

  const toggleTrack = () => {
    setTrackProgress((value) => !value);
  };

  const chooseList = (next: TaskListItem | null) => {
    setListOpen(false);
    if ((next?.id ?? null) === listId) return;
    setListId(next?.id ?? null);
    setListPulse((value) => value + 1);
    showToast(next ? t('addedToList', { name: next.name }) : t('removedFromList'));
  };

  const applyTask = (task: Task) => {
    setTitle(task.title);
    setNote(task.note);
    if (task.note.trim()) setNoteOpen(true);
    setDate(task.date);
    setImportant(task.important);
    setFavorite(Boolean(task.favorite));
    setEvent(task.isEvent);
    setRepeat(task.repeat);
    setRepeatDays(task.repeatDays ?? []);
    setRepeatEvery(task.repeatEvery || 1);
    setRepeatUnit(task.repeatUnit ?? 'week');
    setTrackProgress(Boolean(task.trackProgress));
    setProgressTotal(task.progressTotal || 0);
    setSteps(task.steps ?? []);
    setFiles(task.files ?? []);
    setListId(task.listId);
    setDueDate(task.dueDate);
    setBoardId(task.boardId);
    setStatusId(task.statusId);
    if (task.time) {
      const [h, m] = task.time.split(':').map(Number);
      setTimeOn(true);
      setHour(h);
      setMinute(m);
    }
    if (task.remindAt) {
      const when = new Date(task.remindAt);
      const month = String(when.getMonth() + 1).padStart(2, '0');
      const day = String(when.getDate()).padStart(2, '0');
      setReminderOn(true);
      setRemindDate(`${when.getFullYear()}-${month}-${day}`);
      setRemindHour(when.getHours());
      setRemindMinute(when.getMinutes());
    }
  };

  useEffect(() => {
    if (isNew) return;
    let active = true;
    let shown = false;
    const cached = user?.id ? peekLatestTasks(user.id)?.tasks.find((item) => item.id === id) : undefined;
    if (cached) {
      applyTask(cached);
      shown = true;
      setLoading(false);
    }
    void api.getTask(id)
      .then((task) => {
        if (!active) return;
        if (shown && baseline.current && snapshotRef.current() !== baseline.current) return;
        applyTask(task);
        setGeneralError(undefined);
      })
      .catch((error) => {
        if (active) setGeneralError(getErrorMessage(error));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, isNew, user?.id]);

  const snapshot = () =>
    JSON.stringify({ title, note, date, timeOn, hour, minute, dueDate, reminderOn, remindDate, remindHour, remindMinute, repeat, repeatDays, repeatEvery, repeatUnit, trackProgress, important, favorite, isEvent, steps, files, listId, boardId, statusId, stepText });
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;

  useEffect(() => {
    if (loading) return;
    baseline.current = snapshot();
    if (isNew || (!title.trim() && generalError)) return;
    readyRef.current = true;
  }, [loading]);

  const leave = (action?: unknown) => {
    skipSave.current = true;
    leaveTo(() => {
      if (router.canGoBack()) {
        if (action) navigation.dispatch(action as never);
        else router.back();
        return;
      }
      router.replace('/(app)/(tabs)/today' as Href);
    });
  };

  closeRef.current = async (action?: unknown) => {
    if (skipSave.current || savingRef.current) return;
    if (!readyRef.current) {
      leave(action);
      return;
    }
    const pending = stepText.trim();
    const nextSteps = pending ? [...steps, { id: `${Date.now()}`, title: pending, done: false }] : steps;
    if (!isNew && snapshot() === baseline.current) {
      leave(action);
      return;
    }
    if (isNew && !title.trim()) {
      leave(action);
      return;
    }
      if (date && repeat === 'monthly' && repeatDays.length === 0) {
        setGeneralError(t('pickMonthDay'));
        return;
      }
      if (date && repeat === 'custom' && repeatUnit === 'week' && repeatDays.length === 0) {
        setGeneralError(t('pickWeekday'));
        return;
      }
    const remindAt = reminderOn ? remindAtFromParts(remindDate, remindHour, remindMinute) : null;
    const time = timeOn ? `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}` : null;
    const parsed = taskInputSchema.safeParse({
      title,
      note,
      date,
      time,
      remindAt,
      important,
      favorite,
      isEvent,
      ...(isNew && planner.newOnTop ? { position: -Date.now() } : {}),
      repeat: date ? repeat : 'none',
      repeatDays: date ? repeatDays : [],
      repeatEvery: Math.max(1, repeatEvery || 1),
      repeatUnit,
      trackProgress: Boolean(date && repeat !== 'none' && trackProgress),
      ...(date && repeat !== 'none' && trackProgress && progressTotal < 1 ? { progressDone: 0, progressTotal: 1 } : {}),
      steps: nextSteps,
      files,
      listId,
      dueDate,
      boardId,
      statusId,
    });
    if (!parsed.success) {
      setTitleError(localizeMessage(parsed.error.issues[0]?.message ?? t('checkFields')));
      return;
    }
    setTitleError(undefined);
    setGeneralError(undefined);
    savingRef.current = true;
    setSaving(true);
    holdLeave();
    try {
      const saved = isNew ? await api.createTask(parsed.data) : await api.updateTask(id, parsed.data);
      adoptSavedTask(saved);
      const reminderState = await syncTaskReminder(saved);
      showToast(reminderState === 'denied' ? t('taskSavedDenied') : t('taskSaved'));
      if (isNew) {
        const stayUntimed = planner.scope === 'untimed' && !saved.date;
        planner.apply({ scope: stayUntimed ? 'untimed' : 'all', listId: saved.listId });
        if (saved.date) setSelectedDate(saved.date);
        skipSave.current = true;
        router.replace('/(app)/(tabs)/today' as Href);
        return;
      }
      leave(action);
    } catch (error) {
      endLeave();
      setGeneralError(getErrorMessage(error));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const onHardwareBack = useCallback(() => {
    if (fileOpen) {
      setFileOpen(false);
      return true;
    }
    if (repeatOpen) {
      setRepeatOpen(false);
      return true;
    }
    if (previewFile) {
      setPreviewFile(null);
      return true;
    }
    if (stepOpen) {
      setStepOpen(false);
      setStepText('');
      return true;
    }
    if (remindOpen) {
      setRemindOpen(false);
      return true;
    }
    if (listOpen) {
      setListOpen(false);
      return true;
    }
    if (dateOpen) {
      setDateOpen(false);
      return true;
    }
    void closeRef.current();
    return true;
  }, [dateOpen, fileOpen, listOpen, previewFile, remindOpen, repeatOpen, stepOpen]);
  useAndroidBack(onHardwareBack);

  useEffect(() => {
    return navigation.addListener('beforeRemove', (event) => {
      if (skipSave.current) return;
      event.preventDefault();
      if (savingRef.current) return;
      void closeRef.current(event.data.action);
    });
  }, [navigation]);

  const remove = async () => {
    skipSave.current = true;
    setRemoving(true);
    holdLeave();
    try {
      await api.deleteTask(id);
      await cancelTaskReminder(id);
      showToast(t('taskDeleted'));
      leave();
    } catch (error) {
      endLeave();
      skipSave.current = false;
      setRemoving(false);
      showToast(getErrorMessage(error));
    }
  };

  const remindA11y = reminderOn ? t('remind') : t('remindDate');

  if (loading) return <PageSkeleton />;

  return (
    <Screen>
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('back')} onPress={() => void closeRef.current()} hitSlop={12} style={styles.back}>
          {saving ? <ActivityIndicator color={theme.primary} /> : <Ionicons name="chevron-back" size={26} color={colors.text} />}
          <Text style={styles.backText}>{t('back')}</Text>
        </Pressable>
        <View style={styles.topActions}>
          <HeaderIcon
            label={t('important')}
            name={important ? 'flag' : 'flag-outline'}
            active={important}
            onPress={() => {
              const next = !important;
              setImportant(next);
              showToast(next ? t('importantOn') : t('importantOff'));
            }}
          />
          <HeaderIcon
            label={t('favorite')}
            name={favorite ? 'star' : 'star-outline'}
            active={favorite}
            onPress={() => {
              const next = !favorite;
              setFavorite(next);
              showToast(next ? t('inFavorites') : t('removedFavorites'));
            }}
          />
          <HeaderIcon
            label={t('event')}
            name={isEvent ? 'bookmark' : 'bookmark-outline'}
            active={isEvent}
            onPress={() => {
              const next = !isEvent;
              setEvent(next);
              showToast(next ? t('eventOn') : t('eventOff'));
            }}
          />
        </View>
      </View>
      <ScrollView style={styles.scroll} contentContainerStyle={[styles.content, { paddingBottom: Math.max(insets.bottom, spacing.md) + (isNew ? spacing.xl : 108) }]} keyboardShouldPersistTaps="handled">
        <Text style={styles.heading}>{isNew ? t('newTask') : t('editTask')}</Text>
        <View style={styles.block}>
          <Text style={styles.label}>{t('title')}</Text>
          <TextInput
            value={title}
            onChangeText={(value) => {
              setTitle(value.slice(0, TITLE_MAX));
              setTitleError(undefined);
            }}
            placeholder={t('taskPlaceholder')}
            placeholderTextColor={colors.inkMuted}
            multiline
            scrollEnabled={titleHeight >= 100}
            maxLength={TITLE_MAX}
            textAlignVertical="top"
            onContentSizeChange={(event) => {
              const next = Math.min(100, Math.max(52, Math.ceil(event.nativeEvent.contentSize.height)));
              setTitleHeight((current) => (current === next ? current : next));
            }}
            style={[styles.titleInput, { height: titleHeight }, titleError ? { borderColor: colors.error } : null]}
          />
          {titleError ? <Text style={{ color: colors.error, fontSize: 13 }}>{titleError}</Text> : null}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={remindA11y}
          onPress={() => {
            setRepeatOpen(false);
            setRemindOpen(true);
          }}
          style={[styles.metaBtn, reminderOn && { borderColor: theme.primary, backgroundColor: theme.primaryMuted }]}
        >
          <Ionicons name={reminderOn ? 'notifications' : 'notifications-outline'} size={20} color={reminderOn ? theme.primary : colors.textSecondary} />
          <Text style={[styles.metaText, { color: reminderOn ? theme.primary : colors.text }]} numberOfLines={1}>
            {reminderOn
              ? `${formatLongDate(remindDate)} · ${String(remindHour).padStart(2, '0')}:${String(remindMinute).padStart(2, '0')}`
              : t('remindDate')}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('dueDate')}
          onPress={() => {
            setRepeatOpen(false);
            setDateOpen(true);
          }}
          style={[styles.metaBtn, date && { borderColor: theme.primary, backgroundColor: theme.primaryMuted }]}
        >
          <Ionicons name={date ? 'calendar' : 'calendar-outline'} size={20} color={date ? theme.primary : colors.textSecondary} />
          <Text style={[styles.metaText, { color: date ? theme.primary : colors.text }]} numberOfLines={1}>
            {date
              ? `${formatLongDate(date)}${timeOn ? ` · ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}` : ''}`
              : t('dueDate')}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={repeatCaption(repeat, repeatEvery, repeatUnit)}
          accessibilityState={{ expanded: repeatOpen }}
          onPress={() => {
            if (!date) {
              showToast(t('pickDateFirst'));
              return;
            }
            setRepeatOpen((open) => !open);
          }}
          style={[styles.metaBtn, repeat !== 'none' && { borderColor: theme.primary, backgroundColor: theme.primaryMuted }]}
        >
          <Ionicons name="repeat" size={20} color={repeat !== 'none' ? theme.primary : colors.textSecondary} />
          <Text style={[styles.metaText, { color: repeat !== 'none' ? theme.primary : colors.text }]}>
            {repeatCaption(repeat, repeatEvery, repeatUnit)}
          </Text>
          <Ionicons name={repeatOpen ? 'chevron-up' : 'chevron-down'} size={16} color={repeat !== 'none' ? theme.primary : colors.textSecondary} />
        </Pressable>
        {repeatOpen ? (
          <View style={styles.dropdown}>
            {REPEATS.map((item) => {
              const active = repeat === item;
              const label = repeatLabel(item);
              return (
                <Pressable
                  key={item}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  onPress={() => {
                    setUnitOpen(false);
                    setRepeat(item);
                    if (item === 'monthly' && date) setRepeatDays([Number(date.slice(8))]);
                    else if (item !== 'custom') setRepeatDays([]);
                    if (item === 'custom' && repeat !== 'custom' && date) {
                      const [year, month, day] = date.split('-').map(Number);
                      setRepeatDays([(new Date(year, month - 1, day).getDay() + 6) % 7]);
                    }
                    if (item !== 'monthly' && item !== 'custom') setRepeatOpen(false);
                  }}
                  style={[styles.dropdownItem, active && { backgroundColor: theme.primaryMuted }]}
                >
                  <Text style={[styles.dropdownText, active && { color: theme.primary }]}>{label}</Text>
                  {active ? <Ionicons name="checkmark" size={18} color={theme.primary} /> : null}
                </Pressable>
              );
            })}
            {repeat === 'workdays' || repeat === 'weekdays' ? <Text style={styles.dropdownHint}>{t('workdaysRange')}</Text> : null}
            {repeat === 'monthly' ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.wrap}>
                {Array.from({ length: 31 }, (_, index) => index + 1).map((day) => (
                  <Chip key={day} label={String(day)} active={repeatDays[0] === day} onPress={() => setRepeatDays([day])} />
                ))}
              </ScrollView>
            ) : null}
            {repeat === 'custom' ? (
              <View style={styles.customRepeat}>
                <View style={styles.everyRow}>
                  <Text style={styles.everyLabel}>{t('repeatEvery')}</Text>
                  <TextInput
                    value={repeatEvery ? String(repeatEvery) : ''}
                    onChangeText={(value) => {
                      const digits = value.replace(/\D/g, '').slice(0, 2);
                      setRepeatEvery(digits ? Math.min(99, Number(digits)) : 0);
                    }}
                    onBlur={() => setRepeatEvery((value) => (value < 1 ? 1 : value))}
                    keyboardType="number-pad"
                    style={styles.everyInput}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('repeatUnit')}
                    accessibilityState={{ expanded: unitOpen }}
                    onPress={() => setUnitOpen((open) => !open)}
                    style={styles.unitBtn}
                  >
                    <Text style={styles.everyLabel}>{unitLabel(repeatUnit)}</Text>
                    <Ionicons name={unitOpen ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textSecondary} />
                  </Pressable>
                </View>
                {unitOpen ? (
                  <View>
                    {REPEAT_UNITS.map((item) => (
                      <Pressable
                        key={item}
                        accessibilityRole="button"
                        accessibilityLabel={unitLabel(item)}
                        onPress={() => {
                          setRepeatUnit(item);
                          setUnitOpen(false);
                        }}
                        style={[styles.dropdownItem, repeatUnit === item && { backgroundColor: theme.primaryMuted }]}
                      >
                        <Text style={[styles.dropdownText, repeatUnit === item && { color: theme.primary }]}>{unitLabel(item)}</Text>
                        {repeatUnit === item ? <Ionicons name="checkmark" size={18} color={theme.primary} /> : null}
                      </Pressable>
                    ))}
                  </View>
                ) : null}
                {repeatUnit === 'week' || repeatUnit === 'month' ? (
                  <View style={styles.wrap}>
                    {weekdayLabels().map((label, index) => (
                      <Chip
                        key={label}
                        label={label}
                        active={repeatDays.includes(index)}
                        onPress={() =>
                          setRepeatDays((current) => (current.includes(index) ? current.filter((day) => day !== index) : [...current, index].sort()))
                        }
                      />
                    ))}
                  </View>
                ) : null}
              </View>
            ) : null}
          </View>
        ) : null}
        {repeat !== 'none' && (
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: trackProgress }}
            accessibilityLabel={t('trackProgress')}
            onPress={toggleTrack}
            style={[styles.metaBtn, trackProgress && { borderColor: theme.primary, backgroundColor: theme.primaryMuted }]}
          >
            <Ionicons name={trackProgress ? 'checkbox' : 'square-outline'} size={20} color={trackProgress ? theme.primary : colors.textSecondary} />
            <Text style={[styles.metaText, { color: trackProgress ? theme.primary : colors.text }]}>{t('trackProgress')}</Text>
          </Pressable>
        )}
        <View style={styles.block}>
          <Text style={styles.label}>{t('steps')}</Text>
          <TaskSteps steps={steps} maxLength={STEP_MAX} onChange={setSteps} />
          {stepOpen ? (
            <View style={styles.noteRow}>
              <TextInput
                autoFocus
                value={stepText}
                onChangeText={(value) => setStepText(value.slice(0, STEP_MAX))}
                maxLength={STEP_MAX}
                onSubmitEditing={(event) => addStep(event.nativeEvent.text)}
                placeholder={t('newStep')}
                placeholderTextColor={colors.textSecondary}
                style={styles.stepInput}
                returnKeyType="next"
                blurOnSubmit={false}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('cancel')}
                hitSlop={8}
                onPress={() => {
                  setStepOpen(false);
                  setStepText('');
                }}
              >
                <Text style={[styles.stepText, { color: theme.primary, fontWeight: '700', flex: 0 }]}>{t('cancel')}</Text>
              </Pressable>
            </View>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('step')}
            accessibilityState={{ disabled: stepOpen }}
            disabled={stepOpen}
            onPress={() => setStepOpen(true)}
            style={styles.stepAdd}
          >
            <Text style={[styles.stepText, { color: stepOpen ? colors.textSecondary : theme.primary, fontWeight: '700' }]}>{t('plusStep')}</Text>
          </Pressable>
        </View>
        <View style={styles.pickerRow}>
          <Text style={styles.label}>{t('lists')}</Text>
          <View style={styles.pickerValue}>
            <PickValue pulse={listPulse}>
              {lists.find((list) => list.id === listId) ? (
                <View style={[styles.badge, { backgroundColor: lists.find((list) => list.id === listId)?.color }]}>
                  <Text style={styles.badgeText} numberOfLines={1}>{lists.find((list) => list.id === listId)?.name}</Text>
                </View>
              ) : (
                <Text style={styles.hint}>{t('noList')}</Text>
              )}
            </PickValue>
            <Pressable accessibilityRole="button" accessibilityLabel={t('pickList')} onPress={() => setListOpen(true)} hitSlop={8}>
              <Ionicons name="create-outline" size={20} color={theme.primary} />
            </Pressable>
          </View>
        </View>
        {noteOpen ? (
          <View style={styles.noteBox}>
            <TextInput
              autoFocus={!note}
              value={note}
              onChangeText={(value) => setNote(value.slice(0, NOTE_MAX))}
              placeholder={t('note')}
              placeholderTextColor={colors.textSecondary}
              multiline
              maxLength={NOTE_MAX}
              style={[styles.note, styles.noteField, { paddingRight: 42 }]}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('deleteNoteField')}
              onPress={() => {
                setNote('');
                setNoteOpen(false);
              }}
              hitSlop={8}
              style={styles.noteTrash}
            >
              <Ionicons name="trash-outline" size={18} color={colors.textSecondary} />
            </Pressable>
          </View>
        ) : null}
        {noteOpen ? null : (
          <Pressable accessibilityRole="button" accessibilityLabel={t('note')} onPress={() => setNoteOpen(true)} style={styles.stepAdd}>
            <Text style={[styles.stepText, { color: theme.primary, fontWeight: '700' }]}>{t('plusNote')}</Text>
          </Pressable>
        )}
        {files.map((file, index) => (
          <View key={`${file.name}-${index}`} style={styles.step}>
            <Pressable accessibilityRole="button" accessibilityLabel={t('openNamed', { name: file.name })} onPress={() => (file.mimeType.startsWith('image/') && file.data ? setPreviewFile(file) : void openAttachment(file))} style={styles.fileOpen}>
              <Ionicons name={file.mimeType.startsWith('image/') ? 'image-outline' : 'document-outline'} size={18} color={colors.text} />
              <Text style={styles.stepText} numberOfLines={1}>{file.name}</Text>
            </Pressable>
            <Pressable accessibilityLabel={t('removeFile')} onPress={() => setFiles((current) => current.filter((item) => item !== file))}>
              <Ionicons name="close" size={18} color={colors.textSecondary} />
            </Pressable>
          </View>
        ))}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('file')}
          accessibilityState={{ expanded: fileOpen }}
          onPress={() => {
            if (files.length >= FILE_COUNT_MAX) {
              showToast(t('fileLimit', { count: FILE_COUNT_MAX }));
              return;
            }
            setFileOpen((open) => !open);
          }}
          style={styles.stepAdd}
        >
          <Text style={[styles.stepText, { color: theme.primary, fontWeight: '700' }]}>{t('plusFile')}</Text>
        </Pressable>
        {fileOpen ? (
          <View style={styles.fileChoices}>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setFileOpen(false);
                void pickFromCamera().then((file) => {
                  if (file) setFiles((current) => [...current, file].slice(0, FILE_COUNT_MAX));
                });
              }}
              style={styles.fileChoice}
            >
              <Ionicons name="camera-outline" size={20} color={theme.primary} />
              <Text style={styles.stepText}>{t('camera')}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setFileOpen(false);
                void pickAttachment().then((file) => {
                  if (file) setFiles((current) => [...current, file].slice(0, FILE_COUNT_MAX));
                });
              }}
              style={styles.fileChoice}
            >
              <Ionicons name="folder-open-outline" size={20} color={theme.primary} />
              <Text style={styles.stepText}>{t('deviceFiles')}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setFileOpen(false);
                void pickFromGallery().then((file) => {
                  if (file) setFiles((current) => [...current, file].slice(0, FILE_COUNT_MAX));
                });
              }}
              style={styles.fileChoice}
            >
              <Ionicons name="images-outline" size={20} color={theme.primary} />
              <Text style={styles.stepText}>{t('gallery')}</Text>
            </Pressable>
          </View>
        ) : null}
        <ErrorBanner message={generalError} />
      </ScrollView>
      <Modal visible={Boolean(previewFile)} transparent animationType="fade" onRequestClose={() => setPreviewFile(null)}>
        <Pressable style={styles.previewBackdrop} onPress={() => setPreviewFile(null)}>
          {previewFile ? <Image source={{ uri: previewFile.data }} style={styles.previewImage} resizeMode="contain" /> : null}
        </Pressable>
      </Modal>
      <Modal visible={listOpen} transparent animationType="fade" onRequestClose={() => setListOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setListOpen(false)}>
          <Pressable style={[styles.modalCard, { paddingBottom: insets.bottom + spacing.xl }]} onPress={() => undefined}>
            <Text style={styles.label}>{t('lists')}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={t('noList')} onPress={() => chooseList(null)} style={styles.listOption}>
              <Text style={styles.stepText}>{t('noList')}</Text>
              {listId === null ? <Ionicons name="checkmark" size={18} color={theme.primary} /> : null}
            </Pressable>
            <OptionScroller count={lists.length}>
              {lists.map((list) => (
                <Pressable
                  key={list.id}
                  accessibilityRole="button"
                  accessibilityLabel={list.name}
                  onPress={() => chooseList(list)}
                  style={styles.listOption}
                >
                  <View style={[styles.badge, { backgroundColor: list.color }]}>
                    <Text style={styles.badgeText}>{list.name}</Text>
                  </View>
                  {listId === list.id ? <Ionicons name="checkmark" size={18} color={theme.primary} /> : null}
                </Pressable>
              ))}
            </OptionScroller>
            {lists.length === 0 ? <Text style={styles.hint}>{t('noListsHint')}</Text> : null}
          </Pressable>
        </Pressable>
      </Modal>
      <WhenSheet
        visible={dateOpen}
        date={date}
        time={timeOn ? `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}` : null}
        onClose={() => setDateOpen(false)}
        onClear={() => {
          setDate(null);
          setTimeOn(false);
          setRepeat('none');
          setRepeatDays([]);
          setRepeatOpen(false);
          setDateOpen(false);
        }}
        onApply={(nextDate, nextTime) => {
          setDate(nextDate);
          if (nextTime) {
            const [nextHour, nextMinute] = nextTime.split(':').map(Number);
            setTimeOn(true);
            setHour(nextHour);
            setMinute(nextMinute);
          } else setTimeOn(false);
          if (repeat === 'monthly') setRepeatDays([Number(nextDate.slice(8))]);
          setDateOpen(false);
        }}
      />
      <WhenSheet
        visible={remindOpen}
        requireTime
        date={remindDate}
        time={`${String(remindHour).padStart(2, '0')}:${String(remindMinute).padStart(2, '0')}`}
        onClose={() => setRemindOpen(false)}
        onClear={() => {
          setReminderOn(false);
          setRemindOpen(false);
        }}
        onApply={(nextDate, nextTime) => {
          const [nextHour, nextMinute] = (nextTime ?? '09:00').split(':').map(Number);
          setReminderOn(true);
          setRemindDate(nextDate);
          setRemindHour(nextHour);
          setRemindMinute(nextMinute);
          setRemindOpen(false);
        }}
      />
      {isNew ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('delete')}
          onPress={() => void remove()}
          style={[styles.trash, { backgroundColor: colors.error, bottom: Math.max(insets.bottom, spacing.md) }]}
        >
          {removing ? <ActivityIndicator color={colors.white} /> : <Ionicons name="trash" size={22} color={colors.white} />}
        </Pressable>
      )}
    </Screen>
  );
}

function OptionScroller({ count, children }: { count: number; children: ReactNode }) {
  if (count <= 2) return <>{children}</>;
  return (
    <ScrollView style={styles.listScroll} contentContainerStyle={styles.optionList} nestedScrollEnabled>
      {children}
    </ScrollView>
  );
}

function PickValue({ pulse, children }: { pulse: number; children: ReactNode }) {
  const scale = useSharedValue(1);
  useEffect(() => {
    if (pulse === 0) return;
    scale.value = withSequence(withTiming(0.86, { duration: 90 }), withTiming(1.08, { duration: 160 }), withTiming(1, { duration: 120 }));
  }, [pulse, scale]);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return <Animated.View style={animated}>{children}</Animated.View>;
}

function HeaderIcon({ name, active, label, onPress }: { name: keyof typeof Ionicons.glyphMap; active: boolean; label: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6} style={[styles.headerIcon, active && { backgroundColor: theme.primaryMuted }]}>
      <Ionicons name={name} size={22} color={active ? theme.primary : colors.textSecondary} />
    </Pressable>
  );
}

function Chip({ label, active, onPress, color }: { label: string; active: boolean; onPress: () => void; color?: string }) {
  const theme = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={[styles.chip, active && { backgroundColor: color ?? theme.primary, borderColor: color ?? theme.primary }]}>
      <Text style={[styles.chipText, active && { color: color ? colors.white : theme.onPrimary }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.md },
  topActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  headerIcon: { width: 40, height: 40, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center' },
  back: { flexDirection: 'row', alignItems: 'center', minHeight: 40 },
  backText: { fontSize: 16, fontWeight: '600', color: colors.text },
  scroll: { flex: 1 },
  content: { paddingHorizontal: spacing.lg, gap: spacing.md },
  heading: { fontSize: 28, fontWeight: '800', color: colors.text },
  metaBtn: { alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  metaText: { fontSize: 14, fontWeight: '700', color: colors.text },
  dropdown: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    paddingVertical: spacing.xs,
    gap: spacing.xs,
  },
  dropdownItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, paddingHorizontal: spacing.md },
  dropdownText: { fontSize: 15, fontWeight: '700', color: colors.text },
  dropdownHint: { fontSize: 13, color: colors.textSecondary, paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  titleInput: {
    minHeight: 52,
    maxHeight: 100,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
    fontSize: 16,
    color: colors.ink,
    backgroundColor: colors.surface,
  },
  noteBox: { position: 'relative' },
  noteTrash: { position: 'absolute', top: 10, right: 10 },
  fileOpen: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  previewBackdrop: { flex: 1, backgroundColor: 'rgba(26, 8, 48, 0.86)', justifyContent: 'center', padding: spacing.lg },
  previewImage: { width: '100%', height: '80%' },
  note: {
    minHeight: 88,
    textAlignVertical: 'top',
    paddingTop: 14,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    color: colors.ink,
    backgroundColor: colors.surface,
    fontSize: 16,
  },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  noteField: { flex: 1 },
  label: { fontSize: 14, fontWeight: '700', color: colors.text },
  hint: { fontSize: 13, color: colors.textSecondary },
  value: { fontSize: 16, fontWeight: '700', color: colors.text },
  block: { gap: spacing.sm },
  pickerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, gap: spacing.md },
  pickerValue: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 },
  badge: { borderRadius: radii.full, paddingHorizontal: 10, paddingVertical: 4, maxWidth: 180 },
  badgeText: { fontSize: 13, fontWeight: '800', color: colors.ink },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(26, 8, 48, 0.62)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: colors.surface, borderTopLeftRadius: radii.xl, borderTopRightRadius: radii.xl, padding: spacing.lg, gap: spacing.sm },
  listOption: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  optionList: { gap: spacing.sm },
  listScroll: { maxHeight: 44 * 2 + spacing.sm },
  customRepeat: { gap: spacing.sm, paddingTop: spacing.xs },
  everyLabel: { fontSize: 14, fontWeight: '700', color: colors.text },
  everyRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.md },
  everyInput: {
    width: 56,
    minHeight: 40,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
    backgroundColor: colors.white,
  },
  unitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 40,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    backgroundColor: colors.white,
  },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  chip: { borderRadius: radii.full, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  chipText: { fontSize: 13, fontWeight: '700', color: colors.ink },
  step: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  stepText: { flex: 1, fontSize: 15, color: colors.text },
  stepDone: { color: colors.textSecondary, textDecorationLine: 'line-through' },
  stepAdd: { flexDirection: 'row', gap: spacing.sm },
  fileChoices: { gap: spacing.xs, paddingLeft: spacing.lg },
  fileChoice: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
  stepInput: { flex: 1, minHeight: 44, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, paddingHorizontal: spacing.md, color: colors.ink, backgroundColor: colors.surface },
  trash: {
    position: 'absolute',
    right: spacing.lg,
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
