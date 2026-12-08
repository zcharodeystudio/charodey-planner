import { ApiError } from '@/api/client';
import { localizeMessage, t } from '@/lib/i18n';

export function getErrorMessage(error: unknown) {
  if (error instanceof ApiError) return localizeMessage(error.message);
  if (error instanceof Error && error.message) return localizeMessage(error.message);
  return t('somethingWrong');
}
