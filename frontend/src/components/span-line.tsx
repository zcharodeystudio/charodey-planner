import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { NoteSpan, NoteTextStyle } from '@/api/client';
import { useLocale } from '@/store/locale-context';
import { useTheme } from '@/store/theme-context';
import { colors } from '@/theme/theme';

const noOutline = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null;
const selectionTint = 'rgba(251, 189, 56, 0.35)';

const MARKS = ['bold', 'italic', 'underline'] as const;
type TextMark = (typeof MARKS)[number];

const MARK_LABEL = {
  bold: { label: 'bold', glyph: 'boldMark' },
  italic: { label: 'italic', glyph: 'italicMark' },
  underline: { label: 'underline', glyph: 'underlineMark' },
} as const;

interface ISpanLineProps {
  spans: NoteSpan[];
  active: boolean;
  idle: boolean;
  heading?: boolean;
  placeholder: string;
  maxLength: number;
  inputRef: RefObject<TextInput | null>;
  onUpdate: (text: string, spans: NoteSpan[]) => void;
  onSplit: (head: NoteSpan[], tail: NoteSpan[]) => void;
  onSubmit: () => void;
  onFocus: () => void;
  onKeyPress: (event: ISpanKeyEvent) => void;
  onSelect: (start: number, end: number) => void;
}

interface ISpanKeyEvent {
  nativeEvent: { key: string };
  preventDefault?: () => void;
}

interface IMarkKeyProps {
  mark: TextMark;
  on: boolean;
  onPress: () => void;
  onHold: () => void;
}

type CharStyle = NoteTextStyle;
type StyledChar = { ch: string; style: CharStyle };

function packStyle(style: CharStyle): CharStyle {
  const next: CharStyle = {};
  if (style.bold) next.bold = true;
  if (style.italic) next.italic = true;
  if (style.underline) next.underline = true;
  if (style.size) next.size = style.size;
  if (style.font) next.font = style.font;
  if (style.color) next.color = style.color;
  if (style.fill) next.fill = style.fill;
  return next;
}

function styleKey(style: CharStyle) {
  return `${style.bold ? 1 : 0}${style.italic ? 1 : 0}${style.underline ? 1 : 0}|${style.size ?? ''}|${style.font ?? ''}|${style.color ?? ''}|${style.fill ?? ''}`;
}

function charsOf(spans: NoteSpan[]): StyledChar[] {
  const chars: StyledChar[] = [];
  for (const span of spans) {
    const style = packStyle(span);
    for (let i = 0; i < span.text.length; i += 1) chars.push({ ch: span.text.charAt(i), style });
  }
  return chars;
}

function groupSpans(chars: StyledChar[]): NoteSpan[] {
  const spans: NoteSpan[] = [];
  for (const item of chars) {
    const last = spans[spans.length - 1];
    if (last && styleKey(last) === styleKey(item.style)) last.text += item.ch;
    else spans.push({ text: item.ch, ...packStyle(item.style) });
  }
  return spans;
}

export function blockSpans(block: { text: string; spans?: NoteSpan[]; style?: NoteTextStyle }): NoteSpan[] {
  if (block.spans?.length) return block.spans.filter((span) => span.text);
  if (!block.text) return [];
  return [{ text: block.text, ...packStyle(block.style ?? {}) }];
}

export function plainSpans(spans: NoteSpan[]) {
  return spans.map((span) => span.text).join('');
}

export function sliceSpans(spans: NoteSpan[], start: number, end: number) {
  return groupSpans(charsOf(spans).slice(start, end));
}

export function mergeSpans(left: NoteSpan[], right: NoteSpan[]) {
  return groupSpans([...charsOf(left), ...charsOf(right)]);
}

export function storedSpans(spans: NoteSpan[]) {
  const marked = spans.some((span) => span.bold || span.italic || span.underline || span.size || span.font || span.color || span.fill);
  return marked ? spans : [];
}

export function clipNoteSpans(spans: NoteSpan[], limit: number) {
  const cut = sliceSpans(spans, 0, limit);
  const kept = storedSpans(cut);
  return { text: plainSpans(cut), spans: kept.length ? kept : undefined };
}

function styleAt(chars: StyledChar[], index: number): CharStyle {
  if (index > 0 && chars[index - 1]) return { ...chars[index - 1].style };
  if (chars[index]) return { ...chars[index].style };
  return {};
}

export function editSpans(spans: NoteSpan[], prev: string, next: string, sel: { start: number; end: number }, pending?: CharStyle | null): NoteSpan[] {
  const chars = charsOf(spans);
  let start = sel.start;
  let removed = sel.end - sel.start;
  let inserted = '';
  const insertedLen = next.length - (prev.length - removed);
  const guess = prev.slice(0, start) + next.slice(start, start + insertedLen) + prev.slice(sel.end);
  if (removed >= 0 && start >= 0 && sel.end <= prev.length && insertedLen >= 0 && guess === next) inserted = next.slice(start, start + insertedLen);
  else {
    start = 0;
    while (start < prev.length && start < next.length && prev.charAt(start) === next.charAt(start)) start += 1;
    let tail = 0;
    while (tail < prev.length - start && tail < next.length - start && prev.charAt(prev.length - 1 - tail) === next.charAt(next.length - 1 - tail)) tail += 1;
    removed = prev.length - start - tail;
    inserted = next.slice(start, next.length - tail);
  }
  const base = pending ? pending : removed > 0 && chars[start] ? { ...chars[start].style } : styleAt(chars, start);
  const style = packStyle(base);
  const created: StyledChar[] = [];
  for (let i = 0; i < inserted.length; i += 1) created.push({ ch: inserted.charAt(i), style });
  chars.splice(start, Math.max(0, removed), ...created);
  return groupSpans(chars);
}

export function toggleSpans(spans: NoteSpan[], start: number, end: number, mark: TextMark) {
  const chars = charsOf(spans);
  const on = chars.slice(start, end).every((item) => item.style[mark]);
  for (let i = start; i < end && i < chars.length; i += 1) {
    const style = { ...chars[i].style };
    if (on) delete style[mark];
    else style[mark] = true;
    chars[i] = { ch: chars[i].ch, style };
  }
  return groupSpans(chars);
}

function markOn(spans: NoteSpan[], start: number, end: number, mark: TextMark) {
  const chars = charsOf(spans).slice(start, end);
  return chars.length > 0 && chars.every((item) => item.style[mark]);
}

function fieldValue(spans: NoteSpan[], start: number, end: number, key: 'size' | 'font' | 'color' | 'fill') {
  const chars = charsOf(spans).slice(start, end);
  if (!chars.length) return '';
  const first = chars[0].style[key] ?? '';
  return chars.every((item) => (item.style[key] ?? '') === first) ? String(first) : '';
}

function writeStyle(style: CharStyle, key: 'size' | 'font' | 'color' | 'fill', value: string): CharStyle {
  const next = { ...style };
  if (!value) {
    delete next[key];
    return next;
  }
  if (key === 'size') next.size = value as NoteTextStyle['size'];
  else if (key === 'font') next.font = value as NoteTextStyle['font'];
  else next[key] = value;
  return next;
}

function withoutBreaks(spans: NoteSpan[]) {
  return groupSpans(charsOf(spans).filter((item) => item.ch !== '\n'));
}

const SIZES = ['12', '14', '16', '18', '20', '22', '24', '28', '32', '36', '48'] as const;
const FONTS = [
  { id: 'sans', family: 'system-ui, "Segoe UI", sans-serif', label: 'fontSans' },
  { id: 'serif', family: 'Georgia, Palatino, serif', label: 'fontSerif' },
  { id: 'times', family: '"Times New Roman", Times, serif', label: 'fontTimes' },
  { id: 'script', family: '"Segoe Script", "Segoe Print", cursive', label: 'fontScript' },
  { id: 'mono', family: '"Courier New", ui-monospace, Menlo, monospace', label: 'fontMono' },
] as const;
const TEXT_COLORS = [
  { value: '', key: 'noColor' },
  { value: '#3A2614', key: 'brown' },
  { value: '#BE185D', key: 'pink' },
  { value: '#DC2626', key: 'red' },
  { value: '#C2410C', key: 'orange' },
  { value: '#15803D', key: 'green' },
  { value: '#1D4ED8', key: 'blue' },
  { value: '#7C3AED', key: 'violet' },
] as const;
const FILL_COLORS = [
  { value: '', key: 'noFill' },
  { value: '#FDE68A', key: 'yellow' },
  { value: '#FBCFE8', key: 'pink' },
  { value: '#BBF7D0', key: 'green' },
  { value: '#BFDBFE', key: 'blue' },
  { value: '#FED7AA', key: 'orange' },
  { value: '#E9D5FF', key: 'violet' },
] as const;

type TextSheet = 'size' | 'font' | 'color' | 'fill';

function pxSize(size: NoteTextStyle['size'] | undefined, heading: boolean) {
  if (size === 's') return 14;
  if (size === 'l') return 22;
  if (size === '12' || size === '14' || size === '16' || size === '18' || size === '20' || size === '22' || size === '24' || size === '28' || size === '32' || size === '36' || size === '48') return Number(size);
  return heading ? 24 : 16;
}

function fontFamily(font: NoteTextStyle['font']) {
  return FONTS.find((item) => item.id === font)?.family ?? '';
}

function faceOf(span: NoteSpan, heading: boolean) {
  const size = pxSize(span.size, heading);
  return {
    size,
    line: Math.round(size * 1.375),
    weight: (heading || span.bold ? '800' : '400') as '400' | '800',
    italic: Boolean(span.italic),
    family: fontFamily(span.font),
  };
}

const placedInputs = new WeakSet<object>();
let heldTail: { text: string; until: number } | null = null;

export function holdTail(text: string) {
  heldTail = { text, until: Date.now() + 500 };
}

export function markPlaced(node: object) {
  placedInputs.add(node);
}

function placeRange(node: TextInput | null, start: number, end: number, focus: boolean) {
  if (!node) return;
  const place = () => {
    const input = node as TextInput & { setSelectionRange?: (start: number, end: number) => void };
    if (Platform.OS === 'web') input.setSelectionRange?.(start, end);
    else if (typeof node.setSelection === 'function') node.setSelection(start, end);
  };
  try {
    if (focus) {
      placedInputs.add(node);
      node.focus();
    }
    place();
  } catch {
    if (focus) node.focus();
  }
}

interface IToolKeyProps {
  label: string;
  accessibilityLabel: string;
  on: boolean;
  onPress: () => void;
  onHold: () => void;
  ink?: string;
  fill?: string;
}

function ToolKey({ label, accessibilityLabel, on, onPress, onHold, ink, fill }: IToolKeyProps) {
  const theme = useTheme();
  return (
    <Pressable accessibilityLabel={accessibilityLabel} onPressIn={onHold} onPress={onPress} hitSlop={6} style={[styles.markKey, on && { borderColor: theme.primary }]}>
      <Text style={[styles.markText, ink && { color: ink }, fill && { backgroundColor: fill }, on && !ink && { color: theme.primary }]}>{label}</Text>
    </Pressable>
  );
}

interface ISwatchProps {
  color: string;
  accessibilityLabel: string;
  on: boolean;
  onPress: () => void;
  onHold: () => void;
}

function Swatch({ color, accessibilityLabel, on, onPress, onHold }: ISwatchProps) {
  const theme = useTheme();
  return (
    <Pressable accessibilityLabel={accessibilityLabel} onPressIn={onHold} onPress={onPress} hitSlop={4} style={[styles.swatch, { backgroundColor: color || colors.surface, borderColor: on ? theme.primary : colors.border }]} />
  );
}

function MarkKey({ mark, on, onPress, onHold }: IMarkKeyProps) {
  const { t } = useLocale();
  const theme = useTheme();
  const copy = MARK_LABEL[mark];
  return (
    <Pressable accessibilityLabel={t(copy.label)} onPressIn={onHold} onPress={onPress} hitSlop={6} style={[styles.markKey, on && { borderColor: theme.primary }]}>
      <Text style={[styles.markText, mark === 'bold' && styles.bold, mark === 'italic' && styles.italic, mark === 'underline' && styles.underline, on && { color: theme.primary }]}>{t(copy.glyph)}</Text>
    </Pressable>
  );
}

export function SpanLine({ spans, active, idle, heading, placeholder, maxLength, inputRef, onUpdate, onSplit, onSubmit, onFocus, onKeyPress, onSelect }: ISpanLineProps) {
  const plain = plainSpans(spans);
  const [focused, setFocused] = useState(false);
  const [sel, setSel] = useState({ start: 0, end: 0 });
  const [sheet, setSheet] = useState<TextSheet | null>(null);
  const spansRef = useRef(spans);
  const plainRef = useRef(plain);
  const selRef = useRef(sel);
  const typing = useRef<NoteTextStyle | null>(null);
  const holding = useRef(false);
  const blurTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const textChanged = useRef(false);
  const maxRef = useRef(maxLength);
  const headingRef = useRef(Boolean(heading));
  const focusRef = useRef(onFocus);
  const updateRef = useRef(onUpdate);
  const splitRef = useRef(onSplit);
  const submitRef = useRef<() => void>(() => undefined);
  const enterSplit = useRef(false);
  const tailPress = useRef(false);
  const touched = useRef(false);
  const activeRef = useRef(active);
  const selectRef = useRef(onSelect);
  const menuRef = useRef<View>(null);
  const hostRef = useRef<View>(null);
  const web = Platform.OS === 'web';
  maxRef.current = maxLength;
  headingRef.current = Boolean(heading);
  activeRef.current = active;
  focusRef.current = onFocus;
  updateRef.current = onUpdate;
  splitRef.current = onSplit;
  selectRef.current = onSelect;
  if (plain === plainRef.current) spansRef.current = spans;

  const { t } = useLocale();
  const line = spans.reduce((max, span) => Math.max(max, faceOf(span, Boolean(heading)).line), heading ? 32 : 22);
  const lineStyle = { lineHeight: line };
  const look = lineLook(spans, Boolean(heading));
  const base = heading ? styles.heading : styles.body;
  const ranged = sel.start !== sel.end;
  const showMenu = focused && ranged;
  const sizeNow = fieldValue(spans, sel.start, sel.end, 'size') || (heading ? '24' : '16');
  const fontNow = fieldValue(spans, sel.start, sel.end, 'font') || 'sans';
  const colorNow = fieldValue(spans, sel.start, sel.end, 'color');
  const fillNow = fieldValue(spans, sel.start, sel.end, 'fill');
  const colorInk = colorNow || undefined;
  const fillInk = fillNow || undefined;

  useLayoutEffect(() => {
    fitField(inputRef.current);
  }, [plain, inputRef]);

  useEffect(() => {
    if (!web) return;
    let node = document.getElementById('span-line-selection');
    if (!node) {
      node = document.createElement('style');
      node.id = 'span-line-selection';
      document.head.appendChild(node);
    }
    node.textContent = 'textarea::selection,textarea::-moz-selection{background:rgba(251,189,56,0.35)}';
  }, [web]);

  useEffect(() => {
    if (active || touched.current) return;
    setFocused(false);
    if (!idle) return;
    const node = inputRef.current;
    if (node && typeof node.isFocused === 'function' && node.isFocused()) node.blur();
  }, [active, idle, inputRef]);

  const remember = (start: number, end: number) => {
    selRef.current = { start, end };
    selectRef.current(start, end);
    if (sel.start !== start || sel.end !== end) setSel({ start, end });
  };
  const publish = (next: NoteSpan[]) => {
    const text = plainSpans(next);
    spansRef.current = next;
    plainRef.current = text;
    updateRef.current(text, next);
  };
  const apply = (mark: TextMark) => {
    const { start, end } = selRef.current;
    if (blurTimer.current) clearTimeout(blurTimer.current);
    setFocused(true);
    if (start === end) {
      const baseStyle = styleAt(charsOf(spansRef.current), start);
      const style = { ...baseStyle };
      if (style[mark]) delete style[mark];
      else style[mark] = true;
      typing.current = style;
      placeRange(inputRef.current, start, end, true);
      return;
    }
    publish(toggleSpans(spansRef.current, start, end, mark));
    requestAnimationFrame(() => placeRange(inputRef.current, start, end, true));
  };
  const paint = (key: 'size' | 'font' | 'color' | 'fill', value: string) => {
    const { start, end } = selRef.current;
    if (blurTimer.current) clearTimeout(blurTimer.current);
    setFocused(true);
    if (start === end) {
      typing.current = writeStyle(styleAt(charsOf(spansRef.current), start), key, value);
      placeRange(inputRef.current, start, end, true);
      return;
    }
    const chars = charsOf(spansRef.current);
    for (let i = start; i < end && i < chars.length; i += 1) chars[i] = { ch: chars[i].ch, style: writeStyle(chars[i].style, key, value) };
    publish(groupSpans(chars));
    requestAnimationFrame(() => placeRange(inputRef.current, start, end, true));
  };
  const applyRef = useRef(apply);
  applyRef.current = apply;

  useEffect(() => {
    if (!web || !focused) return;
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      const mark = key === 'b' ? 'bold' : key === 'i' ? 'italic' : key === 'u' ? 'underline' : null;
      if (!mark) return;
      event.preventDefault();
      applyRef.current(mark);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focused, web]);

  const changeText = (value: string) => {
    if (enterSplit.current) {
      enterSplit.current = false;
      textChanged.current = false;
      return;
    }
    textChanged.current = true;
    const prev = plainRef.current;
    const at = caretNow();
    const next = value.slice(0, maxRef.current);
    if (next === prev) {
      textChanged.current = false;
      return;
    }
    const broke = !headingRef.current && next.includes('\n') && next.length > prev.length;
    const cleaned = broke ? next : next.replace(/\n/g, '');
    if (!broke && cleaned === prev) {
      textChanged.current = false;
      return;
    }
    if (heldTail && Date.now() < heldTail.until && prev === heldTail.text && cleaned.length + 1 === prev.length && prev.startsWith(cleaned) && !tailPress.current) {
      heldTail = null;
      textChanged.current = false;
      const len = prev.length;
      const place = () => {
        const node = inputRef.current;
        if (node && typeof node.setSelection === 'function') node.setSelection(len, len);
      };
      requestAnimationFrame(place);
      return;
    }
    tailPress.current = false;
    if (heldTail) heldTail = null;
    const edited = editSpans(spansRef.current, prev, cleaned, at, typing.current);
    if (broke) {
      const cut = cleaned.indexOf('\n');
      const head = sliceSpans(edited, 0, cut);
      spansRef.current = head;
      plainRef.current = plainSpans(head);
      textChanged.current = false;
      splitRef.current(head, withoutBreaks(sliceSpans(edited, cut + 1, cleaned.length)));
      return;
    }
    publish(edited);
  };
  const caretNow = () => {
    const node = inputRef.current as (TextInput & { selectionStart?: number; selectionEnd?: number }) | null;
    if (node && typeof node.selectionStart === 'number' && typeof node.selectionEnd === 'number') {
      return { start: node.selectionStart, end: node.selectionEnd };
    }
    return selRef.current;
  };
  const submitLine = () => {
    if (headingRef.current) {
      onSubmit();
      return;
    }
    const at = caretNow();
    const prev = plainRef.current;
    const head = sliceSpans(spansRef.current, 0, at.start);
    const tail = withoutBreaks(sliceSpans(spansRef.current, at.end, prev.length));
    spansRef.current = head;
    plainRef.current = plainSpans(head);
    splitRef.current(head, tail);
  };
  submitRef.current = submitLine;
  const onSelection = (start: number, end: number) => {
    const prev = selRef.current;
    const moved = prev.start !== start || prev.end !== end;
    remember(start, end);
    if (moved && !textChanged.current) typing.current = null;
    textChanged.current = false;
  };
  const holdMenu = () => {
    holding.current = true;
    if (blurTimer.current) clearTimeout(blurTimer.current);
    blurTimer.current = null;
    setTimeout(() => {
      holding.current = false;
    }, 400);
  };
  const leaveLine = () => {
    if (holding.current) return;
    const node = inputRef.current;
    if (node && typeof node.isFocused === 'function' && node.isFocused()) return;
    if (activeRef.current && node) {
      requestAnimationFrame(() => {
        if (!activeRef.current) return;
        const field = inputRef.current;
        if (field && typeof field.isFocused === 'function' && field.isFocused()) return;
        field?.focus();
      });
      return;
    }
    touched.current = false;
    setFocused(false);
    if (selRef.current.end > selRef.current.start) remember(selRef.current.start, selRef.current.start);
  };
  const holdLine = () => {
    touched.current = true;
  };
  const enterLine = () => {
    touched.current = true;
    if (blurTimer.current) clearTimeout(blurTimer.current);
    setFocused(true);
    focusRef.current();
  };
  const leaveSoon = () => {
    if (blurTimer.current) clearTimeout(blurTimer.current);
    blurTimer.current = setTimeout(leaveLine, 120);
  };

  useEffect(() => {
    if (sel.start === sel.end) setSheet(null);
  }, [sel.start, sel.end]);

  useEffect(() => {
    if (!web || !ranged) return;
    const down = (event: PointerEvent) => {
      const host = hostRef.current as unknown as HTMLElement | null;
      const menu = menuRef.current as unknown as HTMLElement | null;
      const target = event.target;
      if (target instanceof Node && (host?.contains(target) || menu?.contains(target))) return;
      remember(selRef.current.start, selRef.current.start);
    };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, [ranged, web]);

  return (
    <View style={[styles.root, showMenu && styles.front]}>
      {showMenu && (
        <View ref={menuRef} style={[styles.menu, { top: line + 4, left: 0 }]}>
          <View style={styles.menuRow}>
            {MARKS.map((mark) => (
              <MarkKey key={mark} mark={mark} on={markOn(spans, sel.start, sel.end, mark)} onHold={holdMenu} onPress={() => apply(mark)} />
            ))}
            <ToolKey label={sizeNow} accessibilityLabel={t('size')} on={sheet === 'size'} onHold={holdMenu} onPress={() => setSheet(sheet === 'size' ? null : 'size')} />
            <ToolKey label={t('font')} accessibilityLabel={t('font')} on={sheet === 'font'} onHold={holdMenu} onPress={() => setSheet(sheet === 'font' ? null : 'font')} />
            <ToolKey label={t('textColorMark')} accessibilityLabel={t('textColor')} ink={colorInk} on={sheet === 'color'} onHold={holdMenu} onPress={() => setSheet(sheet === 'color' ? null : 'color')} />
            <ToolKey label={t('fillMark')} accessibilityLabel={t('fill')} fill={fillInk} on={sheet === 'fill'} onHold={holdMenu} onPress={() => setSheet(sheet === 'fill' ? null : 'fill')} />
          </View>
          {sheet === 'size' && (
            <View style={styles.sheet}>
              {SIZES.map((size) => (
                <ToolKey key={size} label={size} accessibilityLabel={t('sizeOf').replace('{size}', size)} on={sizeNow === size} onHold={holdMenu} onPress={() => paint('size', size === (heading ? '24' : '16') ? '' : size)} />
              ))}
            </View>
          )}
          {sheet === 'font' && (
            <View style={styles.sheet}>
              {FONTS.map((item) => (
                <ToolKey key={item.id} label={t(item.label)} accessibilityLabel={t(item.label)} on={fontNow === item.id} onHold={holdMenu} onPress={() => paint('font', item.id === 'sans' ? '' : item.id)} />
              ))}
            </View>
          )}
          {sheet === 'color' && (
            <View style={styles.sheet}>
              {TEXT_COLORS.map((item) => (
                <Swatch key={item.key} color={item.value} accessibilityLabel={t(item.key)} on={colorNow === item.value} onHold={holdMenu} onPress={() => paint('color', item.value)} />
              ))}
            </View>
          )}
          {sheet === 'fill' && (
            <View style={styles.sheet}>
              {FILL_COLORS.map((item) => (
                <Swatch key={item.key} color={item.value} accessibilityLabel={t(item.key)} on={fillNow === item.value} onHold={holdMenu} onPress={() => paint('fill', item.value)} />
              ))}
            </View>
          )}
        </View>
      )}
      <View ref={hostRef} style={[styles.host, heading ? styles.hostHeading : styles.hostBody]}>
        <TextInput
          ref={inputRef}
          value={plain}
          {...(web ? { numberOfLines: 1 } : {})}
          onChangeText={changeText}
          onSelectionChange={(event) => onSelection(event.nativeEvent.selection.start, event.nativeEvent.selection.end)}
          onKeyPress={(event) => {
            if (event.nativeEvent.key === 'Backspace') tailPress.current = true;
            if (web && event.nativeEvent.key === 'Enter') {
              event.preventDefault?.();
              enterSplit.current = true;
              submitRef.current();
              requestAnimationFrame(() => {
                enterSplit.current = false;
              });
              return;
            }
            onKeyPress(event);
          }}
          onPressIn={holdLine}
          onFocus={enterLine}
          onBlur={leaveSoon}
          onSubmitEditing={submitLine}
          submitBehavior="submit"
          placeholder={placeholder}
          placeholderTextColor={colors.inkMuted}
          maxLength={maxLength}
          autoCapitalize="none"
          autoCorrect={false}
          multiline={!heading}
          scrollEnabled={false}
          blurOnSubmit={false}
          cursorColor={colors.ink}
          selectionColor={selectionTint}
          underlineColorAndroid="transparent"
          style={[base, lineStyle, look, styles.field, web && styles.clip, noOutline]}
        />
      </View>
    </View>
  );
}

function lineLook(spans: NoteSpan[], heading: boolean) {
  const first = spans[0];
  if (!first || spans.length !== 1) return null;
  const face = faceOf(first, heading);
  return {
    fontSize: face.size,
    lineHeight: face.line,
    fontWeight: face.weight,
    fontStyle: face.italic ? 'italic' as const : 'normal' as const,
    ...(face.family ? { fontFamily: face.family } : {}),
    ...(first.color ? { color: first.color } : {}),
    ...(first.underline ? { textDecorationLine: 'underline' as const } : {}),
  };
}

function fitField(node: TextInput | null) {
  if (Platform.OS !== 'web' || !node) return;
  const field = node as HTMLTextAreaElement;
  const next = field.scrollHeight;
  if (!next || field.clientHeight === next) return;
  field.style.height = `${next}px`;
}

const styles = StyleSheet.create({
  root: { flex: 1, position: 'relative', overflow: 'visible' },
  front: { zIndex: 5, overflow: 'visible' },
  host: { flex: 1, position: 'relative', justifyContent: 'center', overflow: 'visible' },
  hostBody: { minHeight: 22 },
  hostHeading: { minHeight: 32 },
  body: { fontSize: 16, lineHeight: 22, color: colors.ink, includeFontPadding: false },
  heading: { fontSize: 24, lineHeight: 32, fontWeight: '800', color: colors.ink, includeFontPadding: false },
  bold: { fontWeight: '800' },
  italic: { fontStyle: 'italic' },
  underline: { textDecorationLine: 'underline' },
  field: { paddingVertical: 0, paddingHorizontal: 0, margin: 0, backgroundColor: 'transparent', borderWidth: 0 },
  clip: { overflow: 'hidden' },
  menu: { position: 'absolute', backgroundColor: colors.surface, borderRadius: 8, borderWidth: 1, borderColor: colors.border, padding: 2, zIndex: 6 },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  sheet: { flexDirection: 'row', flexWrap: 'wrap', maxWidth: 248, gap: 4, padding: 4 },
  markKey: { minWidth: 28, minHeight: 28, alignItems: 'center', justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: 'transparent', paddingHorizontal: 4 },
  markText: { fontSize: 15, color: colors.ink },
  swatch: { width: 22, height: 22, borderRadius: 11, borderWidth: 1 },
});
