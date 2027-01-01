import { Ionicons } from '@expo/vector-icons';
import { Href, router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Platform, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { occursOn } from '@charodey/validation';
import { api, type Task, type TaskListItem } from '@/api/client';
import { SwipeToDelete } from '@/components/swipe-to-delete';
import { TaskCalendar } from '@/components/task-calendar';
import { TaskCard } from '@/components/task-card';
import { TaskCardSkeleton } from '@/components/ui/skeleton';
import { WhenSheet } from '@/components/when-sheet';
import { datePresets, formatDayLabel, isOverdue, rangeBounds, todayISO, type ViewRange } from '@/lib/dates';
import { completeTask, skipOccurrence } from '@/lib/recurrence';
import { getErrorMessage } from '@/lib/errors';
import { t } from '@/lib/i18n';
import { cancelTaskReminder, syncTaskReminder } from '@/lib/notifications';
import { peekTasksCache, readTasksCache, sameLists, sameTasks, setActiveTaskView, subscribePlannerCache, writeTasksCache } from '@/lib/planner-cache';
import { showToast } from '@/lib/toast';
import { useAuth } from '@/store/auth-context';
import { useLocale } from '@/store/locale-context';
import { usePlanner, SORTS, type SortMode, type TaskScope } from '@/store/planner-context';
import { useSelectedDate } from '@/store/date-context';
import { useTheme } from '@/store/theme-context';
import { colors, radii, spacing } from '@/theme/theme';

function taskBadges(task: Task, lists: TaskListItem[], showList: boolean) {
  const list = lists.find((item) => item.id === task.listId);
  return {
    listColor: list?.color,
    listName: showList ? list?.name : undefined,
  };
}

function viewSnapshot(userId: string, viewKey: string, date: string) {
  return peekTasksCache(userId, viewKey) ?? peekTasksCache(userId, `${viewKey}:${date}`);
}

function storedTasks(userId: string, viewKey: string, date: string) {
  return viewSnapshot(userId, viewKey, date);
}

async function readViewTasks(userId: string, viewKey: string, date: string) {
  return viewSnapshot(userId, viewKey, date) ?? (await readTasksCache(userId, viewKey)) ?? (await readTasksCache(userId, `${viewKey}:${date}`));
}

function normalize(task: Task): Task {
  return {
    ...task,
    time: task.time ?? null,
    important: Boolean(task.important),
    isEvent: Boolean(task.isEvent),
    repeat: task.repeat ?? 'none',
    repeatDays: task.repeatDays ?? [],
    repeatEvery: task.repeatEvery || 1,
    repeatUnit: task.repeatUnit ?? 'week',
    trackProgress: Boolean(task.trackProgress),
    progressDone: task.progressDone || 0,
    progressTotal: task.progressTotal || 0,
    steps: task.steps ?? [],
    files: task.files ?? [],
    listId: task.listId ?? null,
    favorite: Boolean(task.favorite),
    position: typeof task.position === 'number' ? task.position : 0,
  };
}

export function TaskList({ date, tools = false }: { date: string; tools?: boolean }) {
  const { locale } = useLocale();
  const theme = useTheme();
  const { setDate } = useSelectedDate();
  const [calendarMode, setCalendarMode] = useState<'week' | 'month'>('week');
  const { user } = useAuth();
  const planner = usePlanner();
  const bounds = tools ? rangeBounds(date, planner.range, planner.rangeFrom, planner.rangeTo) : { from: date, to: date };
  const viewKey = `${tools ? planner.scope : 'day'}:${tools ? planner.range : 'day'}:${bounds.from}:${bounds.to}`;
  const opened = user?.id ? storedTasks(user.id, viewKey, date) : null;
  const [tasks, setTasks] = useState<Task[]>(() => (opened ? opened.tasks.map(normalize) : []));
  const [lists, setLists] = useState<TaskListItem[]>(() => opened?.lists ?? []);
  const [loading, setLoading] = useState(!opened);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quick, setQuick] = useState(false);
  const [draft, setDraft] = useState('');
  const [quickDate, setQuickDate] = useState(todayISO());
  const [quickTime, setQuickTime] = useState<string | null>(null);
  const [whenOpen, setWhenOpen] = useState(false);
  const [lift, setLift] = useState(0);
  const [swipeKey, setSwipeKey] = useState(0);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const pendingRef = useRef<string | null>(null);
  const [savingQuick, setSavingQuick] = useState(false);
  const [collapsedDays, setCollapsedDays] = useState<Set<string>>(() => new Set());
  const savingQuickRef = useRef(false);
  const ignoreHide = useRef(false);
  const whenOpenRef = useRef(false);
  const loadGen = useRef(0);
  const [drag, setDrag] = useState<{ task: Task; day: string; y: number; originY: number; hoverKey: string | null } | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  const suppressPress = useRef(false);
  const slots = useRef<Record<string, { y: number; height: number; day: string; taskId: string | null }>>({});
  const scrollY = useRef(0);
  const listFrame = useRef({ y: 0, height: 0 });
  const scrollRef = useRef<ScrollView>(null);
  const scrollHostRef = useRef<View>(null);
  const wrapRef = useRef<View>(null);
  const wrapTop = useRef(0);
  const dockRef = useRef<View>(null);
  const liftRef = useRef(0);

  const localRev = useRef(0);
  const tasksRef = useRef(tasks);
  const listsRef = useRef(lists);
  const shownView = useRef(viewKey);
  tasksRef.current = tasks;
  listsRef.current = lists;
  if (shownView.current !== viewKey) {
    shownView.current = viewKey;
    const next = user?.id ? viewSnapshot(user.id, viewKey, date) : null;
    if (next) {
      setTasks(next.tasks.map(normalize));
      setLists(next.lists);
      setLoading(false);
    } else {
      setTasks([]);
      setLoading(true);
    }
  }

  const keep = (nextTasks: Task[], nextLists: TaskListItem[]) => {
    setTasks((current) => (sameTasks(current, nextTasks) ? current : nextTasks));
    setLists((current) => (sameLists(current, nextLists) ? current : nextLists));
  };

  const publish = (update: (current: Task[]) => Task[]) => {
    localRev.current += 1;
    const next = update(tasksRef.current);
    tasksRef.current = next;
    setTasks(next);
    if (user?.id) writeTasksCache(user.id, viewKey, next, listsRef.current);
    return next;
  };

  const load = useCallback(
    async (mode: 'initial' | 'refresh' = 'initial') => {
      const token = ++loadGen.current;
      const revision = localRev.current;
      const userId = user?.id ?? '';
      let showedCache = tasksRef.current.length > 0;
      if (userId && mode !== 'refresh') {
        const cached = await readViewTasks(userId, viewKey, date);
        if (token !== loadGen.current || localRev.current !== revision) return;
        if (cached && tasksRef.current.length === 0) {
          showedCache = true;
          keep(cached.tasks.map(normalize), cached.lists);
          setLoading(false);
        }
      }
      if (mode === 'refresh') setRefreshing(true);
      else if (!showedCache) setLoading(true);
      try {
        const today = todayISO();
        const yearAgo = shiftYear(today);
        const fetchFrom = tools && planner.scope === 'overdue' && bounds.from > yearAgo ? yearAgo : bounds.from;
        const fetchTo = tools && planner.scope === 'overdue' ? today : bounds.to;
        const listsWait = api.lists().catch(() => [] as TaskListItem[]);
        const nextTasks = await (
          tools && planner.scope === 'favorites'
            ? api.favorites()
            : tools && planner.scope === 'untimed'
              ? api.undated()
              : tools && planner.scope === 'all' && planner.range === 'all'
                ? api.allTasks()
                : tools
                  ? api.taskRange(fetchFrom, fetchTo)
                  : api.listTasks(date)
        );
        if (token !== loadGen.current || localRev.current !== revision) return;
        const normalized = nextTasks.map(normalize);
        keep(normalized, listsRef.current);
        setLoading(false);
        const nextLists = await listsWait;
        if (token !== loadGen.current || localRev.current !== revision) return;
        keep(normalized, nextLists);
        if (userId && localRev.current === revision) writeTasksCache(userId, viewKey, normalized, nextLists);
        setError(null);
      } catch (err) {
        if (token !== loadGen.current) return;
        if (!showedCache) setError(getErrorMessage(err));
      } finally {
        if (token !== loadGen.current) return;
        setLoading(false);
        setRefreshing(false);
      }
    },
    [bounds.from, bounds.to, date, planner.range, planner.scope, tools, user?.id, viewKey],
  );

  useEffect(() => {
    if (!user?.id) return;
    const userId = user.id;
    setActiveTaskView(userId, viewKey);
    const unsubscribe = subscribePlannerCache(() => {
      const cached = peekTasksCache(userId, viewKey);
      if (!cached) return;
      keep(cached.tasks.map(normalize), cached.lists);
    });
    return () => {
      unsubscribe();
    };
  }, [user?.id, viewKey]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const rows = useMemo(
    () =>
      buildRows(tasks, bounds, {
        sort: planner.sort,
        listId: planner.listId,
        newOnTop: planner.newOnTop,
        manualDays: planner.manualDays,
        scope: tools ? planner.scope : 'all',
        groupByDate: tools ? planner.layout === 'dates' : false,
        range: tools ? planner.range : 'day',
      }),
    [bounds, locale, planner, tasks, tools],
  );

  const shownRows = useMemo(() => {
    let hidden: string | null = null;
    return rows.filter((row) => {
      if (row.kind === 'header') {
        hidden = collapsedDays.has(row.day) ? row.day : null;
        return true;
      }
      return row.day !== hidden;
    });
  }, [collapsedDays, rows]);

  const toggleDay = (day: string) => {
    setCollapsedDays((current) => {
      const next = new Set(current);
      if (next.has(day)) next.delete(day);
      else next.add(day);
      return next;
    });
  };

  useEffect(() => {
    for (const key of Object.keys(slots.current)) {
      const slot = slots.current[key];
      if (slot.taskId && collapsedDays.has(slot.day)) delete slots.current[key];
    }
  }, [collapsedDays]);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    let placeTimer: ReturnType<typeof setTimeout> | undefined;
    const placeAboveKeyboard = (keyboardTop: number) => {
      if (keyboardTop < 80) return;
      dockRef.current?.measureInWindow((_x, y, _width, height) => {
        const overflow = y + height - keyboardTop;
        if (Math.abs(overflow) < 2) return;
        const next = Math.max(0, liftRef.current + overflow);
        liftRef.current = next;
        setLift(next);
      });
    };
    const show = Keyboard.addListener(showEvent, (event) => {
      setKeyboardOpen(true);
      if (Platform.OS === 'android') return;
      const keyboardTop = event.endCoordinates.screenY;
      placeAboveKeyboard(keyboardTop);
      clearTimeout(placeTimer);
      placeTimer = setTimeout(() => placeAboveKeyboard(keyboardTop), 280);
    });
    const hide = Keyboard.addListener(hideEvent, () => {
      clearTimeout(placeTimer);
      setKeyboardOpen(false);
      liftRef.current = 0;
      setLift(0);
      clearTimeout(placeTimer);
      placeTimer = setTimeout(() => {
        if (ignoreHide.current || savingQuickRef.current || whenOpenRef.current) {
          ignoreHide.current = false;
          return;
        }
        setQuick(false);
        setDraft('');
        whenOpenRef.current = false;
        setWhenOpen(false);
      }, 80);
    });
    return () => {
      clearTimeout(placeTimer);
      show.remove();
      hide.remove();
    };
  }, []);

  const toggle = async (task: Task) => {
    if (task.id.startsWith('tmp-') || pendingRef.current) return;
    const next = !task.done;
    const repeating = Boolean(next && task.repeat && task.repeat !== 'none');
    if (repeating) {
      pendingRef.current = task.id;
      setPendingId(task.id);
    }
    publish((current) => current.map((item) => (item.id === task.id ? { ...item, done: next } : item)));
    try {
      if (repeating) {
        const result = await completeTask(task);
        const done = normalize(result.done);
        const spawned = result.spawned ? normalize(result.spawned) : null;
        publish((current) => {
          const replaced = current.map((item) => (item.id === done.id ? done : item));
          return spawned ? [...replaced, spawned] : replaced;
        });
        showToast(spawned ? t('repeatCreated') : t('done'));
        return;
      }
      const saved = normalize(await api.updateTask(task.id, { done: next }));
      await syncTaskReminder(saved);
    } catch (err) {
      publish((current) => current.map((item) => (item.id === task.id ? task : item)));
      showToast(getErrorMessage(err));
    } finally {
      if (repeating) {
        pendingRef.current = null;
        setPendingId(null);
      }
    }
  };

  const toggleStep = async (task: Task, stepId: string) => {
    if (task.id.startsWith('tmp-')) return;
    const steps = (task.steps ?? []).map((step) => (step.id === stepId ? { ...step, done: !step.done } : step));
    publish((current) => current.map((item) => (item.id === task.id ? { ...item, steps } : item)));
    try {
      await api.updateTask(task.id, { steps });
    } catch (err) {
      publish((current) => current.map((item) => (item.id === task.id ? task : item)));
      showToast(getErrorMessage(err));
    }
  };

  const toggleImportant = async (task: Task) => {
    if (task.id.startsWith('tmp-')) return;
    const next = !task.important;
    publish((current) => current.map((item) => (item.id === task.id ? { ...item, important: next } : item)));
    try {
      await api.updateTask(task.id, { important: next });
    } catch (err) {
      publish((current) => current.map((item) => (item.id === task.id ? task : item)));
      showToast(getErrorMessage(err));
    }
  };

  const favorite = async (task: Task) => {
    if (task.id.startsWith('tmp-')) return;
    const next = !task.favorite;
    publish((current) =>
      !next && planner.scope === 'favorites'
        ? current.filter((item) => item.id !== task.id)
        : current.map((item) => (item.id === task.id ? { ...item, favorite: next } : item)),
    );
    try {
      await api.updateTask(task.id, { favorite: next });
      showToast(next ? t('inFavorites') : t('removedFavorites'));
    } catch (err) {
      publish((current) => (current.some((item) => item.id === task.id) ? current.map((item) => (item.id === task.id ? task : item)) : [task, ...current]));
      showToast(getErrorMessage(err));
    }
  };

  const placeTasks = async (day: string, ordered: Task[], moved?: { id: string; date: string }) => {
    const base = Date.now();
    const positioned = ordered.map((task, index) =>
      moved && task.id === moved.id
        ? { ...task, position: base + index, date: moved.date, repeat: 'none' as const, repeatDays: [] as number[] }
        : { ...task, position: base + index },
    );
    publish((current) => current.map((task) => positioned.find((item) => item.id === task.id) ?? task));
    if (day !== 'undated') {
      const manualDays = [day, ...planner.manualDays.filter((item) => item !== day)].slice(0, 80);
      planner.apply({ manualDays });
    }
    try {
      await Promise.all(
        positioned.map((task) =>
          api.updateTask(task.id, {
            position: task.position,
            ...(moved && task.id === moved.id ? { date: moved.date, repeat: 'none', repeatDays: [] } : {}),
          }),
        ),
      );
      if (moved) showToast(t('dateChanged'));
    } catch (err) {
      showToast(getErrorMessage(err));
      void load('refresh');
    }
  };

  const submitQuick = async () => {
    const title = draft.trim();
    if (!title) {
      setQuick(false);
      setDraft('');
      return;
    }
    if (savingQuickRef.current) return;
    ignoreHide.current = true;
    savingQuickRef.current = true;
    setSavingQuick(true);
    const date = tools && planner.scope === 'untimed' ? null : quickDate;
    const time = tools && planner.scope === 'untimed' ? null : quickTime;
    const listId = tools && planner.listId ? planner.listId : null;
    const position = planner.newOnTop ? -Date.now() : 0;
    const tempId = `tmp-${Date.now()}`;
    const stamp = new Date().toISOString();
    publish((current) => [
      ...current,
      normalize({
        id: tempId,
        title,
        note: '',
        date,
        time,
        remindAt: null,
        done: false,
        important: false,
        isEvent: false,
        favorite: false,
        position,
        repeat: 'none',
        repeatDays: [],
        repeatEvery: 1,
        repeatUnit: 'week',
        trackProgress: false,
        progressDone: 0,
        progressTotal: 0,
        steps: [],
        files: [],
        listId,
        dueDate: null,
        boardId: null,
        statusId: null,
        createdAt: stamp,
        updatedAt: stamp,
      }),
    ]);
    setDraft('');
    setQuick(false);
    try {
      const created = normalize(
        await api.createTask({
          title,
          date,
          time,
          ...(listId ? { listId } : {}),
          ...(planner.newOnTop ? { position } : {}),
        }),
      );
      publish((current) => current.map((item) => (item.id === tempId ? created : item)));
      showToast(t('taskAdded'));
    } catch (err) {
      publish((current) => current.filter((item) => item.id !== tempId));
      setDraft(title);
      setQuick(true);
      showToast(getErrorMessage(err));
    } finally {
      savingQuickRef.current = false;
      setSavingQuick(false);
    }
  };

  const remove = async (task: Task) => {
    if (task.id.startsWith('tmp-')) return;
    try {
      const skipped = await skipOccurrence(task);
      if (skipped) {
        publish((current) => current.map((item) => (item.id === task.id ? normalize(skipped) : item)));
        showToast(t('daySkipped'));
        return;
      }
      publish((current) => current.filter((item) => item.id !== task.id));
      await api.deleteTask(task.id);
      await cancelTaskReminder(task.id);
      showToast(t('taskDeleted'));
    } catch (err) {
      setSwipeKey((value) => value + 1);
      showToast(getErrorMessage(err));
    }
  };

  const measureList = () => {
    scrollHostRef.current?.measureInWindow((_x, y, _width, height) => {
      listFrame.current = { y, height };
    });
    wrapRef.current?.measureInWindow((_x, y) => {
      wrapTop.current = y;
    });
  };

  const hoverAt = (absoluteY: number) => {
    const contentY = absoluteY - listFrame.current.y + scrollY.current;
    let best: { key: string; day: string; taskId: string | null; y: number; height: number } | null = null;
    let bestDist = Infinity;
    for (const [key, slot] of Object.entries(slots.current)) {
      if (contentY < slot.y - 12 || contentY > slot.y + slot.height + 12) continue;
      const dist = Math.abs(contentY - (slot.y + slot.height / 2));
      if (dist < bestDist) {
        best = { key, ...slot };
        bestDist = dist;
      }
    }
    return { contentY, slot: best };
  };

  const fingerY = (absoluteY: number) => {
    const current = dragRef.current;
    if (!current) return absoluteY;
    return current.originY + (absoluteY - current.originY) * 2;
  };

  const nudgeScroll = (absoluteY: number) => {
    const local = absoluteY - listFrame.current.y;
    const edge = 72;
    if (local < edge) {
      scrollY.current = Math.max(0, scrollY.current - 36);
      scrollRef.current?.scrollTo({ y: scrollY.current, animated: false });
    } else if (local > listFrame.current.height - edge) {
      scrollY.current += 36;
      scrollRef.current?.scrollTo({ y: scrollY.current, animated: false });
    }
  };

  const onDragStart = (task: Task, day: string, absoluteY: number) => {
    suppressPress.current = true;
    scrollHostRef.current?.measureInWindow((_x, y, _width, height) => {
      listFrame.current = { y, height };
      wrapRef.current?.measureInWindow((_x2, wrapY) => {
        wrapTop.current = wrapY;
        setDrag({ task, day, y: absoluteY, originY: absoluteY, hoverKey: null });
      });
    });
  };

  const onDragMove = (absoluteY: number) => {
    const virtual = fingerY(absoluteY);
    const { slot } = hoverAt(virtual);
    setDrag((current) => (current ? { ...current, y: virtual, hoverKey: slot?.key ?? null } : current));
    nudgeScroll(absoluteY);
  };

  const onDragEnd = (absoluteY: number) => {
    const current = dragRef.current;
    const virtual = fingerY(absoluteY);
    setDrag(null);
    setTimeout(() => {
      suppressPress.current = false;
    }, 350);
    if (!current) return;
    const { contentY, slot } = hoverAt(virtual);
    if (!slot || slot.taskId === current.task.id) return;
    const targetDay = slot.day;
    if (!targetDay || targetDay === 'undated') return;
    if (targetDay !== current.day && (current.day === 'list' || targetDay === 'list')) return;
    const siblings = rows.flatMap((row) => (row.kind === 'task' && row.day === targetDay ? [row.task] : []));
    const without = siblings.filter((task) => task.id !== current.task.id);
    const index = slot.taskId ? without.findIndex((task) => task.id === slot.taskId) : 0;
    let at = index < 0 ? without.length : index;
    if (slot.taskId && contentY > slot.y + slot.height / 2) at += 1;
    const moving = { ...current.task, date: targetDay === current.day ? current.task.date : targetDay };
    without.splice(at, 0, moving);
    const moved = targetDay === current.day ? undefined : { id: current.task.id, date: targetDay };
    void placeTasks(targetDay, without, moved);
  };

  return (
    <View ref={wrapRef} style={styles.wrap} onLayout={measureList}>
      {tools && planner.sort === 'important' ? (
        <View style={styles.badgeRow}>
          <View style={[styles.badge, { backgroundColor: theme.primaryMuted }]}>
            <Text style={[styles.badgeText, { color: theme.primaryPressed }]}>{t('sortImportant')}</Text>
            <Pressable accessibilityLabel={t('byTime')} hitSlop={8} onPress={() => planner.setSort('time')}>
              <Ionicons name="close" size={16} color={theme.primaryPressed} />
            </Pressable>
          </View>
        </View>
      ) : null}
      {loading && tasks.length === 0 ? (
        <View style={styles.loader}>
          <TaskCardSkeleton />
          <TaskCardSkeleton />
          <TaskCardSkeleton />
        </View>
      ) : (
        <View ref={scrollHostRef} style={styles.scroller} onLayout={measureList}>
        <ScrollView
          ref={scrollRef}
          style={styles.scroller}
          contentContainerStyle={[styles.list, quick && styles.listQuick]}
          scrollEnabled={!drag}
          onScroll={(event) => {
            scrollY.current = event.nativeEvent.contentOffset.y;
          }}
          scrollEventThrottle={16}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load('refresh')} tintColor={theme.primary} />}
          showsVerticalScrollIndicator={false}
        >
          {tools && planner.layout === 'calendar' ? (
            <TaskCalendar
              tasks={tasks}
              anchor={date}
              mode={calendarMode}
              onMode={setCalendarMode}
              onAnchor={setDate}
              onOpen={(task) => {
                if (task.id.startsWith('tmp-')) return;
                router.push(`/(app)/task/${task.id}` as Href);
              }}
              onOpenDay={(day) => {
                setDate(day);
                planner.apply({ layout: 'dates', range: 'day', scope: 'all', rangePinned: true });
              }}
            />
          ) : (
            <>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {rows.length === 0 && !error ? (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>{t('noTasks')}</Text>
              <Text style={styles.emptyText}>
                {tools && planner.scope === 'untimed' ? t('emptyUntimed') : t('emptyTasks')}
              </Text>
            </View>
          ) : null}
          {shownRows.map((row) => (
              <View
                key={row.key}
                onLayout={(event) => {
                  const { y, height } = event.nativeEvent.layout;
                  slots.current[row.key] = {
                    y,
                    height,
                    day: row.day,
                    taskId: row.kind === 'task' ? row.task.id : null,
                  };
                }}
                style={drag?.hoverKey === row.key ? [styles.hover, { borderTopColor: theme.primary }] : undefined}
              >
                {row.kind === 'header' ? (
                  <View style={styles.sectionRow}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ expanded: !collapsedDays.has(row.day) }}
                      accessibilityLabel={row.title}
                      onPress={() => toggleDay(row.day)}
                      style={styles.sectionMain}
                    >
                      <Ionicons name={collapsedDays.has(row.day) ? 'chevron-forward' : 'chevron-down'} size={16} color={colors.textSecondary} />
                      <Text style={styles.section}>{`${row.title} (${row.count})`}</Text>
                    </Pressable>
                    <Pressable
                      accessibilityLabel={t('addTaskOn', { day: row.title })}
                      hitSlop={8}
                      onPress={() => {
                        setQuickDate(row.day === 'undated' ? todayISO() : row.day);
                        setQuickTime(null);
                        setQuick(true);
                      }}
                      style={styles.sectionAdd}
                    >
                      <Ionicons name="add" size={22} color={theme.primary} />
                    </Pressable>
                  </View>
                ) : (
                  <SwipeToDelete
                    key={`${row.task.id}-${swipeKey}`}
                    draggable={tools}
                    onDelete={() => void remove(row.task)}
                    onDragStart={(absoluteY) => onDragStart(row.task, row.day, absoluteY)}
                    onDragMove={onDragMove}
                    onDragEnd={onDragEnd}
                  >
                    <View style={drag?.task.id === row.task.id ? styles.lifted : undefined}>
                      <TaskCard
                        task={row.task}
                        busy={pendingId === row.task.id}
                        {...taskBadges(row.task, lists, !planner.listId)}
                        onOpenList={
                          row.task.listId
                            ? () => planner.apply({ scope: 'all', listId: row.task.listId })
                            : undefined
                        }
                        onPress={() => {
                          if (suppressPress.current || row.task.id.startsWith('tmp-')) return;
                          router.push(`/(app)/task/${row.task.id}` as Href);
                        }}
                        onToggle={() => void toggle(row.task)}
                        onFavorite={() => void favorite(row.task)}
                        onImportant={() => void toggleImportant(row.task)}
                        onToggleStep={(stepId) => void toggleStep(row.task, stepId)}
                      />
                    </View>
                  </SwipeToDelete>
                )}
              </View>
            ))}
            </>
          )}
        </ScrollView>
        </View>
      )}
      {drag ? (
        <View pointerEvents="none" style={[styles.ghost, { top: drag.y - wrapTop.current - 18 }]}>
          <Text style={styles.ghostText} numberOfLines={1}>
            {drag.task.title}
          </Text>
        </View>
      ) : null}
      <View ref={dockRef} style={[styles.quickDock, { bottom: spacing.md + lift + (keyboardOpen ? 10 : 0) }]}>
        <View style={quick ? styles.quickCard : undefined}>
          {quick && !(tools && planner.scope === 'untimed') ? (
            <View style={styles.presets}>
              {datePresets().map((item) => {
                const active = quickDate === item.date && quickTime === item.time;
                return (
                  <Pressable key={item.id} onPress={() => { setQuickDate(item.date); setQuickTime(item.time); }} style={[styles.preset, active && { backgroundColor: theme.primary, borderColor: theme.primary }]}>
                    <Text numberOfLines={1} style={[styles.presetText, active && { color: theme.onPrimary }]}>{item.label}</Text>
                  </Pressable>
                );
              })}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('date')}
                onPressIn={() => {
                  ignoreHide.current = true;
                }}
                onPress={() => {
                  ignoreHide.current = true;
                  whenOpenRef.current = true;
                  setWhenOpen(true);
                }}
                style={styles.calendarBtn}
              >
                <Ionicons name="calendar-outline" size={20} color={theme.primaryPressed} />
              </Pressable>
            </View>
          ) : null}
          <View style={styles.quickRow}>
            {quick ? (
              <TextInput
                autoFocus
                value={draft}
                onChangeText={setDraft}
                onSubmitEditing={() => void submitQuick()}
                placeholder={t('newTaskPlaceholder')}
                placeholderTextColor={colors.inkMuted}
                returnKeyType="done"
                editable={!savingQuick}
                style={styles.quickInput}
              />
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={quick ? t('addTask') : t('createTask')}
              onPress={() => {
                if (!quick) {
                  setQuickDate(todayISO());
                  setQuickTime(null);
                  setQuick(true);
                  return;
                }
                void submitQuick();
              }}
              style={[styles.fab, { backgroundColor: theme.primary }]}
            >
              {savingQuick ? <ActivityIndicator color={theme.onPrimary} /> : <Ionicons name={quick ? 'checkmark' : 'add'} size={32} color={theme.onPrimary} />}
            </Pressable>
          </View>
        </View>
      </View>
      <WhenSheet
        visible={whenOpen}
        date={quickDate}
        time={quickTime}
        onClose={() => {
          whenOpenRef.current = false;
          ignoreHide.current = true;
          setWhenOpen(false);
          setTimeout(() => {
            ignoreHide.current = false;
          }, 400);
        }}
        onApply={(nextDate, nextTime) => {
          setQuickDate(nextDate);
          setQuickTime(nextTime);
          whenOpenRef.current = false;
          ignoreHide.current = true;
          setWhenOpen(false);
          setTimeout(() => {
            ignoreHide.current = false;
          }, 400);
        }}
      />
    </View>
  );
}

type Row =
  | { kind: 'header'; key: string; title: string; day: string; count: number }
  | { kind: 'task'; key: string; task: Task; index: number; day: string; canUp: boolean; canDown: boolean };

function buildRows(
  tasks: Task[],
  bounds: { from: string; to: string },
  planner: { sort: SortMode; listId: string | null; newOnTop: boolean; manualDays: string[]; scope: TaskScope; groupByDate: boolean; range: ViewRange },
): Row[] {
  const today = todayISO();
  let visible = tasks.filter((task) => (planner.listId ? task.listId === planner.listId : true));
  if (planner.scope === 'favorites') visible = visible.filter((task) => task.favorite);
  if (planner.scope === 'untimed') visible = visible.filter((task) => !task.date);

  if (planner.range === 'all' && planner.scope === 'all') return allTaskRows(visible, planner);

  if (planner.scope === 'favorites' || planner.scope === 'overdue' || planner.scope === 'untimed') {
    const source = planner.scope === 'overdue' ? visible.filter((task) => isOverdue(task, today)) : visible;
    if (planner.scope === 'untimed' || !planner.groupByDate) return flatRows(sortTasks(source, planner.sort, planner.newOnTop, planner.manualDays.includes('list')), 'list');
    return groupedRows(source, planner);
  }

  const rows: Row[] = [];
  let index = 0;
  if (!planner.groupByDate) {
    const seen = new Set<string>();
    for (let cursor = bounds.from; cursor <= bounds.to; cursor = nextIso(cursor)) {
      const dayTasks: Task[] = [];
      for (const task of visible) {
        if (seen.has(task.id)) continue;
        if (!occursOn(task, cursor)) continue;
        seen.add(task.id);
        dayTasks.push(task);
      }
      index = appendTasks(rows, sortTasks(dayTasks, planner.sort, planner.newOnTop, planner.manualDays.includes(cursor)), cursor, index);
    }
    return rows;
  }
  const groups = new Map<string, Task[]>();
  for (let cursor = bounds.from; cursor <= bounds.to; cursor = nextIso(cursor)) {
    const dayTasks = visible.filter((task) => occursOn(task, cursor));
    if (dayTasks.length) groups.set(cursor, sortTasks(dayTasks, planner.sort, planner.newOnTop, planner.manualDays.includes(cursor)));
  }
  for (const [day, dayTasks] of groups) {
    rows.push({ kind: 'header', key: day, title: formatDayLabel(day), day, count: dayTasks.length });
    index = appendTasks(rows, dayTasks, day, index);
  }
  return rows;
}

function allTaskRows(tasks: Task[], planner: { sort: SortMode; newOnTop: boolean; manualDays: string[]; groupByDate: boolean }): Row[] {
  if (!planner.groupByDate) return flatRows(sortTasks(tasks, planner.sort, planner.newOnTop, planner.manualDays.includes('list')), 'list');
  return groupedRows(tasks, planner);
}

function groupedRows(tasks: Task[], planner: { sort: SortMode; newOnTop: boolean; manualDays: string[] }): Row[] {
  const groups = new Map<string, Task[]>();
  for (const task of tasks) {
    const key = task.date || 'undated';
    const bucket = groups.get(key) ?? [];
    bucket.push(task);
    groups.set(key, bucket);
  }
  const rows: Row[] = [];
  let index = 0;
  for (const day of [...groups.keys()].sort()) {
    const dayTasks = sortTasks(groups.get(day) ?? [], planner.sort, planner.newOnTop, planner.manualDays.includes(day));
    rows.push({ kind: 'header', key: day, title: day === 'undated' ? t('undated') : formatDayLabel(day), day, count: dayTasks.length });
    index = appendTasks(rows, dayTasks, day, index);
  }
  return rows;
}

function flatRows(tasks: Task[], day: string) {
  const rows: Row[] = [];
  appendTasks(rows, tasks, day, 0);
  return rows;
}

function appendTasks(rows: Row[], tasks: Task[], day: string, index: number) {
  tasks.forEach((task, place) => {
    rows.push({
      kind: 'task',
      key: `${day}-${task.id}`,
      task,
      index: index + place,
      day,
      canUp: place > 0,
      canDown: place < tasks.length - 1,
    });
  });
  return index + tasks.length;
}

function compareByTime(a: Task, b: Task) {
  if (a.time && b.time) {
    const byTime = a.time.localeCompare(b.time);
    if (byTime) return byTime;
  } else if (a.time) {
    return -1;
  } else if (b.time) {
    return 1;
  }
  return a.createdAt.localeCompare(b.createdAt);
}

function sortTasks(tasks: Task[], sort: SortMode, newOnTop: boolean, manual: boolean) {
  return [...tasks].sort((a, b) => {
    if (sort === 'important' && a.important !== b.important) return a.important ? -1 : 1;
    if (sort === 'time') return compareByTime(a, b);
    if (manual || newOnTop) return a.position - b.position;
    return compareByTime(a, b);
  });
}

function nextIso(iso: string) {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(year, month - 1, day + 1);
  const nextMonth = String(date.getMonth() + 1).padStart(2, '0');
  const nextDay = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${nextMonth}-${nextDay}`;
}

function shiftYear(iso: string) {
  const [year, month, day] = iso.split('-');
  return `${Number(year) - 1}-${month}-${day}`;
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  badgeRow: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  badge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: radii.full,
    paddingLeft: 12,
    paddingRight: 8,
    minHeight: 32,
  },
  badgeText: { fontSize: 13, fontWeight: '700' },
  scroller: { flex: 1 },
  list: { paddingHorizontal: spacing.lg, paddingBottom: 88, gap: spacing.sm },
  listQuick: { paddingBottom: 210 },
  loader: { marginTop: spacing.xl, paddingHorizontal: spacing.lg, gap: spacing.sm },
  empty: { paddingVertical: spacing.xl, gap: spacing.sm },
  emptyTitle: { fontSize: 18, fontWeight: '800', color: colors.text },
  emptyText: { fontSize: 15, lineHeight: 21, color: colors.textSecondary },
  error: { color: colors.error, fontSize: 14 },
  sectionRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: spacing.sm, minHeight: 36 },
  sectionMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36 },
  section: { flex: 1, fontSize: 14, fontWeight: '800', color: colors.textSecondary },
  sectionAdd: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  hover: { borderTopWidth: 2 },
  lifted: { opacity: 0.35 },
  ghost: {
    position: 'absolute',
    left: spacing.lg,
    right: 92,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.primary,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    zIndex: 5,
    elevation: 8,
  },
  ghostText: { fontSize: 16, fontWeight: '700', color: colors.ink },
  quickDock: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    zIndex: 2,
  },
  quickCard: {
    backgroundColor: colors.white,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.sm,
    gap: spacing.sm,
  },
  presets: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  preset: { flexGrow: 1, flexShrink: 1, alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: radii.full, paddingHorizontal: 6, paddingVertical: 6, backgroundColor: colors.white },
  presetText: { fontSize: 12, fontWeight: '700', color: colors.ink },
  calendarBtn: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  quickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: spacing.sm,
  },
  quickInput: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    paddingHorizontal: 16,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    fontSize: 16,
  },
  fab: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 3,
  },
});
