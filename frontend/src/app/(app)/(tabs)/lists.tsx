import { Href, router } from 'expo-router';
import { api } from '@/api/client';
import { leaveTo } from '@/components/back-button';
import { ListCollection } from '@/components/list-collection';
import { peekListsCache, readListsCache, writeListsCache } from '@/lib/planner-cache';
import { useLocale } from '@/store/locale-context';
import { usePlanner } from '@/store/planner-context';

export default function ListsScreen() {
  const { t } = useLocale();
  const planner = usePlanner();
  return (
    <ListCollection
      title={t('lists')}
      backLabel={t('allTasks')}
      fallback="/(app)/(tabs)/today"
      onBack={() => {
        planner.apply({ listId: null, scope: 'all' });
        leaveTo(() => router.navigate('/(app)/(tabs)/today' as Href));
      }}
      loadLists={() => api.lists()}
      peek={peekListsCache}
      read={readListsCache}
      write={(userId, lists) => void writeListsCache(userId, lists)}
      createList={(body) => api.createList(body)}
      updateList={(id, body) => api.updateList(id, body)}
      deleteList={(id) => api.deleteList(id)}
      emptyDelete={t('tasksStay')}
      onDeleted={(id) => {
        if (planner.listId === id) planner.apply({ listId: null, scope: 'all' });
      }}
      onOpen={(id) => {
        planner.apply({ scope: 'all', listId: id });
        router.navigate('/(app)/(tabs)/today' as Href);
      }}
    />
  );
}
