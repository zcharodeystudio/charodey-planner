import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-reanimated';
import type { NoteSpan, NoteTextStyle } from '@/api/client';
import { useLocale } from '@/store/locale-context';
import { useTheme } from '@/store/theme-context';
import { colors } from '@/theme/theme';

const noOutline = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null;
const webGone = Platform.OS === 'web' ? ({ opacity: 0 } as object) : null;

const MARKS = ['bold', 'italic', 'underline'] as const;
type TextMark = (typeof MARKS)[number];

const MARK_LABEL = {
  bold: { label: 'bold', glyph: 'boldMark' },
  italic: { label: 'italic', glyph: 'italicMark' },
  underline: { label: 'underline', glyph: 'underlineMark' },
} as const;

interface ISpanLineProps {
  spans: NoteSpan[];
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

interface ICaretPoint {
  index: number;
  x: number;
  y: number;
  h: number;
}

interface ISpanBox {
  x: number;
  y: number;
  w: number;
  h: number;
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

const measured = new Map<string, number>();
const wanted = new Map<string, { text: string; size: number; weight: '400' | '800'; italic: boolean; family: string }>();

function widthKey(text: string, size: number, weight: string, italic: boolean, family: string) {
  return `${size}|${weight}|${italic ? 1 : 0}|${family}|${text}`;
}

function requestWidth(text: string, size: number, weight: '400' | '800', italic: boolean, family: string) {
  const key = widthKey(text, size, weight, italic, family);
  const known = measured.get(key);
  if (known) return known;
  wanted.set(key, { text, size, weight, italic, family });
  return 0;
}

function glyphWidth(ch: string, size: number, weight: '400' | '800', italic: boolean, family: string) {
  if (ch === '\n') return 0;
  if (ch === ' ') {
    const pair = requestWidth('n n', size, weight, italic, family);
    const one = requestWidth('n', size, weight, italic, family);
    if (!pair || !one) return size * 0.33;
    return Math.max(size * 0.2, pair - one * 2);
  }
  const width = requestWidth(ch, size, weight, italic, family);
  return width || size * 0.55;
}

function caretPoints(spans: NoteSpan[], width: number, heading: boolean): ICaretPoint[] {
  const glyphs: { w: number; space: boolean; line: number }[] = [];
  for (const span of spans) {
    const face = faceOf(span, heading);
    for (let i = 0; i < span.text.length; i += 1) {
      const ch = span.text.charAt(i);
      glyphs.push({ w: glyphWidth(ch, face.size, face.weight, face.italic, face.family), space: ch === ' ', line: face.line });
    }
  }
  const lineH = glyphs.reduce((max, glyph) => Math.max(max, glyph.line), heading ? 32 : 22);
  const points: ICaretPoint[] = [{ index: 0, x: 0, y: 0, h: lineH }];
  let x = 0;
  let y = 0;
  let i = 0;
  while (i < glyphs.length) {
    let j = i;
    while (j < glyphs.length && !glyphs[j].space) j += 1;
    let wordW = 0;
    for (let k = i; k < j; k += 1) wordW += glyphs[k].w;
    if (width > 0 && x > 0 && wordW > 0 && x + wordW > width) {
      x = 0;
      y += lineH;
    }
    for (let k = i; k < j; k += 1) {
      x += glyphs[k].w;
      points.push({ index: k + 1, x, y, h: glyphs[k].line });
    }
    i = j;
    while (i < glyphs.length && glyphs[i].space) {
      if (width > 0 && x > 0 && x + glyphs[i].w > width) {
        x = 0;
        y += lineH;
      }
      x += glyphs[i].w;
      i += 1;
      points.push({ index: i, x, y, h: glyphs[i - 1].line });
    }
  }
  return points;
}

function rectsBetween(points: ICaretPoint[], start: number, end: number): ISpanBox[] {
  const rows = new Map<number, { y: number; left: number; right: number; h: number }>();
  for (const point of points) {
    if (point.index < start || point.index > end) continue;
    const row = rows.get(point.y);
    if (!row) rows.set(point.y, { y: point.y, left: point.x, right: point.x, h: point.h });
    else {
      row.left = Math.min(row.left, point.x);
      row.right = Math.max(row.right, point.x);
    }
  }
  const boxes: ISpanBox[] = [];
  for (const row of rows.values()) {
    if (row.right <= row.left) continue;
    boxes.push({ x: row.left, y: row.y, w: row.right - row.left, h: row.h });
  }
  return boxes;
}

function pointBox(points: ICaretPoint[], index: number): ISpanBox | null {
  const point = points.find((item) => item.index === index) ?? points[points.length - 1];
  if (!point) return null;
  return { x: point.x, y: point.y, w: 2, h: point.h };
}

function textPoint(root: HTMLElement, index: number) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let left = index;
  let last: globalThis.Text | undefined;
  let node = walker.nextNode();
  while (node) {
    const text = node as globalThis.Text;
    const len = text.textContent?.length ?? 0;
    if (left <= len) return { node: text, offset: left };
    left -= len;
    last = text;
    node = walker.nextNode();
  }
  if (last) return { node: last, offset: last.textContent?.length ?? 0 };
  return null;
}

function domCaretRect(root: HTMLElement, index: number) {
  const at = textPoint(root, index);
  if (!at) return null;
  const range = document.createRange();
  try {
    range.setStart(at.node, at.offset);
    range.collapse(true);
  } catch {
    return null;
  }
  const rect = range.getClientRects()[0];
  if (rect && (rect.height || rect.width)) return rect;
  if (index <= 0) return null;
  const prev = textPoint(root, index - 1);
  if (!prev) return null;
  const back = document.createRange();
  try {
    back.setStart(prev.node, prev.offset);
    back.setEnd(at.node, at.offset);
  } catch {
    return null;
  }
  const box = back.getBoundingClientRect();
  if (!box.height && !box.width) return null;
  return { left: box.right, top: box.top, height: box.height, width: 0 };
}

function domSelectionBoxes(root: HTMLElement, host: HTMLElement, start: number, end: number): ISpanBox[] {
  if (start === end) return [];
  const from = textPoint(root, start);
  const to = textPoint(root, end);
  if (!from || !to) return [];
  const range = document.createRange();
  try {
    range.setStart(from.node, from.offset);
    range.setEnd(to.node, to.offset);
  } catch {
    return [];
  }
  const hostBox = host.getBoundingClientRect();
  const boxes: ISpanBox[] = [];
  for (const rect of range.getClientRects()) {
    if (rect.width < 1 || rect.height < 1) continue;
    boxes.push({ x: rect.left - hostBox.left, y: rect.top - hostBox.top, w: rect.width, h: rect.height });
  }
  return boxes;
}

function domPoints(textNode: HTMLElement, host: HTMLElement, length: number): ICaretPoint[] {
  const hostBox = host.getBoundingClientRect();
  const lineH = 22;
  const points: ICaretPoint[] = [];
  for (let i = 0; i <= length; i += 1) {
    const rect = domCaretRect(textNode, i);
    if (!rect) continue;
    points.push({ index: i, x: rect.left - hostBox.left, y: rect.top - hostBox.top, h: rect.height || lineH });
  }
  if (!points.length) points.push({ index: 0, x: 0, y: 0, h: lineH });
  return points;
}

function nearest(points: ICaretPoint[], x: number, y: number) {
  let best = 0;
  let bestDist = Infinity;
  for (const point of points) {
    const dist = Math.abs(x - point.x) + Math.abs(y - (point.y + point.h / 2)) * 3;
    if (dist < bestDist) {
      bestDist = dist;
      best = point.index;
    }
  }
  return best;
}

function placeRange(node: TextInput | null, start: number, end: number, focus: boolean) {
  if (!node) return;
  try {
    if (focus) node.focus();
    if (typeof node.setNativeProps === 'function') node.setNativeProps({ selection: { start, end } });
    else (node as TextInput & { setSelectionRange?: (start: number, end: number) => void }).setSelectionRange?.(start, end);
  } catch {
    if (focus) node.focus();
  }
}

interface IProbeTextProps {
  jobKey: string;
  text: string;
  size: number;
  weight: '400' | '800';
  italic: boolean;
  family: string;
  onWidth: (key: string, width: number) => void;
}

function ProbeText({ jobKey, text, size, weight, italic, family, onWidth }: IProbeTextProps) {
  const style = { fontSize: size, fontWeight: weight, fontStyle: italic ? ('italic' as const) : ('normal' as const), ...(family ? { fontFamily: family } : {}), includeFontPadding: false };
  function measure(width: number) {
    onWidth(jobKey, width);
  }
  return (
    <Text onLayout={(event) => measure(event.nativeEvent.layout.width)} style={style}>
      {text}
    </Text>
  );
}

function WidthProbes({ tick, onWidth }: { tick: number; onWidth: (key: string, width: number) => void }) {
  void tick;
  const jobs = [...wanted.entries()];
  if (!jobs.length) return null;
  return (
    <View pointerEvents="none" style={styles.probe}>
      {jobs.map(([key, job]) => (
        <ProbeText key={key} jobKey={key} text={job.text} size={job.size} weight={job.weight} italic={job.italic} family={job.family} onWidth={onWidth} />
      ))}
    </View>
  );
}

interface ISpanTextProps {
  span: NoteSpan;
  heading?: boolean;
  line: number;
}

function SpanText({ span, heading, line }: ISpanTextProps) {
  const face = faceOf(span, Boolean(heading));
  const look = {
    fontSize: face.size,
    lineHeight: line,
    fontWeight: face.weight,
    fontStyle: face.italic ? 'italic' as const : 'normal' as const,
    ...(face.family ? { fontFamily: face.family } : {}),
    ...(span.color ? { color: span.color } : {}),
    ...(span.underline ? { textDecorationLine: 'underline' as const } : {}),
  };
  return <Text style={look}>{span.text}</Text>;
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

export function SpanLine({ spans, heading, placeholder, maxLength, inputRef, onUpdate, onSplit, onSubmit, onFocus, onKeyPress, onSelect }: ISpanLineProps) {
  const plain = plainSpans(spans);
  const [focused, setFocused] = useState(false);
  const [sel, setSel] = useState({ start: 0, end: 0 });
  const [blink, setBlink] = useState(true);
  const [lineWidth, setLineWidth] = useState(0);
  const [tick, setTick] = useState(0);
  const [webPaint, setWebPaint] = useState<{ caret: ISpanBox | null; boxes: ISpanBox[] }>({ caret: null, boxes: [] });
  const [sheet, setSheet] = useState<TextSheet | null>(null);
  const { t } = useLocale();
  const hostRef = useRef<View>(null);
  const textRef = useRef<Text>(null);
  const pointsRef = useRef<ICaretPoint[]>([]);
  const selRef = useRef(sel);
  const spansRef = useRef(spans);
  const plainRef = useRef(plain);
  const typing = useRef<CharStyle | null>(null);
  const textChanged = useRef(false);
  const epoch = useRef(0);
  const blurTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const anchor = useRef(0);
  const dragged = useRef(false);
  const selecting = useRef(false);
  const holding = useRef(false);
  const keyNav = useRef(false);
  const menuRef = useRef<View>(null);
  const updateRef = useRef(onUpdate);
  const splitRef = useRef(onSplit);
  const focusRef = useRef(onFocus);
  const selectRef = useRef(onSelect);
  const maxRef = useRef(maxLength);
  const headingRef = useRef(Boolean(heading));
  spansRef.current = spans;
  plainRef.current = plain;
  updateRef.current = onUpdate;
  splitRef.current = onSplit;
  focusRef.current = onFocus;
  selectRef.current = onSelect;
  maxRef.current = maxLength;
  headingRef.current = Boolean(heading);
  selRef.current = sel;

  const nativePoints = Platform.OS === 'web' ? null : caretPoints(spans, lineWidth, Boolean(heading));
  if (nativePoints) pointsRef.current = nativePoints;

  const paintBoxes = (points: ICaretPoint[], start: number, end: number) => {
    if (start === end) setWebPaint({ caret: pointBox(points, start), boxes: [] });
    else setWebPaint({ caret: null, boxes: rectsBetween(points, start, end) });
  };

  useLayoutEffect(() => {
    if (Platform.OS !== 'web') return;
    const host = hostRef.current as unknown as HTMLElement | null;
    const text = textRef.current as unknown as HTMLElement | null;
    if (!host || !text || !plain) {
      const empty = [{ index: 0, x: 0, y: 0, h: heading ? 32 : 22 }];
      pointsRef.current = empty;
      paintBoxes(empty, sel.start, sel.end);
      return;
    }
    const points = domPoints(text, host, plain.length);
    pointsRef.current = points;
    if (sel.start === sel.end) setWebPaint({ caret: pointBox(points, sel.start), boxes: [] });
    else setWebPaint({ caret: null, boxes: domSelectionBoxes(text, host, sel.start, sel.end) });
    if (pendingCaret.current >= 0) {
      const caretAt = pendingCaret.current;
      pendingCaret.current = -1;
      placeRange(inputRef.current, caretAt, caretAt, false);
    }
  }, [plain, spans, sel, heading]);

  useEffect(() => {
    if (!focused || sel.start !== sel.end) return;
    setBlink(true);
    const timer = setInterval(() => setBlink((value) => !value), 530);
    return () => clearInterval(timer);
  }, [focused, sel.start, sel.end]);

  const remember = (start: number, end: number) => {
    selRef.current = { start, end };
    selectRef.current(start, end);
    if (sel.start !== start || sel.end !== end) setSel({ start, end });
  };

  const publish = (next: NoteSpan[]) => {
    updateRef.current(plainSpans(next), storedSpans(next));
  };

  const apply = (mark: TextMark) => {
    const { start, end } = selRef.current;
    if (blurTimer.current) clearTimeout(blurTimer.current);
    setFocused(true);
    if (start === end) {
      const base = styleAt(charsOf(spansRef.current), start);
      const style = { ...base };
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
    if (Platform.OS !== 'web' || !focused) return;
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
  }, [focused]);

  const pendingCaret = useRef(-1);
  const changeText = (value: string) => {
    textChanged.current = true;
    const prev = plainRef.current;
    const at = selRef.current;
    const next = value.slice(0, maxRef.current);
    const edited = editSpans(spansRef.current, prev, next, at, typing.current);
    if (!headingRef.current && next.includes('\n')) {
      const cut = next.indexOf('\n');
      splitRef.current(sliceSpans(edited, 0, cut), withoutBreaks(sliceSpans(edited, cut + 1, next.length)));
      return;
    }
    const removed = at.end - at.start;
    const insertedLen = next.length - (prev.length - removed);
    const guess = prev.slice(0, at.start) + next.slice(at.start, at.start + insertedLen) + prev.slice(at.end);
    const caretAt = removed >= 0 && at.end <= prev.length && insertedLen >= 0 && guess === next ? at.start + insertedLen : next.length;
    pendingCaret.current = caretAt;
    remember(caretAt, caretAt);
    publish(edited);
  };

  const onSelection = (start: number, end: number) => {
    const owned = selRef.current.end > selRef.current.start;
    if (owned && start === end && !keyNav.current) return;
    keyNav.current = false;
    const mark = epoch.current + 1;
    epoch.current = mark;
    remember(start, end);
    queueMicrotask(() => {
      if (epoch.current !== mark) return;
      if (!textChanged.current) typing.current = null;
      textChanged.current = false;
    });
  };

  const placeAt = (index: number) => {
    selecting.current = true;
    anchor.current = index;
    if (blurTimer.current) clearTimeout(blurTimer.current);
    setFocused(true);
    focusRef.current();
    remember(index, index);
    placeRange(inputRef.current, index, index, true);
  };
  const beginAt = (x: number, y: number) => {
    if (dragged.current) {
      dragged.current = false;
      return;
    }
    placeAt(nearest(pointsRef.current, x, y));
  };
  const moveAt = (x: number, y: number) => {
    dragged.current = true;
    selecting.current = true;
    const index = nearest(pointsRef.current, x, y);
    const start = Math.min(anchor.current, index);
    const end = Math.max(anchor.current, index);
    remember(start, end);
    placeRange(inputRef.current, start, end, false);
  };
  const endDrag = () => {
    setTimeout(() => {
      dragged.current = false;
    }, 80);
    setTimeout(() => {
      selecting.current = false;
    }, 500);
  };
  const beginRef = useRef(beginAt);
  const moveRef = useRef(moveAt);
  const endRef = useRef(endDrag);
  beginRef.current = beginAt;
  moveRef.current = moveAt;
  endRef.current = endDrag;
  const onBegin = useCallback((x: number, y: number) => {
    dragged.current = false;
    beginRef.current(x, y);
  }, []);
  const onTap = useCallback((x: number, y: number) => beginRef.current(x, y), []);
  const onMove = useCallback((x: number, y: number) => moveRef.current(x, y), []);
  const onEnd = useCallback(() => endRef.current(), []);
  const gesture = useMemo(() => {
    const pan = Gesture.Pan().minDistance(4).onBegin((event) => { runOnJS(onBegin)(event.x, event.y); }).onUpdate((event) => { runOnJS(onMove)(event.x, event.y); }).onFinalize(() => { runOnJS(onEnd)(); });
    const tap = Gesture.Tap().onEnd((event) => { runOnJS(onTap)(event.x, event.y); });
    return Gesture.Exclusive(pan, tap);
  }, [onBegin, onEnd, onMove, onTap]);

  const onWidth = useCallback((key: string, width: number) => {
    const next = width > 0 ? width : 1;
    if (measured.get(key) === next) return;
    measured.set(key, next);
    wanted.delete(key);
    setTick((value) => value + 1);
  }, []);

  const rangeBoxes = Platform.OS === 'web' ? webPaint.boxes : sel.start === sel.end ? [] : rectsBetween(nativePoints ?? [], sel.start, sel.end);
  const caret = sel.start === sel.end ? (Platform.OS === 'web' ? webPaint.caret : pointBox(nativePoints ?? [], sel.start)) : null;
  const spot = rangeBoxes[0];
  const menuLift = sheet ? 120 : 34;
  const menuTop = spot && spot.y >= menuLift + 4 ? spot.y - menuLift : (spot?.y ?? 0) + (spot?.h ?? (heading ? 32 : 22)) + 4;
  const menuLeft = Math.max(0, Math.min(spot?.x ?? 0, Math.max(0, lineWidth - 280)));
  const ranged = sel.start !== sel.end;
  const showMenu = ranged && Boolean(spot);
  const base = heading ? styles.heading : styles.body;
  const line = spans.reduce((max, span) => Math.max(max, faceOf(span, Boolean(heading)).line), heading ? 32 : 22);
  const lineStyle = { lineHeight: line };
  const holdMenu = () => {
    holding.current = true;
    if (blurTimer.current) clearTimeout(blurTimer.current);
    blurTimer.current = null;
    setTimeout(() => {
      holding.current = false;
    }, 400);
  };
  const leaveLine = () => {
    if (selecting.current || holding.current) return;
    setFocused(false);
    if (selRef.current.end > selRef.current.start) remember(selRef.current.start, selRef.current.start);
  };

  useEffect(() => {
    if (Platform.OS !== 'web' || document.getElementById('span-line-selection')) return;
    const node = document.createElement('style');
    node.id = 'span-line-selection';
    node.textContent = 'textarea::selection,textarea::-moz-selection{background:transparent;color:transparent}';
    document.head.appendChild(node);
  }, []);

  useEffect(() => {
    if (sel.start === sel.end) setSheet(null);
  }, [sel.start, sel.end]);

  useEffect(() => {
    if (Platform.OS !== 'web' || !ranged) return;
    const down = (event: PointerEvent) => {
      const host = hostRef.current as unknown as HTMLElement | null;
      const menu = menuRef.current as unknown as HTMLElement | null;
      const target = event.target;
      if (target instanceof Node && (host?.contains(target) || menu?.contains(target))) return;
      remember(selRef.current.start, selRef.current.start);
    };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, [ranged]);

  return (
    <View style={[styles.root, showMenu && styles.front]}>
      {showMenu && spot && (
        <View ref={menuRef} style={[styles.menu, { top: menuTop, left: menuLeft }]}>
          <View style={styles.menuRow}>
            {MARKS.map((mark) => (
              <MarkKey key={mark} mark={mark} on={markOn(spans, sel.start, sel.end, mark)} onHold={holdMenu} onPress={() => apply(mark)} />
            ))}
            <ToolKey label={fieldValue(spans, sel.start, sel.end, 'size') || (heading ? '24' : '16')} accessibilityLabel={t('size')} on={sheet === 'size'} onHold={holdMenu} onPress={() => setSheet(sheet === 'size' ? null : 'size')} />
            <ToolKey label={t('font')} accessibilityLabel={t('font')} on={sheet === 'font'} onHold={holdMenu} onPress={() => setSheet(sheet === 'font' ? null : 'font')} />
            <ToolKey label={t('textColorMark')} accessibilityLabel={t('textColor')} ink={fieldValue(spans, sel.start, sel.end, 'color') || undefined} on={sheet === 'color'} onHold={holdMenu} onPress={() => setSheet(sheet === 'color' ? null : 'color')} />
            <ToolKey label={t('fillMark')} accessibilityLabel={t('fill')} fill={fieldValue(spans, sel.start, sel.end, 'fill') || undefined} on={sheet === 'fill'} onHold={holdMenu} onPress={() => setSheet(sheet === 'fill' ? null : 'fill')} />
          </View>
          {sheet === 'size' && (
            <View style={styles.sheet}>
              {SIZES.map((size) => (
                <ToolKey key={size} label={size} accessibilityLabel={t('sizeOf').replace('{size}', size)} on={(fieldValue(spans, sel.start, sel.end, 'size') || (heading ? '24' : '16')) === size} onHold={holdMenu} onPress={() => paint('size', size === (heading ? '24' : '16') ? '' : size)} />
              ))}
            </View>
          )}
          {sheet === 'font' && (
            <View style={styles.sheet}>
              {FONTS.map((item) => (
                <ToolKey key={item.id} label={t(item.label)} accessibilityLabel={t(item.label)} on={(fieldValue(spans, sel.start, sel.end, 'font') || 'sans') === item.id} onHold={holdMenu} onPress={() => paint('font', item.id === 'sans' ? '' : item.id)} />
              ))}
            </View>
          )}
          {sheet === 'color' && (
            <View style={styles.sheet}>
              {TEXT_COLORS.map((item) => (
                <Swatch key={item.key} color={item.value} accessibilityLabel={t(item.key)} on={fieldValue(spans, sel.start, sel.end, 'color') === item.value} onHold={holdMenu} onPress={() => paint('color', item.value)} />
              ))}
            </View>
          )}
          {sheet === 'fill' && (
            <View style={styles.sheet}>
              {FILL_COLORS.map((item) => (
                <Swatch key={item.key} color={item.value} accessibilityLabel={t(item.key)} on={fieldValue(spans, sel.start, sel.end, 'fill') === item.value} onHold={holdMenu} onPress={() => paint('fill', item.value)} />
              ))}
            </View>
          )}
        </View>
      )}
      <GestureDetector gesture={gesture}>
        <View ref={hostRef} collapsable={false} onLayout={(event) => setLineWidth(event.nativeEvent.layout.width)} style={[styles.host, heading ? styles.hostHeading : styles.hostBody]}>
          <TextInput
            ref={inputRef}
            value={plain}
            onChangeText={changeText}
            onSelectionChange={(event) => onSelection(event.nativeEvent.selection.start, event.nativeEvent.selection.end)}
            onKeyPress={(event) => {
              const key = event.nativeEvent.key;
              if (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'ArrowUp' || key === 'ArrowDown' || key === 'Home' || key === 'End') keyNav.current = true;
              onKeyPress(event);
            }}
            onSubmitEditing={() => { if (heading) onSubmit(); }}
            onFocus={() => {
              if (blurTimer.current) clearTimeout(blurTimer.current);
              blurTimer.current = null;
              setFocused(true);
              onFocus();
            }}
            onBlur={() => {
              blurTimer.current = setTimeout(leaveLine, 200);
            }}
            placeholder={placeholder}
            placeholderTextColor="transparent"
            maxLength={maxLength}
            multiline={!heading}
            numberOfLines={1}
            scrollEnabled={false}
            blurOnSubmit={false}
            pointerEvents="none"
            caretHidden
            selectionColor="transparent"
            spellCheck={false}
            underlineColorAndroid="transparent"
            accessibilityLabel={placeholder}
            style={[base, styles.input, styles.hidden, noOutline, webGone]}
          />
          {rangeBoxes.map((box, index) => (
            <View key={`${box.x}-${box.y}-${index}`} pointerEvents="none" style={[styles.range, { left: box.x, top: box.y, width: box.w, height: box.h }]} />
          ))}
          {plain ? (
            <Text ref={textRef} selectable={false} pointerEvents="none" style={[base, lineStyle]}>
              {spans.map((span, index) => (
                <SpanText key={`${index}-${span.text.slice(0, 8)}`} span={span} heading={heading} line={line} />
              ))}
            </Text>
          ) : (
            <Text pointerEvents="none" style={[base, styles.placeholder]}>{placeholder}</Text>
          )}
          {focused && blink && caret && <View pointerEvents="none" style={[styles.caret, { left: caret.x, top: caret.y, height: caret.h }]} />}
          {Platform.OS !== 'web' && <WidthProbes tick={tick} onWidth={onWidth} />}
        </View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, position: 'relative', overflow: 'visible' },
  front: { zIndex: 5, overflow: 'visible' },
  host: { flex: 1, position: 'relative', justifyContent: 'center', overflow: 'visible' },
  hostBody: { minHeight: 22 },
  hostHeading: { minHeight: 32 },
  body: { fontSize: 16, lineHeight: 22, color: colors.ink, includeFontPadding: false },
  heading: { fontSize: 24, lineHeight: 32, fontWeight: '800', color: colors.ink, includeFontPadding: false },
  placeholder: { color: colors.inkMuted },
  bold: { fontWeight: '800' },
  italic: { fontStyle: 'italic' },
  underline: { textDecorationLine: 'underline' },
  input: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, paddingVertical: 0, paddingHorizontal: 0, backgroundColor: 'transparent', borderWidth: 0 },
  hidden: { color: 'transparent' },
  range: { position: 'absolute', backgroundColor: 'rgba(232, 180, 35, 0.35)' },
  caret: { position: 'absolute', width: 2, backgroundColor: colors.ink },
  menu: { position: 'absolute', backgroundColor: colors.surface, borderRadius: 8, borderWidth: 1, borderColor: colors.border, padding: 2, zIndex: 6 },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  sheet: { flexDirection: 'row', flexWrap: 'wrap', maxWidth: 248, gap: 4, padding: 4 },
  markKey: { minWidth: 28, minHeight: 28, alignItems: 'center', justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: 'transparent', paddingHorizontal: 4 },
  markText: { fontSize: 15, color: colors.ink },
  swatch: { width: 22, height: 22, borderRadius: 11, borderWidth: 1 },
  probe: { position: 'absolute', left: -4000, top: 0 },
});
