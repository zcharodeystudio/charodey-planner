import { getItem, setItem } from '@/lib/storage';

export type AppTab = 'profile' | 'today' | 'notes';

const KEY = 'last-tab';

export async function getLastTab(): Promise<AppTab> {
  const value = await getItem(KEY);
  if (value === 'today' || value === 'notes') return value;
  return 'profile';
}

export function tabHref(tab: AppTab) {
  if (tab === 'today') return '/(app)/(tabs)/today';
  if (tab === 'notes') return '/(app)/(tabs)/notes';
  return '/(app)/(tabs)/profile';
}

export async function rememberTab(pathname: string) {
  if (pathname.includes('/note/')) return;
  if (pathname.includes('profile')) await setItem(KEY, 'profile');
  else if (pathname.includes('today')) await setItem(KEY, 'today');
  else if (pathname.includes('notes')) await setItem(KEY, 'notes');
}
