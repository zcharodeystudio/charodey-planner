import { Ionicons } from '@expo/vector-icons';
import { router, Tabs, usePathname } from 'expo-router';
import { useEffect } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { rememberTab } from '@/lib/last-tab';
import { useLocale } from '@/store/locale-context';
import { usePlanner } from '@/store/planner-context';
import { useTheme } from '@/store/theme-context';
import { colors } from '@/theme/theme';

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const { t } = useLocale();
  const planner = usePlanner();
  const pathname = usePathname();

  useEffect(() => {
    void rememberTab(pathname);
  }, [pathname]);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.primary,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarLabelStyle: { fontSize: 12, fontWeight: '700' },
        tabBarStyle: {
          backgroundColor: colors.background,
          borderTopColor: colors.border,
          height: 58 + insets.bottom,
          paddingBottom: insets.bottom,
          paddingTop: 6,
        },
      }}
    >
      <Tabs.Screen
        name="today"
        listeners={{
          tabPress: () => {
            planner.apply({ listId: null, scope: 'all' });
          },
        }}
        options={{
          title: t('tasks'),
          tabBarIcon: ({ color, size }) => <Ionicons name="checkbox-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="notes"
        listeners={{
          tabPress: () => {
            router.navigate({ pathname: '/(app)/(tabs)/notes', params: { list: '' } });
          },
        }}
        options={{
          title: t('notes'),
          tabBarIcon: ({ color, size }) => <Ionicons name="document-text-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: t('profile'),
          tabBarIcon: ({ color, size }) => <Ionicons name="person-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen name="lists" options={{ href: null }} />
      <Tabs.Screen name="note-lists" options={{ href: null }} />
      <Tabs.Screen name="calendar" options={{ href: null }} />
    </Tabs>
  );
}
