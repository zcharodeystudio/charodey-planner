import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { applyLocale, getLocale, t, type Locale } from '@/lib/i18n';
import { getItem, setItem } from '@/lib/storage';

interface ILocaleContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
}

const LocaleContext = createContext<ILocaleContextValue | null>(null);

function initialLocale() {
  const saved = globalThis.localStorage?.getItem('locale');
  const next = saved === 'ru' || saved === 'en' ? saved : getLocale();
  applyLocale(next);
  return next;
}

interface ILocaleProviderProps {
  children: React.ReactNode;
}

export function LocaleProvider({ children }: ILocaleProviderProps) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);

  useLayoutEffect(() => {
    const saved = globalThis.localStorage?.getItem('locale');
    if (saved !== 'ru' && saved !== 'en') return;
    applyLocale(saved);
    setLocaleState(saved);
  }, []);

  useEffect(() => {
    if (globalThis.localStorage) return;
    void getItem('locale').then((saved) => {
      if (saved !== 'ru' && saved !== 'en') return;
      applyLocale(saved);
      setLocaleState(saved);
    });
  }, []);

  const value = useMemo<ILocaleContextValue>(() => {
    const setLocale = (next: Locale) => {
      applyLocale(next);
      setLocaleState(next);
      void setItem('locale', next);
    };
    return { locale, setLocale };
  }, [locale]);

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale() {
  const value = useContext(LocaleContext);
  if (!value) throw new Error('useLocale must be used inside LocaleProvider');
  return { ...value, t };
}
