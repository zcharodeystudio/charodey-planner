import { Href, router } from 'expo-router';
import { api } from '@/api/client';
import { leaveTo } from '@/components/back-button';
import { ListCollection } from '@/components/list-collection';
import { peekNoteListsCache, readNoteListsCache, writeNoteListsCache } from '@/lib/planner-cache';
import { useLocale } from '@/store/locale-context';

export default function NoteListsScreen() {
  const { t } = useLocale();
  return (
    <ListCollection
      title={t('noteLists')}
      backLabel={t('allNotes')}
      fallback="/(app)/(tabs)/notes"
      onBack={() => leaveTo(() => router.navigate({ pathname: '/(app)/(tabs)/notes', params: { list: '' } } as Href))}
      loadLists={() => api.noteLists()}
      peek={peekNoteListsCache}
      read={readNoteListsCache}
      write={(userId, lists) => void writeNoteListsCache(userId, lists)}
      createList={(body) => api.createNoteList(body)}
      updateList={(id, body) => api.updateNoteList(id, body)}
      deleteList={(id) => api.deleteNoteList(id)}
      emptyDelete={t('notesStay')}
      onOpen={(id) => router.navigate({ pathname: '/(app)/(tabs)/notes', params: { list: id } } as Href)}
    />
  );
}
