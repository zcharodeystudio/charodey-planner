import { useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { TaskStep } from '@/api/client';
import { useLocale } from '@/store/locale-context';
import { useTheme } from '@/store/theme-context';
import { colors, spacing } from '@/theme/theme';

const ROW = 44;

export function TaskSteps({ steps, maxLength, onChange }: { steps: TaskStep[]; maxLength: number; onChange: (steps: TaskStep[]) => void }) {
  const theme = useTheme();
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const stepsRef = useRef(steps);
  const dragRef = useRef<number | null>(null);
  const overRef = useRef<number | null>(null);
  stepsRef.current = steps;

  const place = (index: number, dy: number) => {
    const next = Math.max(0, Math.min(stepsRef.current.length - 1, index + Math.round(dy / ROW)));
    overRef.current = next;
    setOver(next);
  };

  const drop = (index: number) => {
    const target = overRef.current;
    const current = stepsRef.current;
    if (target != null && target !== index) {
      const next = current.slice();
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      onChange(next);
    }
    dragRef.current = null;
    overRef.current = null;
    setDrag(null);
    setOver(null);
  };

  const shown = (() => {
    if (drag == null || over == null || drag === over) return steps;
    const next = steps.slice();
    const [item] = next.splice(drag, 1);
    next.splice(over, 0, item);
    return next;
  })();

  return (
    <View style={styles.list}>
      {shown.map((step) => {
        const index = steps.findIndex((item) => item.id === step.id);
        return (
          <StepRow
            key={step.id}
            step={step}
            index={index}
            maxLength={maxLength}
            lifted={drag != null && steps[drag]?.id === step.id}
            onToggle={() => onChange(steps.map((item) => (item.id === step.id ? { ...item, done: !item.done } : item)))}
            onTitle={(title) => onChange(steps.map((item) => (item.id === step.id ? { ...item, title } : item)))}
            onRemove={() => onChange(steps.filter((item) => item.id !== step.id))}
            onArm={(placeIndex) => {
              dragRef.current = placeIndex;
              overRef.current = placeIndex;
              setDrag(placeIndex);
              setOver(placeIndex);
            }}
            onMove={place}
            onDrop={drop}
            color={theme.primary}
          />
        );
      })}
    </View>
  );
}

function StepRow({
  step,
  index,
  maxLength,
  lifted,
  color,
  onToggle,
  onTitle,
  onRemove,
  onArm,
  onMove,
  onDrop,
}: {
  step: TaskStep;
  index: number;
  maxLength: number;
  lifted: boolean;
  color: string;
  onToggle: () => void;
  onTitle: (title: string) => void;
  onRemove: () => void;
  onArm: (index: number) => void;
  onMove: (index: number, dy: number) => void;
  onDrop: (index: number) => void;
}) {
  const { t } = useLocale();
  const stepLabel = step.done ? t('restoreStep') : t('completeStep');
  const armed = useRef(false);
  const handlers = useRef({ index, onArm, onMove, onDrop });
  handlers.current = { index, onArm, onMove, onDrop };
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderMove: (_, gesture) => {
        if (!armed.current) {
          if (Math.abs(gesture.dy) < 8 && Math.abs(gesture.dx) < 8) return;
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
    <View style={[styles.step, lifted && styles.lifted]}>
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: step.done }} accessibilityLabel={stepLabel} onPress={onToggle} hitSlop={6}>
        <Ionicons name={step.done ? 'checkbox' : 'square-outline'} size={20} color={color} />
      </Pressable>
      <TextInput
        value={step.title}
        onChangeText={(value) => onTitle(value.slice(0, maxLength))}
        maxLength={maxLength}
        style={[styles.input, step.done && styles.done]}
      />
      <View accessibilityLabel={t('dragStep')} {...pan.panHandlers} style={styles.grip}>
        <Ionicons name="reorder-three" size={22} color={colors.textSecondary} />
      </View>
      <Pressable accessibilityLabel={t('deleteStep')} onPress={onRemove} hitSlop={6}>
        <Ionicons name="close" size={18} color={colors.textSecondary} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.sm },
  step: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: ROW },
  lifted: { opacity: 0.72 },
  input: { flex: 1, minHeight: 40, fontSize: 15, color: colors.text, paddingVertical: 4 },
  done: { color: colors.textSecondary, textDecorationLine: 'line-through' },
  grip: { width: 32, height: 40, alignItems: 'center', justifyContent: 'center' },
});
