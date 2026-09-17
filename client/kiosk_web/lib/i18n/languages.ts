/**
 * Which languages exist, and which a person at the kiosk may select.
 *
 * THE REVIEW GATE
 * ---------------
 * `reviewed` is the switch that matters. The checklist item that asked for
 * this feature is explicit: "not machine output left unreviewed — a kiosk
 * prompt that reads wrong in Bisaya is worse than one in English". So a
 * language whose copy has not been read by a native speaker is HIDDEN from
 * the switcher, and nobody at the machine can select it.
 *
 * To let a reviewer see the drafts on the real screen, build with
 * NEXT_PUBLIC_I18N_PREVIEW=1 - and never deploy that build publicly. Once a
 * speaker signs off (docs/i18n/kiosk-translation-review.md), set `reviewed`
 * to true here.
 *
 * Kept out of ./index.tsx on purpose. That module is a React client boundary;
 * this is pure data and logic, so it can be imported - and tested - without
 * pulling in React or a JSX transform.
 */
export type Lang = "en" | "tl" | "ceb";

export interface LanguageInfo {
  code: Lang;
  /** Shown in its own language, so a speaker can find it without English. */
  nativeName: string;
  reviewed: boolean;
}

export const LANGUAGES: readonly LanguageInfo[] = [
  { code: "en", nativeName: "English", reviewed: true },
  // Signed off by the user 2026-09-18 ("Translations are Correct"), which is
  // what this flag records - a person read them, not a machine.
  { code: "tl", nativeName: "Tagalog", reviewed: true },
  { code: "ceb", nativeName: "Bisaya", reviewed: true },
];

/** Languages a person at the kiosk is allowed to pick. */
export function selectableLanguages(): readonly LanguageInfo[] {
  // Read at call time, not import time, so the flag cannot be captured stale.
  const preview = process.env.NEXT_PUBLIC_I18N_PREVIEW === "1";

  return LANGUAGES.filter((l) => l.reviewed || preview);
}
