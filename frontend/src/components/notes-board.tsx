import { Ionicons } from '@expo/vector-icons';
import { Href, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, type NoteItem, type TaskListItem } from '@/api/client';
import { peekNoteListsCache, peekNotesCache, readNoteListsCache, readNotesCache, writeNoteListsCache, writeNotesCache } from '@/lib/planner-cache';
import { useAuth } from '@/store/auth-context';
import { useAndroidBack } from '@/lib/android-back';
import { ConfirmModal } from '@/components/confirm-modal';
import { NameColorForm } from '@/components/name-color-form';
import { PageSkeleton } from '@/components/ui/skeleton';
import { Screen } from '@/components/ui/screen';
import { getErrorMessage } from '@/lib/errors';
import { useLocale } from '@/store/locale-context';
import { NOTE_COLORS } from '@/lib/note-colors';
import { showToast } from '@/lib/toast';
import { useTheme } from '@/store/theme-context';
import { colors, radii, spacing } from '@/theme/theme';

export function NotesBoard() {
  const { t } = useLocale();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ list?: string }>();
  const filterId = typeof params.list === 'string' && params.list ? params.list : null;
  const { user } = useAuth();
  const storedNotes = user?.id ? peekNotesCache(user.id) : null;
  const storedLists = user?.id ? peekNoteListsCache(user.id) : null;
  const [notes, setNotes] = useState<NoteItem[]>(() => storedNotes ?? []);
  const [lists, setLists] = useState<TaskListItem[]>(() => storedLists ?? []);
  const [loading, setLoading] = useState(storedNotes === null);
  const [listId, setListId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<'create' | 'edit' | null>(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState(NOTE_COLORS[0]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [noteToDelete, setNoteToDelete] = useState<NoteItem | null>(null);
  const [listToDelete, setListToDelete] = useState(false);
  const localRev = useRef(0);
  const notesRef = useRef(notes);
  const listsRef = useRef(lists);
  notesRef.current = notes;
  listsRef.current = lists;

  const sameNotes = (left: NoteItem[], right: NoteItem[]) =>
    JSON.stringify(left.map((note) => ({ id: note.id, title: note.title, body: note.body, color: note.color, pinned: note.pinned, listId: note.listId ?? null, updatedAt: note.updatedAt }))) ===
    JSON.stringify(right.map((note) => ({ id: note.id, title: note.title, body: note.body, color: note.color, pinned: note.pinned, listId: note.listId ?? null, updatedAt: note.updatedAt })));

  const load = useCallback(() => {
    const userId = user?.id ?? '';
    const revision = localRev.current;
    void (async () => {
      let showed = notesRef.current.length > 0 || listsRef.current.length > 0;
      if (userId) {
        const cached = peekNotesCache(userId) ?? (await readNotesCache(userId));
        const cachedLists = peekNoteListsCache(userId) ?? (await readNoteListsCache(userId));
        if (localRev.current !== revision) return;
        if (cached) {
          showed = true;
          setNotes((current) => (sameNotes(current, cached) ? current : cached));
          setLoading(false);
        }
        if (cachedLists) setLists(cachedLists);
      }
      try {
        const [nextNotes, nextLists] = await Promise.all([api.notes(), api.noteLists()]);
        if (localRev.current !== revision) return;
        setNotes((current) => (sameNotes(current, nextNotes) ? current : nextNotes));
        setLists(nextLists);
        if (userId) {
          void writeNotesCache(userId, nextNotes);
          void writeNoteListsCache(userId, nextLists);
        }
      } catch (error) {
        if (!showed) showToast(getErrorMessage(error));
      } finally {
        setLoading(false);
      }
    })();
  }, [user?.id]);

  useFocusEffect(load);

  const closeForm = () => {
    setForm(null);
    setName('');
    setPaletteOpen(false);
    setListToDelete(false);
  };

  useAndroidBack(() => {
    if (paletteOpen) {
      setPaletteOpen(false);
      return true;
    }
    if (noteToDelete || listToDelete) {
      setNoteToDelete(null);
      setListToDelete(false);
      return true;
    }
    if (form) {
      closeForm();
      return true;
    }
    return false;
  });

  const memberOf = (note: NoteItem) => (note.listIds?.length ? note.listIds : note.listId ? [note.listId] : []);
  const visible = filterId ? notes.filter((note) => memberOf(note).includes(filterId)) : notes;
  const selected = lists.find((list) => list.id === listId) ?? null;

  const createNote = async () => {
    if (creating) return;
    setCreating(true);
    try {
      const created = await api.createNote({ color: NOTE_COLORS[0], ...(filterId ? { listId: filterId, listIds: [filterId] } : {}) });
      router.push(`/(app)/(tabs)/notes/${created.id}` as Href);
    } catch (error) {
      showToast(getErrorMessage(error));
    } finally {
      setCreating(false);
    }
  };

  const saveList = async () => {
    const title = name.trim();
    if (!title || !user?.id) return;
    localRev.current += 1;
    try {
      if (form === 'edit' && selected) {
        const saved = await api.updateNoteList(selected.id, { name: title, color });
        const next = listsRef.current.map((item) => (item.id === saved.id ? saved : item));
        listsRef.current = next;
        setLists(next);
        void writeNoteListsCache(user.id, next);
      } else {
        const saved = await api.createNoteList({ name: title, color });
        const next = [...listsRef.current, saved];
        listsRef.current = next;
        setLists(next);
        setListId(saved.id);
        void writeNoteListsCache(user.id, next);
      }
      closeForm();
    } catch (error) {
      showToast(getErrorMessage(error));
    }
  };

  const removeList = async () => {
    if (!selected || !user?.id) return;
    const id = selected.id;
    setListToDelete(false);
    localRev.current += 1;
    const nextLists = listsRef.current.filter((item) => item.id !== id);
    const nextNotes = notesRef.current.map((note) => (note.listId === id ? { ...note, listId: null } : note));
    listsRef.current = nextLists;
    notesRef.current = nextNotes;
    setLists(nextLists);
    setNotes(nextNotes);
    setListId(null);
    closeForm();
    void writeNoteListsCache(user.id, nextLists);
    void writeNotesCache(user.id, nextNotes);
    try {
      await api.deleteNoteList(id);
      showToast(t('listDeleted'));
    } catch (error) {
      showToast(getErrorMessage(error));
      load();
    }
  };

  const togglePin = async (note: NoteItem) => {
    const pinned = !note.pinned;
    localRev.current += 1;
    const next = notesRef.current
      .map((item) => (item.id === note.id ? { ...item, pinned } : item))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));
    notesRef.current = next;
    setNotes(next);
    if (user?.id) void writeNotesCache(user.id, next);
    try {
      await api.updateNote(note.id, { pinned });
    } catch (error) {
      showToast(getErrorMessage(error));
      load();
    }
  };

  if (loading && notes.length === 0 && lists.length === 0) return <PageSkeleton />;
  const emptyCopy = filterId ? t('emptyList') : t('emptyNotes');

  return (
    <Screen>
      <View style={styles.top}>
        {filterId ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t('allNotes')} onPress={() => router.setParams({ list: '' })} hitSlop={8} style={styles.back}>
            <Ionicons name="chevron-back" size={22} color={colors.text} />
            <Text style={styles.backText}>{t('allNotes')}</Text>
          </Pressable>
        ) : null}
        <View style={styles.titleRow}>
          <Text style={styles.heading}>{lists.find((list) => list.id === filterId)?.name || t('notes')}</Text>
          <Pressable accessibilityLabel={t('lists')} hitSlop={8} onPress={() => router.push('/(app)/(tabs)/note-lists' as Href)} style={styles.iconBtn}>
            <Ionicons name="list-outline" size={22} color={colors.text} />
          </Pressable>
        </View>
      </View>
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 72 }]} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <Pressable accessibilityRole="button" onPress={() => void createNote()} style={[styles.composer, { borderColor: theme.primaryMuted }]}>
          <Text style={[styles.composerText, { color: theme.primary }]}>{t('newNote')}</Text>
        </Pressable>
        {visible.length === 0 ? <Text style={styles.empty}>{emptyCopy}</Text> : null}
        <View style={styles.grid}>
          {[0, 1].map((column) => (
            <View key={column} style={styles.column}>
              {visible
                .filter((_, index) => index % 2 === column)
                .map((note) => {
                  const pinLabel = note.pinned ? t('unpin') : t('pin');
                  return (
                  <Pressable key={note.id} style={[styles.card, { backgroundColor: note.color }]} onPress={() => router.push(`/(app)/(tabs)/notes/${note.id}` as Href)}>
                    <View style={styles.cardTop}>
                      <Text style={styles.cardTitle} numberOfLines={3}>
                        {note.title.trim() || t('untitled')}
                      </Text>
                      <Pressable accessibilityLabel={pinLabel} hitSlop={8} onPress={() => void togglePin(note)}>
                        <Ionicons name={note.pinned ? 'pin' : 'pin-outline'} size={16} color={colors.inkMuted} />
                      </Pressable>
                      <Pressable accessibilityLabel={t('deleteNote')} hitSlop={8} onPress={() => setNoteToDelete(note)}>
                        <Ionicons name="trash-outline" size={16} color={colors.inkMuted} />
                      </Pressable>
                    </View>
                    {memberOf(note).length ? <Text style={styles.listName}>{memberOf(note).map((id) => lists.find((item) => item.id === id)?.name).filter(Boolean).join(', ')}</Text> : null}
                    {note.body.trim() ? <Text style={styles.cardBody}>{note.body}</Text> : null}
                  </Pressable>
                  );
                })}
            </View>
          ))}
        </View>
      </ScrollView>
      <ConfirmModal
        visible={Boolean(noteToDelete)}
        title={t('deleteNoteTitle')}
        message={t('deleteNoteBody')}
        onClose={() => setNoteToDelete(null)}
        onConfirm={() => {
          const id = noteToDelete?.id;
          setNoteToDelete(null);
          if (!id) return;
          localRev.current += 1;
          const next = notesRef.current.filter((item) => item.id !== id);
          notesRef.current = next;
          setNotes(next);
          if (user?.id) void writeNotesCache(user.id, next);
          void api
            .deleteNote(id)
            .then(() => showToast(t('noteDeleted')))
            .catch((error) => {
              showToast(getErrorMessage(error));
              load();
            });
        }}
      />
      <ConfirmModal
        visible={listToDelete}
        title={t('deleteListTitle')}
        message={t('notesStay')}
        onClose={() => setListToDelete(false)}
        onConfirm={() => void removeList()}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: 4 },
  body: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, gap: spacing.sm },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heading: { flex: 1, fontSize: 28, fontWeight: '800', color: colors.text },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  back: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', minHeight: 32 },
  backText: { fontSize: 16, fontWeight: '700', color: colors.text },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36, borderRadius: radii.full, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, backgroundColor: colors.surface },
  chipText: { fontSize: 14, fontWeight: '700', color: colors.ink },
  editList: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  form: { gap: spacing.sm },
  remove: { color: '#BE185D', fontWeight: '700' },
  composer: {
    minHeight: 52,
    borderRadius: radii.lg,
    borderWidth: 1,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  composerText: { fontSize: 16, fontWeight: '700' },
  empty: { fontSize: 15, color: colors.textSecondary },
  grid: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  column: { flex: 1, gap: spacing.sm },
  card: { minHeight: 96, borderRadius: radii.lg, padding: spacing.md, gap: spacing.xs, borderWidth: 1, borderColor: colors.border },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xs },
  cardTitle: { flex: 1, fontSize: 16, fontWeight: '800', color: colors.ink },
  cardBody: { fontSize: 14, lineHeight: 20, color: colors.ink },
  listName: { fontSize: 12, fontWeight: '800', color: colors.inkMuted },
});
