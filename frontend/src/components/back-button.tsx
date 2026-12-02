import { Ionicons } from '@expo/vector-icons';
import { Href, router, useNavigation, usePathname } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { PageSkeleton } from '@/components/ui/skeleton';
import { colors } from '@/theme/theme';

let lock = false;
let pending = false;
const listeners = new Set<(value: boolean) => void>();

function emit() {
  listeners.forEach((listener) => listener(pending));
}

export function holdLeave() {
  pending = true;
  emit();
}

export function endLeave() {
  if (!pending && !lock) return;
  pending = false;
  lock = false;
  emit();
}

export function leaveTo(navigate: () => void) {
  if (lock) return;
  lock = true;
  holdLeave();
  navigate();
  setTimeout(() => {
    lock = false;
    endLeave();
  }, 700);
}

export function goBack(fallback?: Href) {
  leaveTo(() => {
    if (router.canGoBack()) router.back();
    else if (fallback) router.navigate(fallback);
  });
}

interface IBackButtonProps {
  label: string;
  fallback?: Href;
  onPress?: () => void;
}

export function BackButton({ label, fallback, onPress }: IBackButtonProps) {
  const navigation = useNavigation();
  const [canBack, setCanBack] = useState(() => router.canGoBack());
  const [busy, setBusy] = useState(pending);

  useEffect(() => {
    const sync = () => setCanBack(router.canGoBack());
    sync();
    return navigation.addListener('state', sync);
  }, [navigation]);

  useEffect(() => {
    const listener = (value: boolean) => setBusy(value);
    listeners.add(listener);
    setBusy(pending);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  if (!canBack && !fallback && !onPress) return null;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy, busy }}
      accessibilityLabel={label}
      disabled={busy}
      hitSlop={12}
      onPress={() => {
        if (onPress) onPress();
        else goBack(fallback);
      }}
      style={styles.back}
    >
      <Ionicons name="chevron-back" size={26} color={colors.text} />
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  );
}

export function LeaveOverlay() {
  const pathname = usePathname();
  const [on, setOn] = useState(pending);

  useEffect(() => {
    const listener = (value: boolean) => setOn(value);
    listeners.add(listener);
    setOn(pending);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    endLeave();
  }, [pathname]);

  if (!on) return null;
  return (
    <View style={[StyleSheet.absoluteFill, styles.overlay]}>
      <PageSkeleton />
    </View>
  );
}

const styles = StyleSheet.create({
  back: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', minHeight: 40, opacity: 1 },
  text: { fontSize: 16, fontWeight: '700', color: colors.text },
  overlay: { zIndex: 30, backgroundColor: colors.background },
});
