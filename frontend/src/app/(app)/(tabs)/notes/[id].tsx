import { Ionicons } from '@expo/vector-icons';
import { Href, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Animated, Keyboard, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, type NoteBlock, type NoteItem, type NoteSpan, type TaskListItem } from '@/api/client';
import { peekNoteListsCache, peekNotesCache, readNotesCache, writeNoteListsCache, writeNotesCache } from '@/lib/planner-cache';
import { useAuth } from '@/store/auth-context';
import { goBack, holdLeave } from '@/components/back-button';
import { ConfirmModal } from '@/components/confirm-modal';
import { blockSpans, clipNoteSpans, holdTail, markPlaced, mergeSpans, SpanLine } from '@/components/span-line';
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
type Caret = { id: string; at: number };
type ListKind = 'bullet' | 'number' | 'todo';
type DragSlot = { key: string; y: number; height: number; blockId: string; itemId: string | null };
type ItemDrag = { blockId: string; itemId: string; text: string; type: ListKind; y: number; originY: number; hoverKey: string | null };

interface INoteMarkerProps {
  label: string;
  onStart: (y: number) => void;
  onMove: (y: number) => void;
  onEnd: (y: number) => void;
  children: ReactNode;
}

interface INoteBlockViewProps {
  block: NoteBlock;
  focusId: string | null;
  focusTick: number;
  caretRef: RefObject<Caret | null>;
  hoverKey: string | null;
  dragItemId: string | null;
  followed: boolean;
  onChange: (block: NoteBlock) => void;
  onRemove: () => void;
  onJoin: () => boolean;
  onAbove: () => void;
  onSplit: (head: NoteSpan[], tail: NoteSpan[]) => void;
  onEnter: () => void;
  onFocus: (id: string | null) => void;
  onArm: () => void;
  onReveal: (bottom: number) => void;
  focusMeasure: RefObject<(() => void) | null>;
  onItemLayout: (itemId: string, y: number, height: number) => void;
  onDragStart: (itemId: string, y: number) => void;
  onDragMove: (y: number) => void;
  onDragEnd: (y: number) => void;
  backRef: RefObject<(() => boolean) | null>;
}

const ADDITIONS: { type: NoteBlock['type']; label: CopyKey; icon: keyof typeof Ionicons.glyphMap }[] = [
  { type: 'text', label: 'blockText', icon: 'document-text-outline' },
  { type: 'heading', label: 'blockHeading', icon: 'text-outline' },
  { type: 'bullet', label: 'blockBullet', icon: 'list' },
  { type: 'number', label: 'blockNumber', icon: 'list-outline' },
  { type: 'todo', label: 'blockTodo', icon: 'checkbox-outline' },
  { type: 'table', label: 'blockTable', icon: 'grid-outline' },
  { type: 'divider', label: 'blockDivider', icon: 'remove-outline' },
  { type: 'spacer', label: 'blockSpacer', icon: 'resize-outline' },
];

const blockId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

function emptyBlock(type: NoteBlock['type']): NoteBlock {
  if (type === 'table') return { id: blockId(), type, text: '', items: [], columns: ['', ''], rows: [['', '']] };
  if (type === 'bullet' || type === 'number' || type === 'todo') return { id: blockId(), type, text: '', items: [{ id: blockId(), text: '', done: false }], columns: [], rows: [] };
  return { id: blockId(), type, text: '', items: [], columns: [], rows: [] };
}

function blockPlain(block: NoteBlock) {
  if (block.spans?.length) return block.spans.map((span) => span.text).join('');
  return block.text;
}

function preview(blocks: NoteBlock[]) {
  return blocks
    .map((block) => {
      if (block.type === 'table') return block.rows.map((row) => row.join(' ')).join('\n');
      if (block.items.length) return block.items.map((item) => item.text).filter(Boolean).join('\n');
      return blockPlain(block);
    })
    .filter(Boolean)
    .join('\n')
    .slice(0, 4000);
}

function blockHasData(block: NoteBlock) {
  if (block.type === 'spacer' || block.type === 'divider') return true;
  if (block.type === 'table') return block.columns.some((column) => column.trim()) || block.rows.some((row) => row.some((cell) => cell.trim()));
  if (block.items.length) return block.items.some((item) => item.text.trim());
  return Boolean(blockPlain(block).trim());
}

const noOutline = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null;
const noScrollBar = Platform.OS === 'web' ? ({ scrollbarWidth: 'none' } as object) : undefined;

function placeCaret(node: TextInput | null, at: number) {
  if (!node) return;
  markPlaced(node);
  const place = () => {
    const input = node as TextInput & { setSelectionRange?: (start: number, end: number) => void };
    if (Platform.OS === 'web') input.setSelectionRange?.(at, at);
    else if (typeof node.setSelection === 'function') node.setSelection(at, at);
  };
  try {
    if (!(typeof node.isFocused === 'function' && node.isFocused())) node.focus();
    place();
  } catch {
    node.focus();
  }
  if (Platform.OS !== 'web') requestAnimationFrame(place);
}

function NoteMarker({ label, onStart, onMove, onEnd, children }: INoteMarkerProps) {
  const startRef = useRef(onStart);
  const moveRef = useRef(onMove);
  const endRef = useRef(onEnd);
  startRef.current = onStart;
  moveRef.current = onMove;
  endRef.current = onEnd;
  const notify = useCallback((kind: 'start' | 'move' | 'end', y: number) => {
    if (kind === 'start') startRef.current(y);
    else if (kind === 'move') moveRef.current(y);
    else endRef.current(y);
  }, []);
  const pan = useMemo(
    () =>
      Gesture.Pan()
        .activateAfterLongPress(280)
        .onStart((event) => {
          runOnJS(notify)('start', event.absoluteY);
        })
        .onUpdate((event) => {
          runOnJS(notify)('move', event.absoluteY);
        })
        .onFinalize((event) => {
          runOnJS(notify)('end', event.absoluteY);
        }),
    [notify],
  );
  return (
    <GestureDetector gesture={pan}>
      <View accessibilityLabel={label} collapsable={false} style={styles.markerHit}>
        {children}
      </View>
    </GestureDetector>
  );
}

function hasContent(draft: Draft) {
  return Boolean(draft.title.trim() || preview(draft.blocks).trim() || draft.blocks.some((block) => block.type === 'spacer' || block.type === 'divider'));
}

export default function NoteScreen() {
  const { t } = useLocale();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { id, listId } = useLocalSearchParams<{ id: string; listId?: string }>();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [menu, setMenu] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [titleOn, setTitleOn] = useState(false);
  const draftRef = useRef<Draft | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const leaving = useRef(false);
  const edited = useRef(false);
  const loadedId = useRef<string | null>(null);
  const createdId = useRef<string | null>(null);
  const creating = useRef<Promise<string> | null>(null);
  const [noteLists, setNoteLists] = useState<TaskListItem[]>(() => (user?.id ? peekNoteListsCache(user.id) ?? [] : []));
  const [listsOpen, setListsOpen] = useState(false);
  const [backing, setBacking] = useState(false);
  const [focusTick, setFocusTick] = useState(0);
  const [drag, setDrag] = useState<ItemDrag | null>(null);
  const [keyboard, setKeyboard] = useState(0);
  const [thumbHeight, setThumbHeight] = useState(0);
  const titleRef = useRef<TextInput>(null);
  const rejectTitle = useRef(true);
  const backRef = useRef<(() => boolean) | null>(null);
  const joinedAt = useRef(0);
  const pulled = useRef(false);
  const seed = useRef<NoteBlock>(emptyBlock('text'));
  const caretRef = useRef<Caret | null>(null);
  const dragRef = useRef<ItemDrag | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  const scrollHostRef = useRef<View>(null);
  const pageRef = useRef<View>(null);
  const scrollY = useRef(0);
  const scrollMetrics = useRef({ view: 0, content: 0 });
  const thumbY = useRef(new Animated.Value(0)).current;
  const thumbOpacity = useRef(new Animated.Value(0)).current;
  const thumbShown = useRef(false);
  const thumbTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const thumbH = useRef(0);
  const frameRef = useRef({ y: 0, height: 0 });
  const pageTop = useRef(0);
  const blockBox = useRef<Record<string, { y: number; height: number }>>({});
  const itemBox = useRef<Record<string, { y: number; height: number }>>({});
  const keyboardTop = useRef(0);
  const focusBottom = useRef(0);
  const measureFocus = useRef<(() => void) | null>(null);
  const armTitle = () => {
    rejectTitle.current = true;
  };
  const startTitle = () => {
    rejectTitle.current = false;
    setTitleOn(true);
    setFocusId(null);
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
    if (id === 'new') {
      if (loadedId.current !== id || !draftRef.current) {
        loadedId.current = id;
        createdId.current = null;
        creating.current = null;
        edited.current = false;
        seed.current = emptyBlock('text');
        const list = typeof listId === 'string' && listId ? listId : null;
        const fresh = { title: '', color: NOTE_COLORS[0], pinned: false, blocks: [seed.current], listId: list, listIds: list ? [list] : [] as string[] };
        draftRef.current = fresh;
        setDraft(fresh);
      }
      return;
    }
    if (loadedId.current !== id) {
      loadedId.current = id;
      edited.current = false;
      seed.current = emptyBlock('text');
      const cached = user?.id ? peekNotesCache(user.id)?.find((item) => item.id === id) : undefined;
      if (cached) applyNote(cached, true);
      else {
        draftRef.current = null;
        setDraft(null);
      }
    }
    let active = true;
    void (async () => {
      if (user?.id && !draftRef.current) {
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
    let target = createdId.current ?? (id === 'new' ? null : id);
    let saved = next;
    if (!target) {
      if (!creating.current) {
        creating.current = api.createNote({ ...next, body: preview(next.blocks), blocks: next.blocks }).then((created) => {
          createdId.current = created.id;
          return created.id;
        }).catch((error) => {
          creating.current = null;
          throw error;
        });
      }
      target = await creating.current;
      saved = draftRef.current ?? next;
      if (saved !== next) await api.updateNote(target, { ...saved, body: preview(saved.blocks), blocks: saved.blocks });
    } else {
      await api.updateNote(target, { ...next, body: preview(next.blocks), blocks: next.blocks });
    }
    if (user?.id) {
      const cached = await readNotesCache(user.id);
      if (cached) {
        const savedId = createdId.current ?? id;
        const known = cached.some((item) => item.id === savedId);
        const row = { id: savedId, title: saved.title, body: preview(saved.blocks), color: saved.color, pinned: saved.pinned, blocks: saved.blocks, listId: saved.listId, listIds: saved.listIds };
        await writeNotesCache(
          user.id,
          known ? cached.map((item) => (item.id === savedId ? { ...item, ...row } : item)) : [{ ...row, updatedAt: new Date().toISOString() }, ...cached],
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

  const live = () => {
    const current = draftRef.current;
    if (!current?.blocks.length) return [seed.current];
    return current.blocks;
  };

  const writeBlocks = (blocks: NoteBlock[], focus?: Caret) => {
    const current = draftRef.current;
    if (!current) return;
    let nextFocus = focus;
    if (!blocks.length) seed.current = emptyBlock('text');
    if (nextFocus) {
      caretRef.current = nextFocus;
      setFocusId(nextFocus.id);
      setFocusTick((value) => value + 1);
    }
    schedule({ ...current, blocks });
  };

  const reveal = (bottom: number) => {
    focusBottom.current = bottom;
    const limit = keyboardTop.current;
    if (!limit || !scrollRef.current) return;
    const overflow = bottom + 12 - limit;
    if (overflow <= 0) return;
    scrollRef.current.scrollTo({ y: scrollY.current + overflow, animated: true });
  };

  useEffect(() => {
    if (Platform.OS === 'web') {
      const view = window.visualViewport;
      if (!view) return;
      const apply = () => {
        keyboardTop.current = view.offsetTop + view.height;
        setKeyboard(Math.max(0, window.innerHeight - view.height - view.offsetTop));
        measureFocus.current?.();
      };
      view.addEventListener('resize', apply);
      view.addEventListener('scroll', apply);
      return () => {
        view.removeEventListener('resize', apply);
        view.removeEventListener('scroll', apply);
      };
    }
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvent, (event) => {
      keyboardTop.current = event.endCoordinates.screenY;
      setKeyboard(event.endCoordinates.height);
      setTimeout(() => measureFocus.current?.(), Platform.OS === 'android' ? 280 : 60);
    });
    const hide = Keyboard.addListener(hideEvent, () => {
      keyboardTop.current = 0;
      setKeyboard(0);
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  useEffect(() => {
    if (!titleOn) return;
    titleRef.current?.focus();
  }, [titleOn]);

  const leave = async () => {
    if (leaving.current || !id) return;
    leaving.current = true;
    setBacking(true);
    holdLeave();
    if (timer.current) clearTimeout(timer.current);
    const next = draftRef.current;
    const target = createdId.current ?? (id === 'new' ? null : id);
    try {
      if (next && target && !hasContent(next)) await api.deleteNote(target);
      else if (next && (target || hasContent(next))) await saveNow(next);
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
    const target = createdId.current ?? (id === 'new' ? null : id);
    leaving.current = true;
    if (timer.current) clearTimeout(timer.current);
    if (!target) {
      goBack('/(app)/(tabs)/notes');
      return;
    }
    try {
      await api.deleteNote(target);
      showToast(t('noteDeleted'));
      goBack('/(app)/(tabs)/notes');
    } catch (error) {
      leaving.current = false;
      showToast(getErrorMessage(error));
    }
  };

  useEffect(() => {
    if (Platform.OS !== 'web' || document.getElementById('note-scroll-style')) return;
    const node = document.createElement('style');
    node.id = 'note-scroll-style';
    node.textContent = '#note-scroll::-webkit-scrollbar{width:0;height:0}#note-scroll{scrollbar-width:none}';
    document.head.appendChild(node);
  }, []);
  useEffect(() => () => {
    if (thumbTimer.current) clearTimeout(thumbTimer.current);
  }, []);

  if (!draft) return <PageSkeleton />;

  const changeBlock = (next: NoteBlock) => {
    const blocks = live();
    const exists = blocks.some((block) => block.id === next.id);
    writeBlocks(exists ? blocks.map((block) => (block.id === next.id ? next : block)) : [...blocks, next]);
  };
  const upFrom = (blockId: string, blocks = live()) => {
    const index = blocks.findIndex((block) => block.id === blockId);
    let previous = index > 0 ? blocks[index - 1] : null;
    while (previous && previous.type !== 'text' && previous.type !== 'heading' && previous.type !== 'bullet' && previous.type !== 'number' && previous.type !== 'todo' && previous.type !== 'table') {
      const at = blocks.findIndex((block) => block.id === previous.id);
      previous = at > 0 ? blocks[at - 1] : null;
    }
    if (!previous) {
      const current = live();
      const stay = current.find((block) => block.id === blockId) ?? current[0];
      if (!stay) return;
      const listed = stay.type === 'bullet' || stay.type === 'number' || stay.type === 'todo';
      const first = listed ? stay.items[0] : null;
      const id = first ? first.id : stay.id;
      armTitle();
      caretRef.current = { id, at: 0 };
      setFocusId(id);
      setFocusTick((value) => value + 1);
      return;
    }
    const listed = previous.type === 'bullet' || previous.type === 'number' || previous.type === 'todo';
    const last = listed ? previous.items[previous.items.length - 1] : null;
    const id = last ? last.id : previous.id;
    const at = last ? last.text.length : previous.type === 'text' || previous.type === 'heading' ? blockPlain(previous).length : 0;
    armTitle();
    caretRef.current = { id, at };
    setFocusId(id);
    setFocusTick((value) => value + 1);
  };
  const removeBlock = (idToRemove: string) => {
    const blocks = live();
    armTitle();
    writeBlocks(blocks.filter((block) => block.id !== idToRemove));
    upFrom(idToRemove, blocks);
  };
  const splitText = (block: NoteBlock, head: NoteSpan[], tail: NoteSpan[]) => {
    const blocks = live();
    const index = blocks.findIndex((item) => item.id === block.id);
    if (index < 0) return;
    const headClip = clipNoteSpans(head, 10_000);
    const tailClip = clipNoteSpans(tail, 10_000);
    const created = { ...emptyBlock('text'), text: tailClip.text, ...(tailClip.spans ? { spans: tailClip.spans } : {}) };
    const next = blocks.slice();
    next[index] = { ...block, text: headClip.text, spans: headClip.spans, style: undefined };
    next.splice(index + 1, 0, created);
    armTitle();
    writeBlocks(next, { id: created.id, at: 0 });
  };
  const enterHeading = (block: NoteBlock) => {
    const blocks = live();
    const index = blocks.findIndex((item) => item.id === block.id);
    if (index < 0) return;
    const created = emptyBlock('text');
    const next = blocks.slice();
    next.splice(index + 1, 0, created);
    armTitle();
    writeBlocks(next, { id: created.id, at: 0 });
  };
  const joinBlock = (block: NoteBlock) => {
    if (Date.now() - joinedAt.current < 160) return true;
    return commitJoin(block);
  };
  const commitJoin = (block: NoteBlock) => {
    joinedAt.current = Date.now();
    const blocks = live();
    const index = blocks.findIndex((item) => item.id === block.id);
    const previous = index > 0 ? blocks[index - 1] : null;
    const current = blockPlain(block);
    if (!previous) return false;
    if ((previous.type === 'text' || previous.type === 'heading') && (block.type === 'text' || block.type === 'heading')) {
      const limit = previous.type === 'heading' ? 200 : 10_000;
      const clip = clipNoteSpans(mergeSpans(blockSpans(previous), blockSpans(block)), limit);
      const next = blocks.filter((item) => item.id !== block.id).map((item) => (item.id === previous.id ? { ...item, text: clip.text, spans: clip.spans, style: undefined } : item));
      if (!current && Platform.OS === 'android') holdTail(clip.text);
      armTitle();
      writeBlocks(next, { id: previous.id, at: blockPlain(previous).length });
      return true;
    }
    const listed = previous.type === 'bullet' || previous.type === 'number' || previous.type === 'todo';
    const last = listed ? previous.items[previous.items.length - 1] : null;
    if (last) {
      const next = blocks.filter((item) => item.id !== block.id).map((item) => (
        item.id === previous.id
          ? { ...item, items: item.items.map((entry) => (entry.id === last.id ? { ...entry, text: `${last.text}${current}`.slice(0, 2000) } : entry)) }
          : item
      ));
      armTitle();
      writeBlocks(next, { id: last.id, at: last.text.length });
      return true;
    }
    if (!current) removeBlock(block.id);
    return !current;
  };
  const slots = () => {
    const known = new Set(live().map((block) => block.id));
    const list: DragSlot[] = [];
    for (const block of live()) {
      const box = blockBox.current[block.id];
      if (!box) continue;
      list.push({ key: block.id, y: box.y, height: box.height, blockId: block.id, itemId: null });
      if (block.type !== 'bullet' && block.type !== 'number' && block.type !== 'todo') continue;
      for (const item of block.items) {
        const local = itemBox.current[`${block.id}:${item.id}`];
        if (!local || !known.has(block.id)) continue;
        list.push({ key: `${block.id}:${item.id}`, y: box.y + local.y, height: local.height, blockId: block.id, itemId: item.id });
      }
    }
    return list;
  };
  const hoverAt = (screenY: number) => {
    const contentY = screenY - frameRef.current.y + scrollY.current;
    const places = slots();
    let best: DragSlot | null = null;
    let bestDist = Infinity;
    for (const slot of places) {
      if (contentY < slot.y - 8 || contentY > slot.y + slot.height + 8) continue;
      const dist = Math.abs(contentY - (slot.y + slot.height / 2));
      if (dist < bestDist) {
        best = slot;
        bestDist = dist;
      }
    }
    if (!best && places.length) {
      if (contentY < places[0].y) best = places[0];
      else best = places[places.length - 1];
    }
    return { contentY, slot: best };
  };
  const fingerY = (absoluteY: number) => {
    const current = dragRef.current;
    if (!current) return absoluteY;
    return current.originY + (absoluteY - current.originY) * 2;
  };
  const nudge = (absoluteY: number) => {
    const local = absoluteY - frameRef.current.y;
    const edge = 72;
    if (local < edge) {
      scrollY.current = Math.max(0, scrollY.current - 36);
      scrollRef.current?.scrollTo({ y: scrollY.current, animated: false });
    } else if (local > frameRef.current.height - edge) {
      scrollY.current += 36;
      scrollRef.current?.scrollTo({ y: scrollY.current, animated: false });
    }
  };
  const startDrag = (block: NoteBlock, itemId: string, absoluteY: number) => {
    if (block.type !== 'bullet' && block.type !== 'number' && block.type !== 'todo') return;
    const item = block.items.find((entry) => entry.id === itemId);
    if (!item) return;
    const next: ItemDrag = { blockId: block.id, itemId, text: item.text, type: block.type, y: absoluteY, originY: absoluteY, hoverKey: null };
    dragRef.current = next;
    scrollHostRef.current?.measureInWindow((_x, y, _width, height) => {
      frameRef.current = { y, height };
      pageRef.current?.measureInWindow((_x2, pageY) => {
        pageTop.current = pageY;
        setDrag(next);
      });
    });
  };
  const moveDrag = (absoluteY: number) => {
    if (!dragRef.current) return;
    const virtual = fingerY(absoluteY);
    const { slot } = hoverAt(virtual);
    const updated = { ...dragRef.current, y: virtual, hoverKey: slot?.key ?? null };
    dragRef.current = updated;
    setDrag(updated);
    nudge(absoluteY);
  };
  const endDrag = (absoluteY: number) => {
    const current = dragRef.current;
    const virtual = current ? current.originY + (absoluteY - current.originY) * 2 : absoluteY;
    dragRef.current = null;
    setDrag(null);
    if (!current) return;
    const { contentY, slot } = hoverAt(virtual);
    if (!slot) return;
    const blocks = live();
    const source = blocks.find((block) => block.id === current.blockId);
    const moving = source?.items.find((item) => item.id === current.itemId);
    if (!source || !moving) return;
    if (slot.blockId === source.id && slot.itemId) {
      if (slot.itemId === moving.id) return;
      const items = source.items.filter((item) => item.id !== moving.id);
      let index = items.findIndex((item) => item.id === slot.itemId);
      if (index < 0) index = items.length;
      const local = itemBox.current[`${source.id}:${slot.itemId}`];
      const box = blockBox.current[source.id];
      const slotY = (box?.y ?? 0) + (local?.y ?? 0);
      if (local && contentY > slotY + local.height / 2) index += 1;
      items.splice(index, 0, moving);
      writeBlocks(blocks.map((block) => (block.id === source.id ? { ...block, items } : block)));
      return;
    }
    if (slot.blockId === source.id) return;
    const without = source.items.filter((item) => item.id !== moving.id);
    const next = blocks.map((block) => (block.id === source.id ? { ...block, items: without } : block)).filter((block) => block.id !== source.id || without.length > 0);
    let index = next.findIndex((block) => block.id === slot.blockId);
    if (index < 0) index = next.length;
    const box = blockBox.current[slot.blockId];
    if (box && contentY > box.y + box.height / 2) index += 1;
    const created = { ...emptyBlock(current.type), items: [{ ...moving }] };
    next.splice(index, 0, created);
    writeBlocks(next);
  };
  const onNoteScroll = (y: number, view: number, content: number) => {
    scrollY.current = y;
    if (view > 0) scrollMetrics.current.view = view;
    if (content > 0) scrollMetrics.current.content = content;
    const next = content > view + 1 && view > 0 ? Math.max(24, Math.round((view / content) * (view - 8))) : 0;
    if (thumbH.current !== next) {
      thumbH.current = next;
      setThumbHeight(next);
    }
    const span = content - view;
    if (span <= 1 || next <= 0) return;
    const maxTop = Math.max(0, view - 8 - next);
    thumbY.setValue(4 + Math.min(maxTop, (y / span) * maxTop));
    if (!thumbShown.current) {
      thumbShown.current = true;
      Animated.timing(thumbOpacity, { toValue: 1, duration: 90, useNativeDriver: true }).start();
    }
    if (thumbTimer.current) clearTimeout(thumbTimer.current);
    thumbTimer.current = setTimeout(() => {
      thumbShown.current = false;
      Animated.timing(thumbOpacity, { toValue: 0, duration: 280, useNativeDriver: true }).start();
    }, 640);
  };
  const blocks = draft.blocks.length ? draft.blocks : [seed.current];
  const pinLabel = draft.pinned ? t('unpin') : t('pin');

  return (
    <Screen>
      <View ref={pageRef} style={[styles.page, { backgroundColor: draft.color }]}>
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
        <Pressable onPressIn={startTitle}>
          <TextInput
            ref={titleRef}
            value={draft.title}
            editable={titleOn}
            pointerEvents={titleOn ? 'auto' : 'none'}
            caretHidden={!titleOn}
            onPressIn={startTitle}
            onFocus={() => {
              if (!rejectTitle.current) {
                rejectTitle.current = true;
                setTitleOn(true);
                return;
              }
              titleRef.current?.blur();
              if (pulled.current) return;
              pulled.current = true;
              setFocusTick((value) => value + 1);
              setTimeout(() => {
                pulled.current = false;
              }, 300);
            }}
            onBlur={() => setTitleOn(false)}
            onChangeText={(title) => schedule({ ...draft, title: title.slice(0, 200) })}
            placeholder={t('noteTitle')}
            placeholderTextColor={colors.inkMuted}
            maxLength={200}
            autoCapitalize="none"
            underlineColorAndroid="transparent"
            style={[styles.title, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]}
          />
        </Pressable>
        <View style={styles.colors}>
          {NOTE_COLORS.map((color) => (
            <Pressable key={color} accessibilityLabel={t('noteColor')} onPress={() => schedule({ ...draft, color })} style={[styles.color, { backgroundColor: color }, draft.color === color && styles.colorOn]} />
          ))}
        </View>
        <View ref={scrollHostRef} style={styles.scroller}>
          <ScrollView
            ref={scrollRef}
            nativeID="note-scroll"
            scrollEnabled={!drag}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            onScroll={(event) => {
              const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
              onNoteScroll(contentOffset.y, layoutMeasurement.height, contentSize.height);
            }}
            scrollEventThrottle={16}
            style={noScrollBar}
            contentContainerStyle={[styles.body, { paddingBottom: keyboard + 16 }]}
          >
            {blocks.map((block, index) => (
              <View
                key={block.id}
                collapsable={false}
                onLayout={(event) => {
                  const { y, height } = event.nativeEvent.layout;
                  blockBox.current[block.id] = { y, height };
                }}
                style={[focusId === block.id && styles.raised, drag?.hoverKey === block.id && [styles.hover, { borderTopColor: theme.primary }]]}
              >
                <NoteBlockView
                  block={block}
                  focusId={focusId}
                  focusTick={focusTick}
                  caretRef={caretRef}
                  hoverKey={drag?.hoverKey ?? null}
                  dragItemId={drag?.blockId === block.id ? drag.itemId : null}
                  followed={index < blocks.length - 1}
                  onChange={changeBlock}
                  onRemove={() => removeBlock(block.id)}
                  onJoin={() => joinBlock(block)}
                  onAbove={() => upFrom(block.id)}
                  onSplit={(head, tail) => splitText(block, head, tail)}
                  onEnter={() => enterHeading(block)}
                  onFocus={setFocusId}
                  onArm={armTitle}
                  onReveal={reveal}
                  focusMeasure={measureFocus}
                  onItemLayout={(itemId, y, height) => {
                    itemBox.current[`${block.id}:${itemId}`] = { y, height };
                  }}
                  onDragStart={(itemId, y) => startDrag(block, itemId, y)}
                  onDragMove={moveDrag}
                  onDragEnd={endDrag}
                  backRef={backRef}
                />
              </View>
            ))}
            <Pressable accessibilityLabel={t('addBlock')} disabled={backing} onPress={() => setMenu(true)} style={styles.add}>
              <Ionicons name="add" size={22} color={theme.primary} />
            </Pressable>
          </ScrollView>
          {thumbHeight > 0 && (
            <Animated.View pointerEvents="none" style={[styles.thumb, { height: thumbHeight, opacity: thumbOpacity, transform: [{ translateY: thumbY }] }]} />
          )}
        </View>
        {drag ? (
          <View pointerEvents="none" style={[styles.ghost, { top: drag.y - pageTop.current - 18 }]}>
            <Text style={styles.ghostText} numberOfLines={1}>{drag.text || t('item')}</Text>
          </View>
        ) : null}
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
                  const target = created.type === 'bullet' || created.type === 'number' || created.type === 'todo' ? created.items[0]?.id ?? null : created.type === 'divider' || created.type === 'spacer' ? null : created.id;
                  armTitle();
                  writeBlocks([...draft.blocks, created], target ? { id: target, at: 0 } : undefined);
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
  caretRef,
  hoverKey,
  dragItemId,
  followed,
  onChange,
  onRemove,
  onJoin,
  onAbove,
  onSplit,
  onEnter,
  onFocus,
  onArm,
  onReveal,
  focusMeasure,
  onItemLayout,
  onDragStart,
  onDragMove,
  onDragEnd,
  backRef,
}: INoteBlockViewProps) {
  const { t } = useLocale();
  const theme = useTheme();
  const dropId = useRef<string | null>(null);
  const dragged = useRef(false);
  const itemRefs = useRef<Record<string, TextInput | null>>({});
  const itemViews = useRef<Record<string, View | null>>({});
  const inputRef = useRef<TextInput>(null);
  const rowRef = useRef<View>(null);
  const selection = useRef({ start: 0, end: 0 });
  const tableHere = useRef(false);
  const [tableCell, setTableCell] = useState<{ row: number; column: number } | null>(null);
  const caretPlace = useRef<{ id: string; place: 'end' | 'start' } | null>(null);
  const focusNow = useRef(focusId);
  const focusedAt = useRef(0);
  focusNow.current = focusId;
  const placeItem = (id: string, place: 'end' | 'start') => {
    caretPlace.current = { id, place };
    onArm();
    onFocus(id);
  };
  const mergeBack = () => {
    if (block.type === 'text' || block.type === 'heading') {
      if (focusId !== block.id) return false;
      if (blockPlain(block) && (selection.current.start !== 0 || selection.current.end !== 0)) return false;
      return onJoin();
    }
    const listed = block.type === 'bullet' || block.type === 'number' || block.type === 'todo';
    if (!listed) return false;
    const item = block.items.find((entry) => entry.id === focusId);
    if (!item || item.text.length > 0) return false;
    const index = block.items.findIndex((entry) => entry.id === item.id);
    const previous = index > 0 ? block.items[index - 1] : null;
    const rest = block.items.filter((entry) => entry.id !== item.id);
    if (!rest.some((entry) => entry.text.trim())) {
      onRemove();
      return true;
    }
    if (!previous) {
      onChange({ ...block, items: rest });
      onAbove();
      return true;
    }
    onChange({ ...block, items: rest });
    placeItem(previous.id, 'end');
    return true;
  };
  if (focusId === block.id || block.items.some((entry) => entry.id === focusId)) backRef.current = mergeBack;
  const showCaret = () => {
    const measure = () => {
      rowRef.current?.measureInWindow((_x, y, _width, height) => onReveal(y + height));
    };
    focusMeasure.current = measure;
    measure();
  };
  const focusTable = (row: number, column: number) => {
    tableHere.current = true;
    setTableCell({ row, column });
    showCaret();
  };
  const blurTable = () => {
    tableHere.current = false;
    setTimeout(() => {
      if (tableHere.current) return;
      setTableCell(null);
    }, 400);
  };
  const onBackspace = (event: { nativeEvent: { key: string }; preventDefault?: () => void }) => {
    if (event.nativeEvent.key !== 'Backspace') return;
    if (Date.now() - focusedAt.current < 240) return;
    const plain = blockPlain(block);
    const { start, end } = selection.current;
    if (plain && (start !== end || start > 0)) return;
    event.preventDefault?.();
    onJoin();
  };
  useEffect(() => {
    const listed = block.type === 'bullet' || block.type === 'number' || block.type === 'todo';
    if (!listed) return;
    const pending = caretRef.current;
    const pendingItem = pending ? block.items.find((entry) => entry.id === pending.id) : null;
    if (pendingItem && pending) {
      const at = pending.at;
      caretRef.current = null;
      requestAnimationFrame(() => {
        placeCaret(itemRefs.current[pendingItem.id], at);
      });
      return;
    }
    if (pending?.id === block.id) caretRef.current = null;
    if (focusId === block.id) {
      const last = block.items[block.items.length - 1];
      if (!last) return;
      const len = last.text.length;
      requestAnimationFrame(() => {
        placeCaret(itemRefs.current[last.id], len);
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
      if (place === 'end') placeCaret(node, len);
      else if (place === 'start') placeCaret(node, 0);
      else node.focus();
    });
  }, [block.id, block.type, caretRef, focusId, focusTick]);
  useEffect(() => {
    if (focusId !== block.id) return;
    if (block.type !== 'text' && block.type !== 'heading') {
      if (block.type === 'table') requestAnimationFrame(() => inputRef.current?.focus());
      return;
    }
    const pending = caretRef.current;
    if (!pending || pending.id !== block.id) {
      requestAnimationFrame(() => {
        const node = inputRef.current;
        if (!node || focusNow.current !== block.id) return;
        if (typeof node.isFocused === 'function' && node.isFocused()) return;
        node.focus();
      });
      return;
    }
    const at = pending.at;
    caretRef.current = null;
    selection.current = { start: at, end: at };
    requestAnimationFrame(() => {
      placeCaret(inputRef.current, at);
    });
  }, [block.id, block.type, caretRef, focusId, focusTick]);
  if (block.type === 'divider' || block.type === 'spacer') {
    const spacer = block.type === 'spacer';
    return (
      <Pressable accessibilityLabel={spacer ? t('deleteSpacer') : t('deleteDivider')} onPress={onRemove} style={styles.blockRow}>
        <View style={spacer ? styles.spacer : styles.divider} />
      </Pressable>
    );
  }
  if (block.type === 'text' || block.type === 'heading') {
    const heading = block.type === 'heading';
    const limit = heading ? 200 : 10_000;
    return (
      <View ref={rowRef} style={styles.textBlock}>
        <SpanLine
          spans={blockSpans(block)}
          active={focusId === block.id}
          idle={!focusId}
          heading={heading}
          placeholder={heading ? t('blockHeading') : ''}
          maxLength={limit}
          inputRef={inputRef}
          onUpdate={(text, spans) => onChange({ ...block, text: text.slice(0, limit), spans: spans.length ? spans : undefined, style: undefined })}
          onSplit={onSplit}
          onSubmit={onEnter}
          onFocus={() => {
            focusedAt.current = Date.now();
            onArm();
            onFocus(block.id);
            showCaret();
          }}
          onKeyPress={onBackspace}
          onSelect={(start, end) => {
            selection.current = { start, end };
          }}
        />
      </View>
    );
  }
  if (block.type === 'table') {
    const setCell = (rowIndex: number, columnIndex: number, value: string) => {
      onChange({ ...block, rows: block.rows.map((row, place) => (place === rowIndex ? row.map((cell, index) => (index === columnIndex ? value : cell)) : row)) });
    };
    const addRow = () => onChange({ ...block, rows: [...block.rows, block.columns.map(() => '')] });
    const addColumn = () => onChange({ ...block, columns: [...block.columns, ''], rows: block.rows.map((row) => [...row, '']) });
    const dropRowAt = (index: number) => {
      if (block.rows.length < 2) return;
      onChange({ ...block, rows: block.rows.filter((_, place) => place !== index) });
      setTableCell(null);
    };
    const dropColumnAt = (index: number) => {
      if (block.columns.length < 2) return;
      onChange({
        ...block,
        columns: block.columns.filter((_, place) => place !== index),
        rows: block.rows.map((row) => row.filter((_, place) => place !== index)),
      });
      setTableCell(null);
    };
    const columnOn = tableCell ? tableCell.column : -1;
    const rowOn = tableCell && tableCell.row >= 0 ? tableCell.row : -1;
    return (
      <View ref={rowRef} style={styles.tableWrap}>
        <View style={styles.blockRow}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.flex}>
            <View>
              <View style={styles.tableRow}>
                {block.columns.map((column, index) => (
                  <View key={`h-${index}`} style={styles.cellHost}>
                    <TextInput
                      ref={index === 0 ? inputRef : undefined}
                      value={column}
                      onChangeText={(value) => onChange({ ...block, columns: block.columns.map((item, place) => (place === index ? value.slice(0, 80) : item)) })}
                      onFocus={() => focusTable(-1, index)}
                      onBlur={blurTable}
                      onKeyPress={(event) => {
                        if (event.nativeEvent.key === 'Backspace' && !column && !blockHasData(block)) onRemove();
                      }}
                      maxLength={80}
                      autoCapitalize="none"
                      placeholder={t('column')}
                      placeholderTextColor={colors.inkMuted}
                      style={[styles.cell, styles.headCell]}
                    />
                    {columnOn === index && block.columns.length > 1 && (
                      <Pressable accessibilityLabel={t('removeColumn')} onPress={() => dropColumnAt(index)} hitSlop={6} style={styles.cellRemove}>
                        <Ionicons name="close" size={12} color={colors.ink} />
                      </Pressable>
                    )}
                  </View>
                ))}
                {tableCell && (
                  <Pressable accessibilityLabel={t('addColumn')} onPress={addColumn} style={styles.edgeAdd}>
                    <Ionicons name="add" size={18} color={theme.primary} />
                  </Pressable>
                )}
              </View>
              {block.rows.map((row, rowIndex) => (
                <View key={`r-${rowIndex}`} style={styles.tableRow}>
                  {block.columns.map((_, columnIndex) => (
                    <View key={`c-${rowIndex}-${columnIndex}`} style={styles.cellHost}>
                      <TextInput
                        value={row[columnIndex] ?? ''}
                        maxLength={200}
                        autoCapitalize="none"
                        onFocus={() => focusTable(rowIndex, columnIndex)}
                        onBlur={blurTable}
                        onKeyPress={(event) => {
                          if (event.nativeEvent.key === 'Backspace' && !(row[columnIndex] ?? '') && !blockHasData(block)) onRemove();
                        }}
                        onChangeText={(value) => setCell(rowIndex, columnIndex, value.slice(0, 200))}
                        style={styles.cell}
                      />
                      {columnIndex === 0 && rowOn === rowIndex && block.rows.length > 1 && (
                        <Pressable accessibilityLabel={t('removeRow')} onPress={() => dropRowAt(rowIndex)} hitSlop={6} style={styles.cellRemove}>
                          <Ionicons name="close" size={12} color={colors.ink} />
                        </Pressable>
                      )}
                    </View>
                  ))}
                </View>
              ))}
            </View>
          </ScrollView>
        </View>
        {tableCell && (
          <Pressable accessibilityLabel={t('addRow')} onPress={addRow} style={styles.edgeAdd}>
            <Ionicons name="add" size={16} color={theme.primary} />
          </Pressable>
        )}
      </View>
    );
  }
  const marker = (index: number) => (block.type === 'number' ? `${index + 1}.` : '•');
  const listFocused = focusId === block.id || block.items.some((item) => item.id === focusId);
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
          <View
            key={item.id}
            ref={(node) => {
              itemViews.current[item.id] = node;
            }}
            onLayout={(event) => onItemLayout(item.id, event.nativeEvent.layout.y, event.nativeEvent.layout.height)}
            style={[styles.itemRow, dragItemId === item.id && styles.lifted, hoverKey === `${block.id}:${item.id}` && [styles.hover, { borderTopColor: theme.primary }]]}
          >
            <NoteMarker
              label={t('dragItem')}
              onStart={(y) => {
                dragged.current = true;
                onDragStart(item.id, y);
              }}
              onMove={onDragMove}
              onEnd={(y) => {
                onDragEnd(y);
                setTimeout(() => {
                  dragged.current = false;
                }, 250);
              }}
            >
              {block.type === 'todo' ? (
                <Pressable
                  onPress={() => {
                    if (dragged.current) return;
                    onChange({ ...block, items: block.items.map((entry) => (entry.id === item.id ? { ...entry, done: !entry.done } : entry)) });
                  }}
                  hitSlop={6}
                >
                  <Ionicons name={item.done ? 'checkbox' : 'square-outline'} size={18} color={theme.primary} />
                </Pressable>
              ) : (
                <Text style={styles.marker}>{marker(index)}</Text>
              )}
            </NoteMarker>
            <TextInput
              ref={(node) => {
                itemRefs.current[item.id] = node;
              }}
              value={item.text}
              onKeyPress={(event) => {
                if (event.nativeEvent.key !== 'Backspace' || item.text.length > 0) return;
                if (Date.now() - focusedAt.current < 240) return;
                dropId.current = item.id;
                setTimeout(() => {
                  if (dropId.current === item.id) dropId.current = null;
                }, 0);
                (event as { preventDefault?: () => void }).preventDefault?.();
                const index = block.items.findIndex((entry) => entry.id === item.id);
                const previous = index > 0 ? block.items[index - 1] : null;
                const rest = block.items.filter((entry) => entry.id !== item.id);
                if (!rest.some((entry) => entry.text.trim())) onRemove();
                else if (previous) {
                  onChange({ ...block, items: rest });
                  placeItem(previous.id, 'end');
                } else {
                  onChange({ ...block, items: rest });
                  onAbove();
                }
              }}
              onChangeText={(text) => {
                if (dropId.current === item.id) {
                  dropId.current = null;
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
              onFocus={() => {
                focusedAt.current = Date.now();
                onFocus(item.id);
                const measure = () => {
                  itemViews.current[item.id]?.measureInWindow((_x, y, _width, height) => onReveal(y + height));
                };
                focusMeasure.current = measure;
                measure();
              }}
              onBlur={() => {
                setTimeout(() => {
                  if (focusNow.current !== item.id) return;
                  const node = itemRefs.current[item.id];
                  if (node && typeof node.isFocused === 'function' && node.isFocused()) return;
                  node?.focus();
                }, 120);
              }}
              placeholder={t('item')}
              placeholderTextColor={colors.inkMuted}
              maxLength={2000}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="next"
              blurOnSubmit={false}
              underlineColorAndroid="transparent"
              style={[styles.itemInput, item.done && styles.done, noOutline]}
            />
            {focusId === item.id && (
              <Pressable accessibilityLabel={t('deleteItem')} onPressIn={() => dropItem(item.id)} onPress={() => dropItem(item.id)} hitSlop={8} style={styles.itemDrop}>
                <Ionicons name="close" size={18} color={colors.inkMuted} />
              </Pressable>
            )}
          </View>
        ))}
        {listFocused && !followed && (
          <Pressable
            onPress={() => {
              const id = blockId();
              placeItem(id, 'start');
              onChange({ ...block, items: [...block.items, { id, text: '', done: false }] });
            }}
          >
            <Text style={[styles.action, { color: theme.primary }]}>{t('addItem')}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  top: { paddingHorizontal: spacing.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  back: { flexDirection: 'row', alignItems: 'center', minHeight: 40 },
  backText: { fontSize: 16, fontWeight: '600', color: colors.text },
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  scroller: { flex: 1 },
  thumb: { position: 'absolute', right: 3, top: 0, width: 3, borderRadius: 2, backgroundColor: 'rgba(26, 5, 56, 0.28)' },
  body: { paddingHorizontal: spacing.lg },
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
  blockRow: { flexDirection: 'row', alignItems: 'flex-start' },
  flex: { flex: 1 },
  raised: { zIndex: 4, overflow: 'visible' },
  textBlock: { flex: 1, overflow: 'visible' },
  divider: { flex: 1, height: 1, backgroundColor: colors.border, marginVertical: 10 },
  spacer: { flex: 1, height: 28 },
  itemDrop: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 22 },
  markerHit: { minWidth: 22, minHeight: 22, alignItems: 'center', justifyContent: 'center' },
  marker: { fontSize: 16, fontWeight: '700', color: colors.textSecondary },
  itemInput: { flex: 1, minHeight: 22, fontSize: 16, lineHeight: 22, paddingVertical: 0, color: colors.ink, includeFontPadding: false },
  hover: { borderTopWidth: 2 },
  lifted: { opacity: 0.35 },
  ghost: { position: 'absolute', left: spacing.lg, right: spacing.lg, backgroundColor: colors.surface, borderRadius: radii.md, borderWidth: 1, borderColor: colors.primary, paddingHorizontal: spacing.md, paddingVertical: 8, zIndex: 5, elevation: 8 },
  ghostText: { fontSize: 16, fontWeight: '700', color: colors.ink },
  done: { color: colors.inkMuted, textDecorationLine: 'line-through' },
  action: { fontSize: 14, fontWeight: '700', paddingVertical: 6 },
  tableWrap: { marginVertical: 12 },
  tableRow: { flexDirection: 'row' },
  cellHost: { position: 'relative' },
  cell: { width: 120, minHeight: 40, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 8, color: colors.ink, backgroundColor: colors.surface },
  headCell: { fontWeight: '800', backgroundColor: colors.primaryMuted },
  cellRemove: { position: 'absolute', top: 2, right: 2, width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  edgeAdd: { width: 32, minHeight: 28, alignItems: 'center', justifyContent: 'center' },
  backdrop: { flex: 1, backgroundColor: 'rgba(26, 8, 48, 0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: radii.xl, borderTopRightRadius: radii.xl, padding: spacing.lg, gap: spacing.sm },
  sheetTitle: { fontSize: 14, fontWeight: '800', color: colors.textSecondary },
  option: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 46 },
  optionText: { flex: 1, fontSize: 16, fontWeight: '700', color: colors.text },
});
