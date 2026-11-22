import { Ionicons } from '@expo/vector-icons';
import { Href, router, useFocusEffect } from 'expo-router';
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
import { NOTE_COLORS } from '@/lib/note-colors';
import { showToast } from '@/lib/toast';
import { useTheme } from '@/store/theme-context';
import { colors, radii, spacing } from '@/theme/theme';

export function NotesBoard() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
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

  const visible = listId ? notes.filter((note) => note.listId === listId) : notes;
  const selected = lists.find((list) => list.id === listId) ?? null;

  const createNote = async () => {
    if (creating) return;
    setCreating(true);
    try {
      const created = await api.createNote({ color: NOTE_COLORS[0], ...(listId ? { listId } : {}) });
      router.push(`/(app)/note/${created.id}` as Href);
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
      showToast('Список удалён');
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

  return (
    <Screen>
      <View style={styles.top}>
        <Text style={styles.heading}>Заметки</Text>
      </View>
      <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 72 }]} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.lists}>
          <Pressable onPress={() => setListId(null)} style={[styles.chip, !listId && { backgroundColor: theme.primaryMuted }]}>
            <Text style={[styles.chipText, !listId && { color: theme.primaryPressed }]}>Все</Text>
          </Pressable>
          {lists.map((list) => (
            <Pressable key={list.id} onPress={() => setListId(list.id)} style={[styles.chip, { borderColor: list.color }, listId === list.id && { backgroundColor: list.color }]}>
              <Text style={styles.chipText}>{list.name}</Text>
            </Pressable>
          ))}
          <Pressable
            accessibilityLabel="Новый список"
            onPress={() => {
              setName('');
              setColor(NOTE_COLORS[0]);
              setForm('create');
            }}
            style={styles.chip}
          >
            <Ionicons name="add" size={16} color={theme.primary} />
            <Text style={[styles.chipText, { color: theme.primary }]}>Список</Text>
          </Pressable>
        </ScrollView>
        {selected ? (
          <Pressable
            onPress={() => {
              setName(selected.name);
              setColor(selected.color);
              setForm('edit');
            }}
            style={styles.editList}
          >
            <Ionicons name="create-outline" size={18} color={theme.primary} />
            <Text style={[styles.chipText, { color: theme.primary }]}>Изменить список</Text>
          </Pressable>
        ) : null}
        {form ? (
          <View style={styles.form}>
            <NameColorForm
              placeholder="Название списка"
              value={name}
              onChangeText={(value) => setName(value.slice(0, 40))}
              color={color}
              paletteOpen={paletteOpen}
              onPaletteOpen={setPaletteOpen}
              onColor={setColor}
              onCancel={closeForm}
              onSubmit={() => void saveList()}
              submitTitle={form === 'edit' ? 'Сохранить' : 'Создать'}
            />
            {form === 'edit' ? (
              <Pressable onPress={() => setListToDelete(true)}>
                <Text style={styles.remove}>Удалить список</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        <Pressable style={[styles.composer, { borderColor: theme.primary }]} onPress={() => void createNote()} disabled={creating}>
          <Ionicons name="add" size={22} color={theme.primary} />
          <Text style={[styles.composerText, { color: theme.primary }]}>Новая заметка</Text>
        </Pressable>
        {visible.length === 0 ? <Text style={styles.empty}>{listId ? 'В этом списке пока пусто.' : 'Пока пусто. Напишите первую заметку.'}</Text> : null}
        <View style={styles.grid}>
          {[0, 1].map((column) => (
            <View key={column} style={styles.column}>
              {visible
                .filter((_, index) => index % 2 === column)
                .map((note) => (
                  <Pressable key={note.id} style={[styles.card, { backgroundColor: note.color }]} onPress={() => router.push(`/(app)/note/${note.id}` as Href)}>
                    <View style={styles.cardTop}>
                      <Text style={styles.cardTitle} numberOfLines={3}>
                        {note.title.trim() || 'Без названия'}
                      </Text>
                      <Pressable accessibilityLabel={note.pinned ? 'Открепить' : 'Закрепить'} hitSlop={8} onPress={() => void togglePin(note)}>
                        <Ionicons name={note.pinned ? 'pin' : 'pin-outline'} size={16} color={colors.inkMuted} />
                      </Pressable>
                      <Pressable accessibilityLabel="Удалить заметку" hitSlop={8} onPress={() => setNoteToDelete(note)}>
                        <Ionicons name="trash-outline" size={16} color={colors.inkMuted} />
                      </Pressable>
                    </View>
                    {note.listId ? <Text style={styles.listName}>{lists.find((item) => item.id === note.listId)?.name}</Text> : null}
                    {note.body.trim() ? (
                      <Text style={styles.cardBody} numberOfLines={8}>
                        {note.body}
                      </Text>
                    ) : null}
                  </Pressable>
                ))}
            </View>
          ))}
        </View>
      </ScrollView>
      <ConfirmModal
        visible={Boolean(noteToDelete)}
        title="Удалить заметку?"
        message="Заметку нельзя будет вернуть."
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
            .then(() => showToast('Заметка удалена'))
            .catch((error) => {
              showToast(getErrorMessage(error));
              load();
            });
        }}
      />
      <ConfirmModal
        visible={listToDelete}
        title="Удалить список?"
        message="Заметки останутся, просто без этого списка."
        onClose={() => setListToDelete(false)}
        onConfirm={() => void removeList()}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  heading: { fontSize: 28, fontWeight: '800', color: colors.text },
  body: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.xl, gap: spacing.md },
  lists: { gap: spacing.sm, paddingRight: spacing.lg },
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
