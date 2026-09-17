"use client";

import { Languages } from "lucide-react";

import { selectableLanguages, useI18n } from "@/lib/i18n";

/**
 * Language picker for a public touchscreen.
 *
 * Renders NOTHING when only one language is selectable. That is the normal
 * state until Tagalog and Bisaya are reviewed by a native speaker (see the
 * review gate in lib/i18n/index.tsx): a switcher with a single option is
 * clutter, and a switcher offering unreviewed copy is the exact failure the
 * checklist warned about.
 *
 * Each option is written in its own language, so someone who does not read
 * English can still find theirs. Buttons are large on purpose - this is
 * operated by fingers, often in a hurry, sometimes with a bottle in the other
 * hand.
 */
export function LanguageSwitcher({ onDark = false }: { onDark?: boolean }) {
  const { lang, setLang, m } = useI18n();
  const options = selectableLanguages();

  if (options.length < 2) return null;

  const idle = onDark ? "rgba(255,255,255,0.14)" : "#FFFFFF";
  const idleText = onDark ? "#FFFFFF" : "#0F5132";
  const border = onDark ? "rgba(255,255,255,0.35)" : "#D6E7DC";

  return (
    <div
      aria-label={m.lang.label}
      className="flex items-center"
      role="radiogroup"
      style={{ gap: 12 }}
      // Focusable as a group (the radios inside are the tab stops), which the
      // radiogroup role requires.
      tabIndex={-1}
      // A tap on the picker must not also count as "tap anywhere to continue"
      // on the idle screen behind it - and neither may Enter, which the idle
      // screen also listens for.
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
    >
      <Languages
        aria-hidden="true"
        color={idleText}
        size={30}
        strokeWidth={2.25}
      />
      {options.map((o) => {
        const active = o.code === lang;

        return (
          <button
            key={o.code}
            aria-checked={active}
            className="transition-transform active:scale-95"
            role="radio"
            style={{
              minWidth: 132,
              height: 64,
              padding: "0 22px",
              borderRadius: 32,
              fontSize: 22,
              fontWeight: 700,
              background: active ? "#16A34A" : idle,
              color: active ? "#FFFFFF" : idleText,
              border: `2px solid ${active ? "#16A34A" : border}`,
            }}
            type="button"
            onClick={() => setLang(o.code)}
          >
            {o.nativeName}
          </button>
        );
      })}
    </div>
  );
}
