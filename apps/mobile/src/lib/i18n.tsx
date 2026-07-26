import { getLocales } from 'expo-localization';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { createTranslator, isLocale, resolveLocale, type Locale, type Translator } from '@voynote/i18n';

/**
 * Localisation on device.
 *
 * The catalogue is bundled, not fetched. On mobile that is not a preference —
 * an app that loads its own interface strings over the network shows English
 * (or nothing) on a train, and Voynote's whole promise is that it works
 * offline.
 *
 * Resolution order: the user's explicit choice, then the device's language
 * list, then English. `expo-localization` returns the full ordered list, so
 * someone whose phone is set to Catalan with Spanish second gets Spanish
 * rather than English.
 */

const STORAGE_KEY = 'voynote.locale';

interface LocaleContextValue extends Translator {
  setLocale: (locale: Locale) => void;
  /** False until the stored preference has been read. */
  isReady: boolean;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

function deviceLocale(): Locale {
  return resolveLocale(getLocales().map((entry) => entry.languageTag));
}

export function LocaleProvider({ children }: { children: ReactNode }) {
  // Start from the device language so the first frame is already correct;
  // the stored preference, if any, replaces it a tick later.
  const [locale, setLocaleState] = useState<Locale>(deviceLocale);
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    let cancelled = false;

    AsyncStorage.getItem(STORAGE_KEY)
      .then((stored) => {
        if (cancelled) return;
        if (stored && isLocale(stored)) setLocaleState(stored);
      })
      .catch(() => {
        // A failed read is not worth surfacing — the device language is a
        // perfectly good answer, and the preference will save next time.
      })
      .finally(() => {
        if (!cancelled) setIsReady(true);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const value = useMemo<LocaleContextValue>(() => {
    const translator = createTranslator(locale);
    return {
      ...translator,
      isReady,
      setLocale: (next: Locale) => {
        setLocaleState(next);
        void AsyncStorage.setItem(STORAGE_KEY, next);
      },
    };
  }, [locale, isReady]);

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useI18n(): LocaleContextValue {
  const context = useContext(LocaleContext);
  if (!context) {
    throw new Error('useI18n must be used inside <LocaleProvider>.');
  }
  return context;
}
