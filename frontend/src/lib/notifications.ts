import { Platform } from 'react-native';
import { cancelScheduledNotificationAsync } from 'expo-notifications/build/cancelScheduledNotificationAsync';
import { getPermissionsAsync, requestPermissionsAsync } from 'expo-notifications/build/NotificationPermissions';
import { setNotificationHandler } from 'expo-notifications/build/NotificationsHandler';
import { scheduleNotificationAsync } from 'expo-notifications/build/scheduleNotificationAsync';
import { setNotificationChannelAsync } from 'expo-notifications/build/setNotificationChannelAsync';
import { AndroidImportance } from 'expo-notifications/build/NotificationChannelManager.types';
import { SchedulableTriggerInputTypes } from 'expo-notifications/build/Notifications.types';
import { t } from '@/lib/i18n';
import { deleteItem, getItem, setItem } from '@/lib/storage';
import type { Task } from '@/api/client';

const MAP_KEY = 'notificationIds';
const ENABLED_KEY = 'reminders-enabled';

function notificationsSupported() {
  return Platform.OS !== 'web';
}

type IdMap = Record<string, string>;

async function readMap(): Promise<IdMap> {
  const raw = await getItem(MAP_KEY);
  if (!raw) return {};
  try {
    return JSON.parse(raw) as IdMap;
  } catch {
    return {};
  }
}

async function writeMap(map: IdMap) {
  await setItem(MAP_KEY, JSON.stringify(map));
}

async function cancelIds(ids: string[]) {
  await Promise.all(ids.map((id) => cancelScheduledNotificationAsync(id).catch(() => undefined)));
}

export async function remindersEnabled() {
  return (await getItem(ENABLED_KEY)) !== '0';
}

export async function setRemindersEnabled(on: boolean) {
  await setItem(ENABLED_KEY, on ? '1' : '0');
  if (!on) {
    const map = await readMap();
    if (notificationsSupported()) await cancelIds(Object.values(map));
    await deleteItem(MAP_KEY);
    return 'skipped' as const;
  }
  if (!notificationsSupported()) return 'skipped' as const;
  const current = await getPermissionsAsync();
  if (current.status === 'granted') return 'scheduled' as const;
  const asked = await requestPermissionsAsync();
  return asked.status === 'granted' ? ('scheduled' as const) : ('denied' as const);
}

export async function syncTaskReminder(task: Task) {
  if (!notificationsSupported()) return 'skipped' as const;
  if (!(await remindersEnabled())) {
    const map = await readMap();
    const previous = map[task.id];
    if (previous) {
      await cancelIds([previous]);
      delete map[task.id];
      await writeMap(map);
    }
    return 'skipped' as const;
  }
  const map = await readMap();
  const previous = map[task.id];
  if (previous) {
    await cancelIds([previous]);
    delete map[task.id];
  }

  const remindAt = task.remindAt ? new Date(task.remindAt) : null;
  if (!remindAt || task.done || remindAt.getTime() <= Date.now()) {
    await writeMap(map);
    return 'skipped' as const;
  }

  const current = await getPermissionsAsync();
  let granted = current.status === 'granted';
  if (!granted) {
    const asked = await requestPermissionsAsync();
    granted = asked.status === 'granted';
  }
  if (!granted) {
    await writeMap(map);
    return 'denied' as const;
  }

  if (Platform.OS === 'android') {
    await setNotificationChannelAsync('default', {
      name: t('channelReminders'),
      importance: AndroidImportance.HIGH,
    });
  }

  const notificationId = await scheduleNotificationAsync({
    content: {
      title: t('reminder'),
      body: task.title,
      data: { taskId: task.id },
      ...(Platform.OS === 'android' ? { channelId: 'default' } : {}),
    },
    trigger: {
      type: SchedulableTriggerInputTypes.DATE,
      date: remindAt,
    },
  });
  map[task.id] = notificationId;
  await writeMap(map);
  return 'scheduled' as const;
}

export async function cancelTaskReminder(taskId: string) {
  const map = await readMap();
  const previous = map[taskId];
  if (!previous) return;
  if (notificationsSupported()) await cancelIds([previous]);
  delete map[taskId];
  if (Object.keys(map).length === 0) await deleteItem(MAP_KEY);
  else await writeMap(map);
}

export function configureNotifications() {
  if (!notificationsSupported()) return;
  setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}
