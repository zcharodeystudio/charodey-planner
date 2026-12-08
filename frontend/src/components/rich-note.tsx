import { createElement, useCallback, useEffect, useRef, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import type { NoteSpan, NoteTextStyle } from '@/api/client';
import { t, type CopyKey } from '@/lib/i18n';
import { richEditorScript } from '@/lib/rich-editor-script';
import { useLocale } from '@/store/locale-context';
import { useTheme } from '@/store/theme-context';
import { ColorWheel } from '@/components/color-wheel';
import { colors, spacing } from '@/theme/theme';

type StyleCommand = { toggle?: 'bold' | 'italic' | 'underline'; size?: NoteTextStyle['size']; font?: NoteTextStyle['font']; color?: string; fill?: string };

interface IRichNoteProps {
  spans: NoteSpan[];
  onChange: (spans: NoteSpan[]) => void;
  onRemove?: () => void;
  focused?: boolean;
  focusTick?: number;
}

const TEXT_COLORS: { value: string; key: CopyKey }[] = [
  { value: '', key: 'noColor' },
  { value: '#3A2614', key: 'brown' },
  { value: '#BE185D', key: 'pink' },
  { value: '#DC2626', key: 'red' },
  { value: '#C2410C', key: 'orange' },
  { value: '#15803D', key: 'green' },
  { value: '#1D4ED8', key: 'blue' },
  { value: '#7C3AED', key: 'violet' },
];
const FILL_COLORS: { value: string; key: CopyKey }[] = [
  { value: '', key: 'noFill' },
  { value: '#FDE68A', key: 'yellow' },
  { value: '#FBCFE8', key: 'pink' },
  { value: '#BBF7D0', key: 'green' },
  { value: '#BFDBFE', key: 'blue' },
  { value: '#FED7AA', key: 'orange' },
  { value: '#E9D5FF', key: 'violet' },
];

function colorName(value: string, fill: boolean) {
  const found = (fill ? FILL_COLORS : TEXT_COLORS).find((item) => item.value.toUpperCase() === value.toUpperCase());
  return found ? t(found.key) : value.toUpperCase();
}

type EditorApi = {
  init: (spans: NoteSpan[]) => void;
  command: (style: StyleCommand) => void;
  focus: () => void;
};

type EditorMessage =
  | { type: 'change'; spans: NoteSpan[]; text: string }
  | { type: 'caret'; style: NoteTextStyle }
  | { type: 'height'; height: number }
  | { type: 'remove' };

const editorCss = `
  .rich-editor, #editor {
    width: 100%;
    box-sizing: border-box;
    min-height: 22px;
    outline: none;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    color: #3A2614;
    font-size: 16px;
    line-height: 22px;
    padding: 0;
    font-family: sans-serif;
    background: transparent;
  }
  .rich-editor[data-empty="1"]:before, #editor[data-empty="1"]:before {
    content: "";
  }
`;

function editorHtml() {
  return `<!DOCTYPE html><html><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
<style>html,body{margin:0;background:transparent;}${editorCss}</style></head><body>
<div id="editor"></div>
<script>
${richEditorScript}
var api = mountRichEditor(document.getElementById('editor'), function (message) {
  window.ReactNativeWebView.postMessage(JSON.stringify(message));
});
window.richInit = function (raw) { api.init(JSON.parse(raw)); };
window.richCommand = function (raw) { api.command(JSON.parse(raw)); };
window.richFocus = function () { api.focus(); };
window.richCommand = function (raw) { api.command(JSON.parse(raw)); };
</script></body></html>`;
}
const NOTE_SIZES: { id: '12' | '14' | '16' | '18' | '20' | '22' | '24' | '28' | '32' | '36' | '48'; label: string }[] = [
  { id: '12', label: '12' },
  { id: '14', label: '14' },
  { id: '16', label: '16' },
  { id: '18', label: '18' },
  { id: '20', label: '20' },
  { id: '22', label: '22' },
  { id: '24', label: '24' },
  { id: '28', label: '28' },
  { id: '32', label: '32' },
  { id: '36', label: '36' },
  { id: '48', label: '48' },
];
const MENU_HEIGHT = 34 * 5;

function canonicalSize(size?: string) {
  if (size === 's') return '14';
  if (size === 'm') return '16';
  if (size === 'l') return '22';
  return NOTE_SIZES.some((item) => item.id === size) ? size : '';
}

const NOTE_FONTS: { id: NonNullable<NoteTextStyle['font']>; family: string }[] = [
  { id: 'sans', family: 'system-ui, "Segoe UI", sans-serif' },
  { id: 'serif', family: 'Georgia, Palatino, serif' },
  { id: 'times', family: '"Times New Roman", Times, serif' },
  { id: 'script', family: '"Segoe Script", "Segoe Print", cursive' },
  { id: 'mono', family: '"Courier New", ui-monospace, Menlo, monospace' },
];

function fontLabel(id: NonNullable<NoteTextStyle['font']>) {
  if (id === 'sans') return t('fontSans');
  if (id === 'script') return t('fontScript');
  if (id === 'mono') return t('fontMono');
  if (id === 'serif') return 'Georgia';
  return 'Times';
}

function StyleBar({ style, onChange }: { style: NoteTextStyle; onChange: (style: StyleCommand) => void }) {
  useLocale();
  const theme = useTheme();
  const barRef = useRef<HTMLDivElement | null>(null);
  const [palette, setPalette] = useState<'color' | 'fill' | null>(null);
  const [menu, setMenu] = useState<'size' | 'font' | 'color' | 'fill' | null>(null);
  const color = (active: boolean) => (active ? theme.primaryPressed : colors.textSecondary);
  const currentFont = NOTE_FONTS.find((font) => font.id === style.font);
  const currentSize = canonicalSize(style.size);
  const buttons: { label: string; text: string; active: boolean; command: StyleCommand; fontStyle?: 'italic'; underline?: boolean }[] = [
    { label: t('bold'), text: t('boldMark'), active: Boolean(style.bold), command: { toggle: 'bold' } },
    { label: t('italic'), text: t('italicMark'), active: Boolean(style.italic), command: { toggle: 'italic' }, fontStyle: 'italic' },
    { label: t('underline'), text: t('underlineMark'), active: Boolean(style.underline), command: { toggle: 'underline' }, underline: true },
  ];
  const toggleMenu = (name: 'size' | 'font' | 'color' | 'fill') => setMenu((value) => (value === name ? null : name));

  useEffect(() => {
    if (!menu || Platform.OS !== 'web') return;
    const close = (event: MouseEvent) => {
      if (barRef.current?.contains(event.target as Node)) return;
      setMenu(null);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menu]);

  const pickSize = (size: (typeof NOTE_SIZES)[number]['id']) => {
    onChange({ size });
    setMenu(null);
  };
  const pickFont = (font: NonNullable<NoteTextStyle['font']>) => {
    onChange({ font });
    setMenu(null);
  };
  const pickColor = (value: string) => {
    onChange({ color: value });
    setMenu(null);
  };
  const pickFill = (value: string) => {
    onChange({ fill: value });
    setMenu(null);
  };

  if (Platform.OS === 'web') {
    const bar = createElement(
      'div',
      {
        ref: (node: HTMLDivElement | null) => {
          barRef.current = node;
          if (!node || node.dataset.bound) return;
          node.dataset.bound = '1';
          node.addEventListener('mousedown', (event) => event.preventDefault(), true);
        },
        style: { display: 'flex', flexDirection: 'column', gap: 4, position: 'relative' },
      },
      createElement(
        'div',
        { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 } },
        ...buttons.map((button) =>
          createElement(
            'button',
            {
              key: button.label,
              type: 'button',
              'aria-label': button.label,
              onMouseDown: (event: { preventDefault: () => void }) => {
                event.preventDefault();
                onChange(button.command);
              },
              style: {
                border: 0,
                background: button.active ? '#F8E7B8' : 'transparent',
                borderRadius: 6,
                padding: 4,
                minWidth: 28,
                cursor: 'pointer',
                fontWeight: 800,
                fontSize: 16,
                color: color(button.active),
                fontStyle: button.fontStyle,
                textDecoration: button.underline ? 'underline' : 'none',
              },
            },
            button.text,
          ),
        ),
        createElement(
          'button',
          {
            key: 'size',
            type: 'button',
            'aria-label': t('size'),
            'aria-expanded': menu === 'size',
            onMouseDown: (event: { preventDefault: () => void }) => {
              event.preventDefault();
              toggleMenu('size');
            },
            style: {
              border: 0,
              background: 'transparent',
              padding: 4,
              cursor: 'pointer',
              fontWeight: 800,
              fontSize: 16,
              color: color(menu === 'size' || (Boolean(currentSize) && currentSize !== '16')),
            },
          },
          `${currentSize || t('size')} ${menu === 'size' ? '▴' : '▾'}`,
        ),
        createElement(
          'button',
          {
            key: 'font',
            type: 'button',
            'aria-label': t('font'),
            'aria-expanded': menu === 'font',
            onMouseDown: (event: { preventDefault: () => void }) => {
              event.preventDefault();
              toggleMenu('font');
            },
            style: {
              border: 0,
              background: 'transparent',
              padding: 4,
              cursor: 'pointer',
              fontWeight: 800,
              fontSize: 16,
              color: color(menu === 'font' || (Boolean(style.font) && style.font !== 'sans')),
            },
          },
          `${currentFont ? fontLabel(currentFont.id) : t('font')} ${menu === 'font' ? '▴' : '▾'}`,
        ),
        createElement(
          'button',
          {
            key: 'color',
            type: 'button',
            'aria-label': t('textColor'),
            onMouseDown: (event: { preventDefault: () => void }) => {
              event.preventDefault();
              toggleMenu('color');
            },
            style: { border: 0, background: 'transparent', padding: 4, cursor: 'pointer', fontWeight: 800, fontSize: 16, color: style.color || color(menu === 'color') },
          },
          t('textColorMark'),
        ),
        createElement(
          'button',
          {
            key: 'fill',
            type: 'button',
            'aria-label': t('fill'),
            onMouseDown: (event: { preventDefault: () => void }) => {
              event.preventDefault();
              toggleMenu('fill');
            },
            style: { border: 0, background: style.fill || 'transparent', padding: '4px 8px', cursor: 'pointer', fontWeight: 800, fontSize: 16, borderRadius: 6, color: color(menu === 'fill' || Boolean(style.fill)) },
          },
          t('fillMark'),
        ),
      ),
      createElement(
        'div',
        {
          style: {
            display: 'flex',
            flexDirection: 'column',
            overflowX: 'hidden',
            overflowY: menu ? 'auto' : 'hidden',
            position: 'absolute',
            top: '100%',
            left: 0,
            right: 0,
            zIndex: 5,
            background: '#F6E6C4',
            borderRadius: 12,
            boxShadow: '0 8px 24px rgba(42, 11, 72, 0.16)',
            maxHeight: menu ? MENU_HEIGHT : 0,
            opacity: menu ? 1 : 0,
            transform: menu ? 'translateY(0)' : 'translateY(-8px)',
            transition: 'max-height 180ms ease, opacity 160ms ease, transform 180ms ease',
            pointerEvents: menu ? 'auto' : 'none',
          },
        },
        ...(menu === 'size' ? NOTE_SIZES : []).map((size) =>
          createElement(
            'button',
            {
              key: size.id,
              type: 'button',
              'aria-label': t('sizeOf', { size: size.label }),
              onMouseDown: (event: { preventDefault: () => void }) => {
                event.preventDefault();
                pickSize(size.id);
              },
              style: {
                border: 0,
                background: 'transparent',
                flexShrink: 0,
                textAlign: 'left',
                height: 34,
                padding: '0 4px',
                cursor: 'pointer',
                fontSize: 16,
                fontWeight: currentSize === size.id ? 800 : 500,
                color: color(currentSize === size.id),
              },
            },
            size.label,
          ),
        ),
        ...(menu === 'font' ? NOTE_FONTS : []).map((font) =>
          createElement(
            'button',
            {
              key: font.id,
              type: 'button',
              'aria-label': fontLabel(font.id),
              onMouseDown: (event: { preventDefault: () => void }) => {
                event.preventDefault();
                pickFont(font.id);
              },
              style: {
                border: 0,
                background: 'transparent',
                flexShrink: 0,
                textAlign: 'left',
                height: 34,
                padding: '0 4px',
                cursor: 'pointer',
                fontSize: 16,
                fontFamily: font.family,
                fontWeight: style.font === font.id ? 800 : 500,
                color: color(style.font === font.id),
              },
            },
            fontLabel(font.id),
          ),
        ),
        ...(menu === 'color' ? TEXT_COLORS : []).map((item) =>
          createElement(
            'button',
            {
              key: item.value || 'none',
              type: 'button',
              'aria-label': t(item.key),
              onMouseDown: (event: { preventDefault: () => void }) => {
                event.preventDefault();
                pickColor(item.value);
              },
              style: { border: 0, background: 'transparent', flexShrink: 0, textAlign: 'left', height: 34, padding: '0 4px', cursor: 'pointer', fontSize: 16, fontWeight: 700, color: item.value || '#3A2614' },
            },
            t(item.key),
          ),
        ),
        ...(menu === 'fill' ? FILL_COLORS : []).map((item) =>
          createElement(
            'button',
            {
              key: item.value || 'none-fill',
              type: 'button',
              'aria-label': t(item.key),
              onMouseDown: (event: { preventDefault: () => void }) => {
                event.preventDefault();
                pickFill(item.value);
              },
              style: { border: 0, background: item.value || 'transparent', flexShrink: 0, textAlign: 'left', height: 34, padding: '0 4px', cursor: 'pointer', fontSize: 16, fontWeight: 700, color: '#3A2614' },
            },
            t(item.key),
          ),
        ),
        ...(menu === 'color' || menu === 'fill'
          ? [
              createElement(
                'button',
                {
                  key: 'custom',
                  type: 'button',
                  'aria-label': t('custom'),
                  onMouseDown: (event: { preventDefault: () => void }) => {
                    event.preventDefault();
                    setPalette(menu);
                  },
                  style: { border: 0, background: 'transparent', flexShrink: 0, textAlign: 'left', height: 34, padding: '0 4px', cursor: 'pointer', fontSize: 16, fontWeight: 700, color: '#3A2614' },
                },
                t('custom'),
              ),
            ]
          : []),
      ),
    );
    return (
      <>
        {bar}
        <PaintSheet palette={palette} color={palette === 'fill' ? style.fill || '#FDE68A' : style.color || '#3A2614'} onClose={() => setPalette(null)} onColor={(hex) => (palette === 'fill' ? pickFill(hex) : pickColor(hex))} />
      </>
    );
  }

  return (
    <View style={styles.host}>
      <View style={styles.bar}>
        {buttons.map((button) => (
          <Pressable key={button.label} accessibilityLabel={button.label} onPressIn={() => onChange(button.command)} hitSlop={6} style={[styles.markBtn, button.active && { backgroundColor: theme.primaryMuted }]}>
            <Text style={[styles.mark, { color: color(button.active), fontStyle: button.fontStyle, textDecorationLine: button.underline ? 'underline' : 'none' }]}>{button.text}</Text>
          </Pressable>
        ))}
        <Pressable accessibilityLabel={t('size')} onPressIn={() => toggleMenu('size')} hitSlop={6}>
          <Text style={[styles.mark, { color: color(menu === 'size' || (Boolean(currentSize) && currentSize !== '16')) }]}>{`${currentSize || t('size')} ${menu === 'size' ? '▴' : '▾'}`}</Text>
        </Pressable>
        <Pressable accessibilityLabel={t('font')} onPressIn={() => toggleMenu('font')} hitSlop={6}>
          <Text style={[styles.mark, { color: color(menu === 'font' || (Boolean(style.font) && style.font !== 'sans')) }]}>{`${currentFont ? fontLabel(currentFont.id) : t('font')} ${menu === 'font' ? '▴' : '▾'}`}</Text>
        </Pressable>
        <Pressable accessibilityLabel={t('textColor')} onPressIn={() => toggleMenu('color')} hitSlop={6}>
          <Text style={[styles.mark, { color: style.color || color(menu === 'color') }]}>{t('textColorMark')}</Text>
        </Pressable>
        <Pressable accessibilityLabel={t('fill')} onPressIn={() => toggleMenu('fill')} hitSlop={6} style={style.fill ? { backgroundColor: style.fill, borderRadius: 6, paddingHorizontal: 6 } : undefined}>
          <Text style={[styles.mark, { color: color(menu === 'fill' || Boolean(style.fill)) }]}>{t('fillMark')}</Text>
        </Pressable>
      </View>
      {menu ? (
        <ScrollView style={styles.menuScroll} nestedScrollEnabled keyboardShouldPersistTaps="handled">
          {menu === 'size'
            ? NOTE_SIZES.map((size) => (
                <Pressable key={size.id} accessibilityLabel={t('sizeOf', { size: size.label })} onPressIn={() => pickSize(size.id)} hitSlop={4}>
                  <Text style={[styles.fontItem, { color: color(currentSize === size.id), fontWeight: currentSize === size.id ? '800' : '500' }]}>{size.label}</Text>
                </Pressable>
              ))
            : menu === 'font'
              ? NOTE_FONTS.map((font) => (
                  <Pressable key={font.id} accessibilityLabel={fontLabel(font.id)} onPressIn={() => pickFont(font.id)} hitSlop={4}>
                    <Text style={[styles.fontItem, { fontFamily: font.family, color: color(style.font === font.id), fontWeight: style.font === font.id ? '800' : '500' }]}>{fontLabel(font.id)}</Text>
                  </Pressable>
                ))
              : (menu === 'color' ? TEXT_COLORS : FILL_COLORS).map((item) => (
                  <Pressable key={item.value || 'none'} accessibilityLabel={t(item.key)} onPressIn={() => (menu === 'color' ? pickColor(item.value) : pickFill(item.value))} hitSlop={4}>
                    <Text style={[styles.fontItem, { color: item.value || colors.ink, backgroundColor: menu === 'fill' ? item.value || 'transparent' : 'transparent' }]}>{t(item.key)}</Text>
                  </Pressable>
                ))}
          {menu === 'color' || menu === 'fill' ? (
            <Pressable accessibilityLabel={t('custom')} onPressIn={() => setPalette(menu)} hitSlop={4}>
              <Text style={styles.fontItem}>{t('custom')}</Text>
            </Pressable>
          ) : null}
        </ScrollView>
      ) : null}
      <PaintSheet palette={palette} color={palette === 'fill' ? style.fill || '#FDE68A' : style.color || '#3A2614'} onClose={() => setPalette(null)} onColor={(hex) => (palette === 'fill' ? pickFill(hex) : pickColor(hex))} />
    </View>
  );
}

type ActiveEditor = { id: object; command: (style: StyleCommand) => void; style: NoteTextStyle };
let activeEditor: ActiveEditor | null = null;
const editorListeners = new Set<() => void>();

function publishEditor(next: ActiveEditor | null) {
  activeEditor = next;
  editorListeners.forEach((listener) => listener());
}

export function NoteToolbar() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const listener = () => setTick((value) => value + 1);
    editorListeners.add(listener);
    return () => {
      editorListeners.delete(listener);
    };
  }, []);
  const style = activeEditor?.style ?? { size: 'm' as const, font: 'sans' as const };
  return (
    <View style={styles.toolbar}>
      <StyleBar style={style} onChange={(command) => activeEditor?.command(command)} />
    </View>
  );
}

export function RichNote({ spans, onChange, onRemove, focused, focusTick = 0 }: IRichNoteProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const apiRef = useRef<EditorApi | null>(null);
  const webRef = useRef<WebView>(null);
  const htmlRef = useRef(editorHtml());
  const serialRef = useRef('');
  const spansRef = useRef(spans);
  const onChangeRef = useRef(onChange);
  const onRemoveRef = useRef(onRemove);
  const readyRef = useRef(false);
  const [height, setHeight] = useState(22);
  const editorId = useRef({});
  const caretRef = useRef<NoteTextStyle>({ size: 'm', font: 'sans' });
  const sendStyleRef = useRef<(style: StyleCommand) => void>(() => undefined);
  spansRef.current = spans;
  onChangeRef.current = onChange;
  onRemoveRef.current = onRemove;

  const accept = (message: EditorMessage) => {
    if (message.type === 'height') {
      setHeight(Math.max(22, Math.ceil(message.height)));
      return;
    }
    if (message.type === 'caret') {
      caretRef.current = message.style;
      publishEditor({ id: editorId.current, command: (style) => sendStyleRef.current(style), style: message.style });
      return;
    }
    if (message.type === 'remove') {
      onRemoveRef.current?.();
      return;
    }
    serialRef.current = JSON.stringify(message.spans);
    onChangeRef.current(message.spans);
  };

  const sendStyle = (style: StyleCommand) => {
    if (Platform.OS === 'web') {
      apiRef.current?.command(style);
      return;
    }
    webRef.current?.injectJavaScript(`window.richCommand && window.richCommand(${JSON.stringify(JSON.stringify(style))}); true;`);
  };
  sendStyleRef.current = sendStyle;

  const sendSpans = (next: NoteSpan[]) => {
    const raw = JSON.stringify(next);
    if (raw === serialRef.current) return;
    if (Platform.OS === 'web') {
      if (!apiRef.current) return;
      serialRef.current = raw;
      apiRef.current.init(next);
      return;
    }
    if (!readyRef.current) return;
    serialRef.current = raw;
    webRef.current?.injectJavaScript(`window.richInit && window.richInit(${JSON.stringify(raw)}); true;`);
  };

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const documentRef = globalThis.document;
    if (!documentRef) return;
    const existing = documentRef.getElementById('rich-editor-style');
    if (existing) {
      existing.textContent = editorCss;
      return;
    }
    const style = documentRef.createElement('style');
    style.id = 'rich-editor-style';
    style.textContent = editorCss;
    documentRef.head.appendChild(style);
  }, []);

  const sendSpansRef = useRef(sendSpans);
  sendSpansRef.current = sendSpans;

  const attachWeb = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    if (hostRef.current === node && apiRef.current) return;
    hostRef.current = node;
    const factory = new Function('root', 'post', `${richEditorScript}\nreturn mountRichEditor(root, post);`) as (
      root: HTMLElement,
      post: (message: EditorMessage) => void,
    ) => EditorApi;
    apiRef.current = factory(node, (message) => accept(message));
    serialRef.current = '';
    sendSpansRef.current(spansRef.current);
  }, []);

  useEffect(() => {
    sendSpans(spans);
  }, [spans]);

  useEffect(() => () => {
    if (activeEditor?.id === editorId.current) publishEditor(null);
  }, []);

  useEffect(() => {
    if (!focused) return;
    if (Platform.OS === 'web') apiRef.current?.focus();
    else webRef.current?.injectJavaScript('window.richFocus && window.richFocus(); true;');
  }, [focused, focusTick]);

  return (
    <View style={styles.wrap}>
      {Platform.OS === 'web' ? (
        createElement('div', {
          ref: attachWeb,
          className: 'rich-editor',
          style: { width: '100%' },
        })
      ) : (
        <WebView
          ref={webRef}
          originWhitelist={['*']}
          source={{ html: htmlRef.current }}
          scrollEnabled={false}
          onLoadEnd={() => {
            readyRef.current = true;
            serialRef.current = '';
            sendSpans(spansRef.current);
            if (focused) webRef.current?.injectJavaScript('window.richFocus && window.richFocus(); true;');
          }}
          onMessage={(event) => {
            try {
              accept(JSON.parse(event.nativeEvent.data) as EditorMessage);
            } catch {
              // Ignore a malformed editor message.
            }
          }}
          style={[styles.web, { height }]}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  toolbar: { paddingHorizontal: spacing.lg, zIndex: 4 },
  host: { position: 'relative', zIndex: 2 },
  markBtn: { borderRadius: 6, paddingHorizontal: 4, paddingVertical: 2 },
  wrap: { flex: 1, gap: spacing.xs },
  bar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, zIndex: 2 },
  mark: { fontSize: 16, minWidth: 28, textAlign: 'center' },
  fontItem: { fontSize: 16, height: 34, lineHeight: 34, paddingHorizontal: 4 },
  menuScroll: { position: 'absolute', top: 36, left: 0, right: 0, maxHeight: MENU_HEIGHT, zIndex: 6, backgroundColor: colors.surface, borderRadius: 12, elevation: 6 },
  editor: { minHeight: 22 },
  web: { minHeight: 22, backgroundColor: 'transparent' },
  paintBackdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(42, 11, 72, 0.28)' },
  paintSheet: { backgroundColor: colors.surface, borderRadius: 16, padding: spacing.lg, gap: spacing.sm, alignItems: 'center' },
  paintName: { fontSize: 16, fontWeight: '800', color: colors.text },
});

interface IPaintSheetProps {
  palette: 'color' | 'fill' | null;
  color: string;
  onClose: () => void;
  onColor: (hex: string) => void;
}

function PaintSheet({ palette, color, onClose, onColor }: IPaintSheetProps) {
  useLocale();
  return (
    <Modal visible={palette !== null} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.paintBackdrop} onPress={onClose}>
        <Pressable style={styles.paintSheet} onPress={() => undefined}>
          <Text style={styles.paintName}>{colorName(color, palette === 'fill')}</Text>
          <ColorWheel color={color} onChange={onColor} />
        </Pressable>
      </Pressable>
    </Modal>
  );
}
