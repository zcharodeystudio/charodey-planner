import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { BackHandler, Platform } from 'react-native';

const stack: Array<() => boolean> = [];
let rootHandler: (() => boolean) | null = null;
let attached = false;

function ensureListener() {
  if (attached || Platform.OS !== 'android') return;
  attached = true;
  BackHandler.addEventListener('hardwareBackPress', () => {
    for (let index = stack.length - 1; index >= 0; index -= 1) {
      if (stack[index]()) return true;
    }
    return rootHandler ? rootHandler() : false;
  });
}

export function useAndroidBack(onBack: () => boolean) {
  const ref = useRef(onBack);
  ref.current = onBack;
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android') return undefined;
      ensureListener();
      const handler = () => ref.current();
      stack.push(handler);
      return () => {
        const index = stack.lastIndexOf(handler);
        if (index >= 0) stack.splice(index, 1);
      };
    }, []),
  );
}

export function useAndroidRootBack(onBack: () => boolean) {
  const ref = useRef(onBack);
  ref.current = onBack;
  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    ensureListener();
    rootHandler = () => ref.current();
    return () => {
      rootHandler = null;
    };
  }, []);
}
