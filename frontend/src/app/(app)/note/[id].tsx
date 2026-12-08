import { Ionicons } from '@expo/vector-icons';
import { Href, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, type NoteBlock, type NoteItem, type TaskListItem } from '@/api/client';
import { NoteToolbar, RichNote } from '@/components/rich-note';
import { peekNoteListsCache, readNotesCache, writeNoteListsCache, writeNotesCache } from '@/lib/planner-cache';
import { useAuth } from '@/store/auth-context';
import { goBack, holdLeave } from '@/components/back-button';
import { ConfirmModal } from '@/components/confirm-modal';
import { PageSkeleton } from '@/components/ui/skeleton';
import { Screen } from '@/components/ui/screen';
import { useAndroidBack } from '@/lib/android-back';
import { getErrorMessage } from '@/lib/errors';
import { type CopyKey } from '@/lib/i18n';
import { NOTE_COLORS } from '@/lib/note-colors';
import { showToast } from '@/lib/toast';
import { useLocale } from '@/store/locale-context';
import { useTheme } from '@/store/theme-context';
import { colors, radii, spacing } from '@/theme/theme';

type Draft = { title: string; color: string; pinned: boolean; blocks: NoteBlock[]; listId: string | null; listIds: string[] };

const ADDITIONS: { type: NoteBlock['type']; label: CopyKey; icon: keyof typeof Ionicons.glyphMap }[] = [
  { type: 'text', label: 'blockText', icon: 'document-text-outline' },
  { type: 'heading', label: 'blockHeading', icon: 'text-outline' },
  { type: 'bullet', label: 'blockBullet', icon: 'list' },
  { type: 'number', label: 'blockNumber', icon: 'list-outline' },
  { type: 'todo', label: 'blockTodo', icon: 'checkbox-outline' },
  { type: 'table', label: 'blockTable', icon: 'grid-outline' },
  { type: 'divider', label: 'blockDivider', icon: 'remove-outline' },
];

const blockId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

function emptyBlock(type: NoteBlock['type']): NoteBlock {
  if (type === 'table') return { id: blockId(), type, text: '', items: [], columns: ['', ''], rows: [['', '']] };
  if (type === 'bullet' || type === 'number' || type === 'todo') return { id: blockId(), type, text: '', items: [{ id: blockId(), text: '', done: false }], columns: [], rows: [] };
  return { id: blockId(), type, text: '', items: [], columns: [], rows: [] };
}

function preview(blocks: NoteBlock[]) {
  return blocks
    .map((block) => {
      if (block.type === 'table') return block.rows.map((row) => row.join(' ')).join('\n');
      if (block.items.length) return block.items.map((item) => item.text).filter(Boolean).join('\n');
      return block.text;
    })
    .filter(Boolean)
    .join('\n')
    .slice(0, 4000);
}

function blockHasData(block: NoteBlock) {
  if (block.type === 'table') return block.columns.some((column) => column.trim()) || block.rows.some((row) => row.some((cell) => cell.trim()));
  if (block.items.length) return block.items.some((item) => item.text.trim());
  return Boolean(block.text.trim());
}

function hasContent(draft: Draft) {
  return Boolean(draft.title.trim() || preview(draft.blocks).trim());
}

export default function NoteScreen() {
  const { t } = useLocale();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [menu, setMenu] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const draftRef = useRef<Draft | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const leaving = useRef(false);
  const edited = useRef(false);
  const loadedId = useRef<string | null>(null);
  const [noteLists, setNoteLists] = useState<TaskListItem[]>(() => (user?.id ? peekNoteListsCache(user.id) ?? [] : []));
  const [listsOpen, setListsOpen] = useState(false);
  const [backing, setBacking] = useState(false);
  const [focusTick, setFocusTick] = useState(0);
  const titleRef = useRef<TextInput>(null);
  const rejectTitle = useRef(false);
  const pulled = useRef(false);
  const armTitle = () => {
    rejectTitle.current = true;
  };

  const applyNote = (note: NoteItem, force: boolean) => {
    if (!force) return;
    const blocks = note.blocks?.length
      ? note.blocks
      : note.body.trim()
        ? [{ id: 'body', type: 'text' as const, text: note.body, items: [], columns: [], rows: [] }]
        : [];
    const listIds = note.listIds?.length ? note.listIds : note.listId ? [note.listId] : [];
    const next = { title: note.title, color: note.color, pinned: note.pinned, blocks, listId: listIds[0] ?? null, listIds };
    const current = draftRef.current;
    if (current && current.title === next.title && current.color === next.color && current.pinned === next.pinned && current.listId === next.listId && JSON.stringify(current.listIds) === JSON.stringify(next.listIds) && JSON.stringify(current.blocks) === JSON.stringify(next.blocks)) return;
    draftRef.current = next;
    setDraft(next);
  };

  useEffect(() => {
    if (!id) return;
    if (loadedId.current !== id) {
      loadedId.current = id;
      edited.current = false;
      draftRef.current = null;
      setDraft(null);
    }
    let active = true;
    void (async () => {
      if (user?.id) {
        const cached = await readNotesCache(user.id);
        const found = cached?.find((item) => item.id === id);
        if (active && found) applyNote(found, true);
      }
      try {
        const note = await api.getNote(id);
        if (active) applyNote(note, !edited.current);
      } catch (error) {
        if (!active || draftRef.current) return;
        showToast(getErrorMessage(error));
        goBack('/(app)/(tabs)/notes');
      }
    })();
    return () => {
      active = false;
    };
  }, [id, user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    void api
      .noteLists()
      .then((next) => {
        if (!active) return;
        setNoteLists(next);
        void writeNoteListsCache(user.id, next);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [user?.id]);

  const saveNow = async (next: Draft) => {
    if (!id) return;
    await api.updateNote(id, { ...next, body: preview(next.blocks), blocks: next.blocks });
    if (user?.id) {
      const cached = await readNotesCache(user.id);
      if (cached) {
        await writeNotesCache(
          user.id,
          cached.map((item) => (item.id === id ? { ...item, title: next.title, body: preview(next.blocks), color: next.color, pinned: next.pinned, blocks: next.blocks, listId: next.listId, listIds: next.listIds } : item)),
        );
      }
    }
  };

  const schedule = (next: Draft) => {
    edited.current = true;
    draftRef.current = next;
    setDraft(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void saveNow(next).catch((error) => showToast(getErrorMessage(error)));
    }, 400);
  };

  const leave = async () => {
    if (leaving.current || !id) return;
    leaving.current = true;
    setBacking(true);
    holdLeave();
    if (timer.current) clearTimeout(timer.current);
    const next = draftRef.current;
    try {
      if (next && !hasContent(next)) await api.deleteNote(id);
      else if (next) await saveNow(next);
    } catch (error) {
      showToast(getErrorMessage(error));
    }
    goBack('/(app)/(tabs)/notes');
  };

  useAndroidBack(() => {
    if (menu) {
      setMenu(false);
      return true;
    }
    if (confirm) {
      setConfirm(false);
      return true;
    }
    if (listsOpen) {
      setListsOpen(false);
      return true;
    }
    void leave();
    return true;
  });

  const remove = async () => {
    if (!id) return;
    leaving.current = true;
    if (timer.current) clearTimeout(timer.current);
    try {
      await api.deleteNote(id);
      showToast(t('noteDeleted'));
      goBack('/(app)/(tabs)/notes');
    } catch (error) {
      leaving.current = false;
      showToast(getErrorMessage(error));
    }
  };

  if (!draft) return <PageSkeleton />;

  const changeBlock = (next: NoteBlock) => schedule({ ...draft, blocks: draft.blocks.map((block) => (block.id === next.id ? next : block)) });
  const removeBlock = (blockId: string) => {
    const index = draft.blocks.findIndex((block) => block.id === blockId);
    const previous = index > 0 ? draft.blocks[index - 1] : null;
    armTitle();
    schedule({ ...draft, blocks: draft.blocks.filter((block) => block.id !== blockId) });
    setFocusId(previous?.id ?? null);
  };
  const pinLabel = draft.pinned ? t('unpin') : t('pin');

  return (
    <Screen>
      <View style={[styles.page, { backgroundColor: draft.color }]}>
        <View style={styles.top}>
          <Pressable accessibilityLabel={t('back')} disabled={backing} onPress={() => void leave()} hitSlop={12} style={styles.back}>
            <Ionicons name="chevron-back" size={26} color={colors.text} />
            <Text style={styles.backText}>{t('notes')}</Text>
          </Pressable>
          <View style={styles.actions}>
            <Pressable accessibilityLabel={t('lists')} hitSlop={8} onPress={() => setListsOpen(true)}>
              <Ionicons name="list-outline" size={22} color={colors.ink} />
            </Pressable>
            <Pressable accessibilityLabel={pinLabel} disabled={backing} hitSlop={8} onPress={() => schedule({ ...draft, pinned: !draft.pinned })}>
              <Ionicons name={draft.pinned ? 'pin' : 'pin-outline'} size={22} color={colors.ink} />
            </Pressable>
            <Pressable accessibilityLabel={t('delete')} disabled={backing} hitSlop={8} onPress={() => setConfirm(true)}>
              <Ionicons name="trash-outline" size={22} color={colors.ink} />
            </Pressable>
          </View>
        </View>
        <TextInput
          ref={titleRef}
          value={draft.title}
          onPressIn={() => {
            rejectTitle.current = false;
            setFocusId(null);
          }}
          onFocus={() => {
            if (!rejectTitle.current) return;
            titleRef.current?.blur();
            if (pulled.current) return;
            pulled.current = true;
            setFocusTick((value) => value + 1);
            setTimeout(() => {
              pulled.current = false;
            }, 300);
          }}
          onChangeText={(title) => schedule({ ...draft, title: title.slice(0, 200) })}
          placeholder={t('noteTitle')}
          placeholderTextColor={colors.inkMuted}
          maxLength={200}
          underlineColorAndroid="transparent"
          style={[styles.title, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]}
        />
        <View style={styles.colors}>
          {NOTE_COLORS.map((color) => (
            <Pressable key={color} accessibilityLabel={t('noteColor')} onPress={() => schedule({ ...draft, color })} style={[styles.color, { backgroundColor: color }, draft.color === color && styles.colorOn]} />
          ))}
        </View>
        <NoteToolbar />
        <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 72 }]} keyboardShouldPersistTaps="handled">
          {draft.blocks.map((block) => (
            <NoteBlockView
              key={block.id}
              block={block}
              focusId={focusId}
              focusTick={focusTick}
              removable
              onChange={changeBlock}
              onRemove={() => removeBlock(block.id)}
              onArm={armTitle}
              onFocus={setFocusId}
            />
          ))}
          <Pressable accessibilityLabel={t('addBlock')} disabled={backing} onPress={() => setMenu(true)} style={styles.add}>
            <Ionicons name="add" size={22} color={theme.primary} />
          </Pressable>
        </ScrollView>
      </View>
      <Modal visible={menu} transparent animationType="fade" onRequestClose={() => setMenu(false)}>
        <Pressable style={styles.backdrop} onPress={() => setMenu(false)}>
          <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + spacing.xl }]} onPress={() => undefined}>
            <Text style={styles.sheetTitle}>{t('add')}</Text>
            {ADDITIONS.map((item) => (
              <Pressable
                key={item.type}
                style={styles.option}
                onPress={() => {
                  const created = emptyBlock(item.type);
                  const target = created.type === 'bullet' || created.type === 'number' || created.type === 'todo' ? created.items[0]?.id ?? null : created.type === 'divider' ? null : created.id;
                  armTitle();
                  setFocusId(target);
                  schedule({ ...draft, blocks: [...draft.blocks, created] });
                  setMenu(false);
                }}
              >
                <Ionicons name={item.icon} size={20} color={theme.primary} />
                <Text style={styles.optionText}>{t(item.label)}</Text>
              </Pressable>
            ))}
          </Pressable>
        </Pressable>
      </Modal>
      <Modal visible={listsOpen} transparent animationType="slide" onRequestClose={() => setListsOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setListsOpen(false)}>
          <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + spacing.lg }]} onPress={() => undefined}>
            <Text style={styles.sheetTitle}>{t('lists')}</Text>
            <ScrollView style={styles.listPicker}>
              {noteLists.map((list) => {
                const on = draft.listIds.includes(list.id);
                return (
                  <Pressable
                    key={list.id}
                    onPress={() => {
                      const listIds = on ? draft.listIds.filter((item) => item !== list.id) : [...draft.listIds, list.id];
                      schedule({ ...draft, listIds, listId: listIds[0] ?? null });
                    }}
                    style={styles.option}
                  >
                    <View style={[styles.swatch, { backgroundColor: list.color }]} />
                    <Text style={[styles.optionText, on && { color: theme.primaryPressed, fontWeight: '800' }]}>{list.name}</Text>
                    {on ? <Ionicons name="checkmark" size={18} color={theme.primary} /> : null}
                  </Pressable>
                );
              })}
            </ScrollView>
            <Pressable onPress={() => { setListsOpen(false); router.push('/(app)/(tabs)/note-lists?create=1' as Href); }} style={styles.option}>
              <Ionicons name="add" size={20} color={theme.primary} />
              <Text style={[styles.optionText, { color: theme.primary }]}>{t('createList')}</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
      <ConfirmModal
        visible={confirm}
        title={t('deleteNoteTitle')}
        message={t('deleteNoteBody')}
        onClose={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false);
          void remove();
        }}
      />
    </Screen>
  );
}

function NoteBlockView({
  block,
  focusId,
  focusTick,
  removable = true,
  onChange,
  onRemove,
  onFocus,
  onArm,
}: {
  block: NoteBlock;
  focusId: string | null;
  focusTick: number;
  removable?: boolean;
  onChange: (block: NoteBlock) => void;
  onRemove: () => void;
  onFocus: (id: string | null) => void;
  onArm: () => void;
}) {
  const { t } = useLocale();
  const theme = useTheme();
  const dropping = useRef(false);
  const itemRefs = useRef<Record<string, TextInput | null>>({});
  const inputRef = useRef<TextInput>(null);
  const caretPlace = useRef<{ id: string; place: 'end' | 'start' } | null>(null);
  const placeItem = (id: string, place: 'end' | 'start') => {
    caretPlace.current = { id, place };
    onArm();
    onFocus(id);
  };
  useEffect(() => {
    const listed = block.type === 'bullet' || block.type === 'number' || block.type === 'todo';
    if (!listed) return;
    if (focusId === block.id) {
      const last = block.items[block.items.length - 1];
      if (!last) return;
      const len = last.text.length;
      requestAnimationFrame(() => {
        const node = itemRefs.current[last.id];
        node?.focus();
        node?.setNativeProps({ selection: { start: len, end: len } });
      });
      return;
    }
    const item = block.items.find((entry) => entry.id === focusId);
    if (!item) return;
    const mark = caretPlace.current;
    const place = mark?.id === item.id ? mark.place : null;
    const len = item.text.length;
    requestAnimationFrame(() => {
      const node = itemRefs.current[item.id];
      if (!node) return;
      node.focus();
      if (place === 'end') node.setNativeProps({ selection: { start: len, end: len } });
      if (place === 'start') node.setNativeProps({ selection: { start: 0, end: 0 } });
    });
  }, [block.id, block.type, focusId, focusTick]);
  useEffect(() => {
    if (focusId !== block.id) return;
    if (block.type === 'heading') {
      const len = block.text.length;
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.setNativeProps({ selection: { start: len, end: len } });
      });
    }
    if (block.type === 'table') requestAnimationFrame(() => inputRef.current?.focus());
  }, [block.id, block.type, focusId, focusTick]);
  if (block.type === 'divider') {
    return (
        <Pressable accessibilityLabel={t('deleteDivider')} onPress={onRemove} style={styles.blockRow}>
        <View style={styles.divider} />
      </Pressable>
    );
  }
  if (block.type === 'text') {
    const spans = block.spans?.length ? block.spans : block.text ? [{ text: block.text, ...block.style }] : [];
    return (
      <View style={styles.blockRow}>
        <RichNote
          spans={spans}
          focused={focusId === block.id}
          focusTick={focusTick}
          onRemove={onRemove}
          onChange={(next) => onChange({ ...block, text: next.map((span) => span.text).join('').slice(0, 10_000), spans: next, style: undefined })}
        />
      </View>
    );
  }
  if (block.type === 'heading') {
    return (
      <View style={styles.blockRow}>
        <TextInput
          value={block.text}
          onChangeText={(text) => onChange({ ...block, text: text.slice(0, 200) })}
          onKeyPress={(event) => {
            if (event.nativeEvent.key === 'Backspace' && !block.text) onRemove();
          }}
          placeholder={t('noteTitle')}
          placeholderTextColor={colors.inkMuted}
          maxLength={200}
          ref={inputRef}
          underlineColorAndroid="transparent"
          style={[styles.input, styles.headingInput, styles.flex]}
        />
      </View>
    );
  }
  if (block.type === 'table') {
    const setCell = (rowIndex: number, columnIndex: number, value: string) => {
      onChange({ ...block, rows: block.rows.map((row, place) => (place === rowIndex ? row.map((cell, index) => (index === columnIndex ? value : cell)) : row)) });
    };
    return (
      <View style={styles.tableWrap}>
        <View style={styles.blockRow}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.flex}>
            <View>
              <View style={styles.tableRow}>
                {block.columns.map((column, index) => (
                  <TextInput
                    key={`h-${index}`}
                    ref={index === 0 ? inputRef : undefined}
                    value={column}
                    onChangeText={(value) => onChange({ ...block, columns: block.columns.map((item, place) => (place === index ? value.slice(0, 80) : item)) })}
                    onKeyPress={(event) => {
                      if (event.nativeEvent.key === 'Backspace' && !column && !blockHasData(block)) onRemove();
                    }}
                    maxLength={80}
                    placeholder={t('column')}
                    placeholderTextColor={colors.inkMuted}
                    style={[styles.cell, styles.headCell]}
                  />
                ))}
              </View>
              {block.rows.map((row, rowIndex) => (
                <View key={`r-${rowIndex}`} style={styles.tableRow}>
                  {block.columns.map((_, columnIndex) => (
                    <TextInput
                      key={`c-${rowIndex}-${columnIndex}`}
                      value={row[columnIndex] ?? ''}
                      maxLength={200}
                      onKeyPress={(event) => {
                        if (event.nativeEvent.key === 'Backspace' && !(row[columnIndex] ?? '') && !blockHasData(block)) onRemove();
                      }}
                      onChangeText={(value) => setCell(rowIndex, columnIndex, value.slice(0, 200))}
                      style={styles.cell}
                    />
                  ))}
                </View>
              ))}
            </View>
          </ScrollView>
        </View>
        <View style={styles.tableActions}>
          <Pressable onPress={() => onChange({ ...block, rows: [...block.rows, block.columns.map(() => '')] })}>
            <Text style={[styles.action, { color: theme.primary }]}>{t('addRow')}</Text>
          </Pressable>
          <Pressable onPress={() => onChange({ ...block, columns: [...block.columns, ''], rows: block.rows.map((row) => [...row, '']) })}>
            <Text style={[styles.action, { color: theme.primary }]}>{t('addColumn')}</Text>
          </Pressable>
        </View>
      </View>
    );
  }
  const marker = (index: number) => (block.type === 'number' ? `${index + 1}.` : '•');
  const dropItem = (itemId: string) => {
    const index = block.items.findIndex((entry) => entry.id === itemId);
    const next = block.items.filter((entry) => entry.id !== itemId);
    const previous = block.items[index - 1];
    onChange({ ...block, items: next });
    if (previous) {
      placeItem(previous.id, 'end');
      return;
    }
    const stay = next[index] ?? next[next.length - 1];
    if (stay) placeItem(stay.id, 'start');
    else {
      onArm();
      onFocus(null);
    }
  };
  return (
    <View style={styles.blockRow}>
      <View style={styles.flex}>
        {block.items.map((item, index) => (
          <View key={item.id} style={styles.itemRow}>
            <ItemGrip
              index={index}
              onMove={(from, to) => {
                const items = block.items.slice();
                const target = Math.max(0, Math.min(items.length - 1, to));
                if (target === from) return;
                const [moved] = items.splice(from, 1);
                items.splice(target, 0, moved);
                onChange({ ...block, items });
              }}
            />
            {block.type === 'todo' ? (
              <Pressable onPress={() => onChange({ ...block, items: block.items.map((entry) => (entry.id === item.id ? { ...entry, done: !entry.done } : entry)) })} hitSlop={6}>
                <Ionicons name={item.done ? 'checkbox' : 'square-outline'} size={20} color={theme.primary} />
              </Pressable>
            ) : (
              <Text style={styles.marker}>{marker(index)}</Text>
            )}
            <TextInput
              ref={(node) => {
                itemRefs.current[item.id] = node;
              }}
              value={item.text}
              onKeyPress={(event) => {
                if (event.nativeEvent.key !== 'Backspace' || item.text.length > 0) return;
                dropping.current = true;
                (event as { preventDefault?: () => void }).preventDefault?.();
                const rest = block.items.filter((entry) => entry.id !== item.id);
                if (!rest.some((entry) => entry.text.trim())) onRemove();
                else dropItem(item.id);
              }}
              onChangeText={(text) => {
                if (dropping.current) {
                  dropping.current = false;
                  return;
                }
                if (block.type === 'todo' && item.done && text.length < item.text.length) {
                  dropItem(item.id);
                  return;
                }
                onChange({ ...block, items: block.items.map((entry) => (entry.id === item.id ? { ...entry, text: text.slice(0, 2000) } : entry)) });
              }}
              onSubmitEditing={() => {
                const id = blockId();
                const created = { id, text: '', done: false };
                const items = [...block.items];
                items.splice(index + 1, 0, created);
                placeItem(id, 'start');
                onChange({ ...block, items });
              }}
              placeholder={t('item')}
              placeholderTextColor={colors.inkMuted}
              maxLength={2000}
              returnKeyType="next"
              blurOnSubmit={false}
              style={[styles.itemInput, item.done && styles.done]}
            />
          </View>
        ))}
        <Pressable
          onPress={() => {
            const id = blockId();
            placeItem(id, 'start');
            onChange({ ...block, items: [...block.items, { id, text: '', done: false }] });
          }}
        >
          <Text style={[styles.action, { color: theme.primary }]}>{t('addItem')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function ItemGrip({ index, onMove }: { index: number; onMove: (from: number, to: number) => void }) {
  const { t } = useLocale();
  const indexRef = useRef(index);
  indexRef.current = index;
  const armed = useRef(false);
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: () => true,
      onPanResponderMove: (_, gesture) => {
        if (!armed.current && Math.abs(gesture.dy) < 8) return;
        armed.current = true;
      },
      onPanResponderRelease: (_, gesture) => {
        if (armed.current) onMove(indexRef.current, indexRef.current + Math.round(gesture.dy / 22));
        armed.current = false;
      },
    }),
  ).current;
  return (
    <View accessibilityLabel={t('dragItem')} {...pan.panHandlers} style={styles.grip}>
      <Ionicons name="reorder-three" size={18} color={colors.textSecondary} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  top: { paddingHorizontal: spacing.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  back: { flexDirection: 'row', alignItems: 'center', minHeight: 40 },
  backText: { fontSize: 16, fontWeight: '600', color: colors.text },
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  body: { paddingHorizontal: spacing.lg, gap: spacing.sm },
  title: { fontSize: 28, fontWeight: '800', color: colors.ink, paddingVertical: spacing.sm, paddingHorizontal: spacing.lg, backgroundColor: 'transparent', borderWidth: 0 },
  listRow: { gap: spacing.sm, paddingBottom: spacing.sm },
  listChip: { minHeight: 32, borderRadius: radii.full, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, justifyContent: 'center' },
  listChipText: { fontSize: 13, fontWeight: '700', color: colors.ink },
  styleBar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  styleMark: { fontSize: 16, minWidth: 28, textAlign: 'center' },
  bodyInput: { minHeight: 88, paddingVertical: spacing.sm, color: colors.ink, backgroundColor: 'transparent', textAlignVertical: 'top' },
  colors: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  listPicker: { maxHeight: 34 * 4 },
  swatch: { width: 12, height: 12, borderRadius: 6 },
  color: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: colors.border },
  colorOn: { borderWidth: 3, borderColor: colors.text },
  add: { minHeight: 44, justifyContent: 'center' },
  blockRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  flex: { flex: 1 },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, paddingHorizontal: spacing.md, color: colors.ink, backgroundColor: colors.surface },
  headingInput: { fontSize: 22, fontWeight: '800', minHeight: 52 },
  divider: { flex: 1, height: 1, backgroundColor: colors.border, marginVertical: 16 },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 40 },
  grip: { width: 28, alignItems: 'center', justifyContent: 'center' },
  marker: { width: 22, fontSize: 16, fontWeight: '700', color: colors.textSecondary },
  itemInput: { flex: 1, minHeight: 40, fontSize: 16, color: colors.ink },
  done: { color: colors.inkMuted, textDecorationLine: 'line-through' },
  action: { fontSize: 14, fontWeight: '700', paddingVertical: 6 },
  tableWrap: { gap: spacing.xs },
  tableRow: { flexDirection: 'row' },
  cell: { width: 120, minHeight: 40, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 8, color: colors.ink, backgroundColor: colors.surface },
  headCell: { fontWeight: '800', backgroundColor: '#F8E7B8' },
  tableActions: { flexDirection: 'row', gap: spacing.md },
  backdrop: { flex: 1, backgroundColor: 'rgba(26, 8, 48, 0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: radii.xl, borderTopRightRadius: radii.xl, padding: spacing.lg, gap: spacing.sm },
  sheetTitle: { fontSize: 14, fontWeight: '800', color: colors.textSecondary },
  option: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 46 },
  optionText: { flex: 1, fontSize: 16, fontWeight: '700', color: colors.text },
});
