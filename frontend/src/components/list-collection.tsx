import { Ionicons } from '@expo/vector-icons';
import { Href, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, PanResponder, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { TaskListItem } from '@/api/client';
import { BackButton, goBack } from '@/components/back-button';
import { ConfirmModal } from '@/components/confirm-modal';
import { PaletteButton } from '@/components/color-wheel';
import { PageSkeleton } from '@/components/ui/skeleton';
import { Screen } from '@/components/ui/screen';
import { useAndroidBack } from '@/lib/android-back';
import { getErrorMessage } from '@/lib/errors';
import { sameLists } from '@/lib/planner-cache';
import { showToast } from '@/lib/toast';
import { useAuth } from '@/store/auth-context';
import { useLocale } from '@/store/locale-context';
import { useTheme } from '@/store/theme-context';
import { colors, radii, spacing } from '@/theme/theme';

const ROW = 64;

interface IListCollectionProps {
  title: string;
  backLabel: string;
  fallback: Href;
  loadLists: () => Promise<TaskListItem[]>;
  peek: (userId: string) => TaskListItem[] | null;
  read: (userId: string) => Promise<TaskListItem[] | null>;
  write: (userId: string, lists: TaskListItem[]) => void;
  createList: (body: { name: string; color: string }) => Promise<TaskListItem>;
  updateList: (id: string, body: { name?: string; color?: string; position?: number }) => Promise<TaskListItem>;
  deleteList: (id: string) => Promise<unknown>;
  onOpen: (id: string) => void;
  onBack?: () => void;
  onDeleted?: (id: string) => void;
  emptyDelete: string;
}

export function ListCollection({
  title,
  backLabel,
  fallback,
  loadLists,
  peek,
  read,
  write,
  createList,
  updateList,
  deleteList,
  onOpen,
  onBack,
  onDeleted,
  emptyDelete,
}: IListCollectionProps) {
  const { t } = useLocale();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ create?: string }>();
  const { user } = useAuth();
  const stored = user?.id ? peek(user.id) : null;
  const [lists, setLists] = useState<TaskListItem[]>(() => stored ?? []);
  const [loading, setLoading] = useState(stored === null);
  const [creating, setCreating] = useState(params.create === '1');
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [color, setColor] = useState('#FBBD38');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [listToDelete, setListToDelete] = useState<TaskListItem | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [paletteListId, setPaletteListId] = useState<string | null>(null);
  const overRef = useRef<number | null>(null);
  const localRev = useRef(0);
  const listsRef = useRef(lists);
  listsRef.current = lists;

  const keep = (next: TaskListItem[]) => setLists((current) => (sameLists(current, next) ? current : next));

  const load = useCallback(() => {
    const userId = user?.id ?? '';
    const revision = localRev.current;
    void (async () => {
      let showed = listsRef.current.length > 0;
      if (userId) {
        const cached = peek(userId) ?? (await read(userId));
        if (localRev.current !== revision) return;
        if (cached) {
          showed = true;
          keep(cached);
          setLoading(false);
        }
      }
      try {
        const next = await loadLists();
        if (localRev.current !== revision) return;
        keep(next);
        if (userId) write(userId, next);
      } catch (error) {
        if (!showed) showToast(getErrorMessage(error));
      } finally {
        setLoading(false);
      }
    })();
  }, [loadLists, peek, read, user?.id, write]);

  useEffect(() => {
    load();
  }, [load]);

  const closeForm = () => {
    if (saving) return;
    setCreating(false);
    setName('');
    setPaletteOpen(false);
  };

  const onHardwareBack = useCallback(() => {
    if (editingId) {
      setEditingId(null);
      return true;
    }
    if (listToDelete) {
      setListToDelete(null);
      return true;
    }
    if (paletteOpen) {
      setPaletteOpen(false);
      return true;
    }
    if (paletteListId) {
      setPaletteListId(null);
      return true;
    }
    if (creating) {
      closeForm();
      return true;
    }
    if (onBack) onBack();
    else goBack(fallback);
    return true;
  }, [creating, editingId, fallback, listToDelete, onBack, paletteListId, paletteOpen, saving]);
  useAndroidBack(onHardwareBack);

  const persist = (next: TaskListItem[]) => {
    localRev.current += 1;
    listsRef.current = next;
    setLists(next);
    if (user?.id) write(user.id, next);
  };

  const submit = async () => {
    const nextName = name.trim();
    if (!nextName || saving) return;
    setSaving(true);
    try {
      const created = await createList({ name: nextName, color });
      persist([...listsRef.current, created]);
      setSaving(false);
      closeForm();
      showToast(t('listCreated'));
    } catch (error) {
      setSaving(false);
      showToast(getErrorMessage(error));
    }
  };

  const rename = async (id: string) => {
    const nextName = editName.trim();
    setEditingId(null);
    if (!nextName) return;
    const previous = listsRef.current;
    persist(previous.map((item) => (item.id === id ? { ...item, name: nextName } : item)));
    try {
      await updateList(id, { name: nextName });
    } catch (error) {
      persist(previous);
      showToast(getErrorMessage(error));
    }
  };

  const paint = (id: string, nextColor: string) => {
    persist(listsRef.current.map((item) => (item.id === id ? { ...item, color: nextColor } : item)));
    void updateList(id, { color: nextColor }).catch((error) => showToast(getErrorMessage(error)));
  };

  const remove = async (id: string) => {
    const previous = listsRef.current;
    persist(previous.filter((item) => item.id !== id));
    try {
      await deleteList(id);
      onDeleted?.(id);
      showToast(t('listDeleted'));
    } catch (error) {
      persist(previous);
      showToast(getErrorMessage(error));
    }
  };

  const reorder = (from: number, to: number) => {
    if (from === to) return;
    const next = listsRef.current.slice();
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    const placed = next.map((entry, index) => ({ ...entry, position: index }));
    persist(placed);
    placed.forEach((entry, index) => {
      void updateList(entry.id, { position: index }).catch(() => undefined);
    });
  };

  const shown = (() => {
    if (drag == null || over == null || drag === over) return lists;
    const next = lists.slice();
    const [item] = next.splice(drag, 1);
    next.splice(over, 0, item);
    return next;
  })();

  if (loading && lists.length === 0) return <PageSkeleton />;

  return (
    <Screen>
      <View style={styles.top}>
        <BackButton label={backLabel} fallback={fallback} onPress={onBack} />
        <View style={styles.titleRow}>
          <Text style={styles.heading}>{title}</Text>
          <Pressable accessibilityLabel={t('newList')} hitSlop={8} onPress={() => setCreating(true)} style={styles.iconBtn}>
            <Ionicons name="add" size={28} color={theme.primary} />
          </Pressable>
        </View>
      </View>
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + spacing.xl }]} keyboardShouldPersistTaps="handled">
        {shown.map((list) => {
          const index = lists.findIndex((item) => item.id === list.id);
          return (
            <ListRow
              key={list.id}
              list={list}
              index={index}
              editing={editingId === list.id}
              editName={editName}
              onEditName={setEditName}
              onOpen={() => onOpen(list.id)}
              onRename={() => void rename(list.id)}
              onStartEdit={() => {
                setEditingId(list.id);
                setEditName(list.name);
              }}
              paletteOpen={paletteListId === list.id}
              onPalette={(open) => setPaletteListId(open ? list.id : null)}
              onPaint={(next) => paint(list.id, next)}
              onDelete={() => setListToDelete(list)}
              lifted={drag != null && lists[drag]?.id === list.id}
              onMove={(from, dy) => {
                const next = Math.max(0, Math.min(lists.length - 1, from + Math.round(dy / ROW)));
                overRef.current = next;
                setOver(next);
              }}
              onArm={(from) => {
                setDrag(from);
                setOver(from);
              }}
              onDrop={(from) => {
                const target = overRef.current;
                if (target != null) reorder(from, target);
                overRef.current = null;
                setDrag(null);
                setOver(null);
              }}
            />
          );
        })}
        {lists.length === 0 ? <Text style={styles.empty}>{t('emptyLists')}</Text> : null}
      </ScrollView>
      <Modal visible={creating} transparent animationType="slide" onRequestClose={closeForm}>
        <Pressable style={styles.backdrop} onPress={closeForm}>
          <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + spacing.lg }]} onPress={() => undefined}>
            <Text style={styles.sheetTitle}>{t('newList')}</Text>
            <View style={styles.nameRow}>
              <TextInput
                value={name}
                onChangeText={(value) => setName(value.slice(0, 40))}
                placeholder={t('title')}
                placeholderTextColor={colors.inkMuted}
                maxLength={40}
                autoFocus
                editable={!saving}
                style={styles.input}
              />
              <PaletteButton color={color} open={paletteOpen} onOpenChange={setPaletteOpen} onColor={setColor} />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: saving || !name.trim(), busy: saving }}
              disabled={saving || !name.trim()}
              onPress={() => void submit()}
              style={[styles.create, { backgroundColor: theme.primary }, (saving || !name.trim()) && styles.disabled]}
            >
              {saving ? <ActivityIndicator color={theme.onPrimary} /> : <Text style={[styles.createText, { color: theme.onPrimary }]}>{t('create')}</Text>}
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
      <ConfirmModal
        visible={Boolean(listToDelete)}
        title={t('deleteListTitle')}
        message={listToDelete ? t('deleteListBody', { name: listToDelete.name, rest: emptyDelete }) : ''}
        onClose={() => setListToDelete(null)}
        onConfirm={() => {
          const id = listToDelete?.id;
          setListToDelete(null);
          if (id) void remove(id);
        }}
      />
    </Screen>
  );
}

function ListRow({
  list,
  index,
  editing,
  lifted,
  editName,
  onEditName,
  onOpen,
  onRename,
  onStartEdit,
  paletteOpen,
  onPalette,
  onPaint,
  onDelete,
  onArm,
  onMove,
  onDrop,
}: {
  list: TaskListItem;
  index: number;
  editing: boolean;
  lifted: boolean;
  editName: string;
  onEditName: (value: string) => void;
  onOpen: () => void;
  onRename: () => void;
  onStartEdit: () => void;
  paletteOpen: boolean;
  onPalette: (open: boolean) => void;
  onPaint: (color: string) => void;
  onDelete: () => void;
  onArm: (index: number) => void;
  onMove: (index: number, dy: number) => void;
  onDrop: (index: number) => void;
}) {
  const { t } = useLocale();
  const theme = useTheme();
  const armed = useRef(false);
  const handlers = useRef({ index, onArm, onMove, onDrop });
  handlers.current = { index, onArm, onMove, onDrop };
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderMove: (_, gesture) => {
        if (!armed.current) {
          if (Math.abs(gesture.dy) < 8) return;
          armed.current = true;
          handlers.current.onArm(handlers.current.index);
        }
        handlers.current.onMove(handlers.current.index, gesture.dy);
      },
      onPanResponderRelease: () => {
        if (armed.current) handlers.current.onDrop(handlers.current.index);
        armed.current = false;
      },
      onPanResponderTerminate: () => {
        if (armed.current) handlers.current.onDrop(handlers.current.index);
        armed.current = false;
      },
    }),
  ).current;

  return (
    <View style={[styles.card, lifted && styles.lifted]}>
      <View accessibilityLabel={t('dragList')} {...pan.panHandlers} style={styles.grip}>
        <Ionicons name="reorder-three" size={22} color={colors.textSecondary} />
      </View>
      {editing ? (
        <View style={styles.main}>
          <View style={[styles.dot, { backgroundColor: list.color }]} />
          <TextInput value={editName} onChangeText={onEditName} onSubmitEditing={onRename} autoFocus maxLength={40} style={styles.edit} />
        </View>
      ) : (
        <Pressable accessibilityRole="button" onPress={onOpen} style={({ pressed }) => [styles.main, pressed && styles.pressed]}>
          <View style={[styles.dot, { backgroundColor: list.color }]} />
          <Text style={styles.title} numberOfLines={1}>{list.name}</Text>
        </Pressable>
      )}
      <PaletteButton color={list.color} open={paletteOpen} onOpenChange={onPalette} onColor={onPaint} />
      {editing ? (
        <Pressable accessibilityLabel={t('saveTitle')} hitSlop={8} onPress={onRename}>
          <Ionicons name="checkmark" size={22} color={theme.primary} />
        </Pressable>
      ) : (
        <Pressable accessibilityLabel={t('editTitle')} hitSlop={8} onPress={onStartEdit}>
          <Ionicons name="create-outline" size={18} color={theme.primary} />
        </Pressable>
      )}
      <Pressable accessibilityLabel={t('deleteList')} hitSlop={8} onPress={onDelete}>
        <Ionicons name="trash-outline" size={18} color={colors.textSecondary} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.xs },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heading: { fontSize: 28, fontWeight: '800', color: colors.text },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  body: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, gap: spacing.sm },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: ROW,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  lifted: { opacity: 0.72, transform: [{ scale: 1.03 }], zIndex: 2, elevation: 6 },
  grip: { width: 28, height: 40, alignItems: 'center', justifyContent: 'center' },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48 },
  pressed: { opacity: 0.72 },
  dot: { width: 14, height: 14, borderRadius: 7 },
  title: { flex: 1, fontSize: 16, fontWeight: '700', color: colors.text },
  edit: { flex: 1, fontSize: 16, fontWeight: '700', color: colors.text, paddingVertical: 4 },
  empty: { fontSize: 15, color: colors.textSecondary },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(42, 11, 72, 0.28)' },
  sheet: { backgroundColor: colors.background, borderTopLeftRadius: radii.xl, borderTopRightRadius: radii.xl, padding: spacing.lg, gap: spacing.md },
  sheetTitle: { fontSize: 18, fontWeight: '800', color: colors.text },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  input: {
    flex: 1,
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    color: colors.ink,
    backgroundColor: colors.surface,
  },
  create: { minHeight: 48, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center' },
  createText: { fontSize: 16, fontWeight: '800' },
  disabled: { opacity: 0.55 },
});
