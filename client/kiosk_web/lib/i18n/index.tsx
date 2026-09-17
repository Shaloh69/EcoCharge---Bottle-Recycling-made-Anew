"use client";

import type { Lang } from "./languages";
import type { Messages } from "./messages/en";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";

import en from "./messages/en";
import tl from "./messages/tl";
import ceb from "./messages/ceb";
import { selectableLanguages } from "./languages";

/**
 * Kiosk language support — English, Tagalog, Bisaya (Cebuano).
 *
 * Languages decided by the user 2026-09-13. Built 2026-09-17. The review gate
 * that keeps unreviewed drafts off the public screen lives in ./languages.ts.
 *
 * Why typed catalogs rather than string keys: every catalog is typed against
 * English, so a string added there and forgotten here fails to compile
 * instead of rendering blank on a public touchscreen.
 */

export { LANGUAGES, selectableLanguages } from "./languages";
export type { Lang, LanguageInfo } from "./languages";

const CATALOGS: Record<Lang, Messages> = { en, tl, ceb };

export { fmt } from "./fmt";

interface I18nValue {
  lang: Lang;
  m: Messages;
  setLang: (lang: Lang) => void;
  /** Back to English. Called when the kiosk goes idle between users. */
  reset: () => void;
}

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  // Deliberately NOT persisted. This is a shared public machine: the next
  // person must not walk up to a screen in the previous person's language.
  const [lang, setLangState] = useState<Lang>("en");

  const setLang = useCallback((next: Lang) => {
    // Refuse a language that is not selectable, even if something asks for it
    // directly - the review gate must not be bypassable from the UI.
    const ok = selectableLanguages().some((l) => l.code === next);

    setLangState(ok ? next : "en");
  }, []);

  const reset = useCallback(() => setLangState("en"), []);

  const value = useMemo<I18nValue>(
    () => ({ lang, m: CATALOGS[lang], setLang, reset }),
    [lang, setLang, reset],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/**
 * Current messages. Outside a provider this returns English rather than
 * throwing, so a component rendered in isolation (a test, a stray route) still
 * shows real text.
 */
export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);

  return (
    ctx ?? {
      lang: "en",
      m: en,
      setLang: () => {},
      reset: () => {},
    }
  );
}
