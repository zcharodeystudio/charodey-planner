import { Href, Stack, usePathname, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef } from 'react';
import { StyleSheet } from 'react-native';
import { useAndroidRootBack } from '@/lib/android-back';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { LeaveOverlay, goBack } from '@/components/back-button';
import { ToastHost } from '@/components/toast-host';
import { configureNotifications } from '@/lib/notifications';
import { colors } from '@/theme/theme';
import { AuthProvider, useAuth } from '@/store/auth-context';
import { LocaleProvider } from '@/store/locale-context';
import { ThemeProvider } from '@/store/theme-context';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

function AndroidBackNavigation() {
  const router = useRouter();
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  useAndroidRootBack(() => {
    const path = pathnameRef.current;
    if (path.includes('/login') || path.includes('/register')) {
      if (router.canGoBack()) router.back();
      else router.replace('/(auth)/welcome' as Href);
      return true;
    }
    if (router.canGoBack()) {
      goBack();
      return true;
    }
    return false;
  });
  return null;
}

function SplashGate({ children }: { children: React.ReactNode }) {
  const { status } = useAuth();
  useEffect(() => {
    if (status !== 'loading') SplashScreen.hideAsync().catch(() => undefined);
  }, [status]);
  return children;
}

export default function RootLayout() {
  useEffect(() => {
    void configureNotifications();
  }, []);

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <LocaleProvider>
        <ThemeProvider>
        <AuthProvider>
          <SplashGate>
            <AndroidBackNavigation />
            <StatusBar style="dark" />
            <Stack screenOptions={{ headerShown: false, animation: 'fade' }}>
              <Stack.Screen name="index" />
              <Stack.Screen name="(auth)" />
              <Stack.Screen name="(app)" />
            </Stack>
            <LeaveOverlay />
            <ToastHost />
          </SplashGate>
        </AuthProvider>
        </ThemeProvider>
        </LocaleProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
});
