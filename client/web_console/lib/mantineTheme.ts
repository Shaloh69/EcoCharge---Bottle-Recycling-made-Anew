import {
  createTheme,
  defaultVariantColorsResolver,
  type CSSVariablesResolver,
  type MantineColorsTuple,
} from "@mantine/core";

/**
 * EcoCharge Admin Console: the ONE token source (brief 16 §4, T2).
 *
 * Nothing under app/ or components/ may carry a colour literal - a component
 * reads `var(--ec-*)`, or a Mantine colour prop. Light and dark are authored
 * separately below (T4, mandate §2 "never derive one by inverting the other"),
 * and `bash ops/ui-audit.sh` is the objective half of that check.
 *
 * WHERE THE VALUES COME FROM
 *  - Ground, panel, raised, border, text, text-2: mandate §2's Admin Console
 *    table, unchanged (both schemes).
 *  - Brand greens: the kiosk image (brief §2.1). Light primary is its CTA pill
 *    #096834 (white on it 6.90:1); the heading ink is #055923.
 *  - Muted text is LIFTED from the mandate's #5C7268 / #7C9389: they measure
 *    3.48:1 / 3.29:1 on the panel, under the 4.5:1 that brief T4 requires.
 *  - Dark primary is a lifted variant of the same hue (147 deg), because the
 *    light one is tuned for cream (mandate: "never unlifted on a dark ground").
 *  - `edge` is the border of an INTERACTIVE control (input, checkbox): WCAG
 *    1.4.11 wants 3:1 against every ground it can sit on, which the hairline
 *    `border` (decorative, ~1.3:1) is not meant to be.
 *
 * CONTRAST (computed from this file by `python ops/admin-token-contrast.py`,
 * which exits 1 on a failing pair; body text needs 4.5, controls and large
 * text 3.0). Measured 2026-09-22, 82 pairs, all pass (the blob pairs found one failure,
 * dark primary text at 4.25 on blobB, fixed by lifting it to #3AAD6D):
 *   dark   text 15.5 / text-2 6.9 / muted 5.2 on panel (muted 4.6 on raised);
 *          primary TEXT 6.3 on panel (4.7 on the blob it is set over); label
 *          on the primary fill 5.5
 *   light  text 15.9 / text-2 6.5 / muted 5.1 on panel (muted 4.7 on raised);
 *          primary text 6.9 on panel; white on the primary fill 6.9; heading 8.5
 *   status text tones >= 4.6 on panel, raised and their own tint (both)
 */

export type EcTokens = {
  /** the page ground behind everything */
  bg: string;
  /** cards, tables, the content sheet */
  panel: string;
  /** a level above the panel: inputs, hovered rows, table headers */
  raised: string;
  /** hairline between surfaces (decorative) */
  border: string;
  /** border of an interactive control (>= 3:1 on every ground) */
  edge: string;
  text: string;
  text2: string;
  muted: string;
  /** page and section titles */
  heading: string;
  primary: string;
  primaryHover: string;
  /** label on a primary fill */
  onPrimary: string;
  primarySoft: string;
  /** brand-green TEXT (links, active nav) */
  primaryText: string;
  warn: string;
  warnSoft: string;
  warnText: string;
  bad: string;
  /** label on a solid bad fill (a confirmed delete) */
  onBad: string;
  badSoft: string;
  badText: string;
  info: string;
  infoSoft: string;
  infoText: string;
  /** decorative organic shapes behind a page header (B3) */
  blobA: string;
  blobB: string;
  shadow: string;
};

export const darkTokens: EcTokens = {
  bg: "#0A0F0D",
  panel: "#111816",
  raised: "#1A2420",
  border: "#243830",
  edge: "#4E7663",
  text: "#E7F0EB",
  text2: "#8FA69B",
  muted: "#769084",
  heading: "#E7F0EB",
  primary: "#349D63",
  primaryHover: "#3AB06F",
  onPrimary: "#06140C",
  primarySoft: "#172D22",
  primaryText: "#3AAD6D",
  warn: "#FBBF24",
  warnSoft: "#363318",
  warnText: "#FBBF24",
  bad: "#F87171",
  onBad: "#2A0A0A",
  badSoft: "#362625",
  badText: "#F87171",
  info: "#60A5FA",
  infoSoft: "#1E2F3A",
  infoText: "#60A5FA",
  blobA: "#14261C",
  blobB: "#1B3527",
  shadow: "0 1px 0 #00000059",
};

export const lightTokens: EcTokens = {
  bg: "#F4FAF6",
  panel: "#FFFFFF",
  raised: "#EAF7EF",
  border: "#D7E9DE",
  edge: "#68947D",
  text: "#12261B",
  text2: "#4C6358",
  muted: "#5E7269",
  heading: "#055923",
  primary: "#096834",
  primaryHover: "#08592D",
  onPrimary: "#FFFFFF",
  primarySoft: "#E6F0EB",
  primaryText: "#096834",
  warn: "#F59E0B",
  warnSoft: "#FEF5E7",
  warnText: "#996206",
  bad: "#DC2626",
  onBad: "#FFFFFF",
  badSoft: "#FCE9E9",
  badText: "#CF2121",
  info: "#2563EB",
  infoSoft: "#E9EFFD",
  infoText: "#2060EB",
  blobA: "#DDF0DA",
  blobB: "#C6E7C4",
  shadow: "0 1px 2px #12261B14, 0 8px 24px #12261B0F",
};

/* Mantine ramps. Index 6 is the light-scheme fill and index 4 the dark-scheme
   fill (primaryShade below); both are the verified tokens above. */
const ecoGreen: MantineColorsTuple = [
  "#EBF4EF",
  "#CFE8DA",
  "#A0D9BA",
  "#66CC94",
  "#349D63",
  "#1A874B",
  "#096834",
  "#08592D",
  "#064B25",
  "#053C1E",
];

const warningAmber: MantineColorsTuple = [
  "#F8F2E8",
  "#F5E6CD",
  "#F6D6A1",
  "#FCC568",
  "#FBBF24",
  "#F8A517",
  "#F59E0B",
  "#D38809",
  "#B17207",
  "#8F5C06",
];

const dangerRed: MantineColorsTuple = [
  "#F7E8E8",
  "#F6D7D7",
  "#F6BBBB",
  "#F98585",
  "#F87171",
  "#EC4949",
  "#DC2626",
  "#BF1F1F",
  "#A01A1A",
  "#811515",
];

const infoBlue: MantineColorsTuple = [
  "#E8EDF8",
  "#D5DFF6",
  "#B6CAF7",
  "#83A9FB",
  "#60A5FA",
  "#4279F3",
  "#2563EB",
  "#1451D6",
  "#1043B3",
  "#0D3691",
];

/* Mantine reads its `dark` and `gray` ramps for things the CSS variables below
   do not name (an input's fill and border, a menu's hover row, a table rule).
   Left as Mantine ships them they would put stock greys inside the brand's
   greens, so both ramps are authored from the tokens, light to dark. */
const dark: MantineColorsTuple = [
  "#E7F0EB", // 0 text
  "#BFD0C6", // 1
  "#8FA69B", // 2 text-2 (dimmed)
  "#769084", // 3 muted
  "#4E7663", // 4 edge: an input's border
  "#243830", // 5 border, hover
  "#1A2420", // 6 raised: an input's fill
  "#111816", // 7 panel
  "#0A0F0D", // 8 bg
  "#060A08", // 9
];

const gray: MantineColorsTuple = [
  "#F4FAF6", // 0 bg
  "#EAF7EF", // 1 raised
  "#D7E9DE", // 2 border
  "#B5CFBE", // 3
  "#68947D", // 4 edge: an input's border
  "#5E7269", // 5 muted
  "#4C6358", // 6 text-2
  "#33483C", // 7
  "#1E3327", // 8
  "#12261B", // 9 text
];

export const mantineTheme = createTheme({
  primaryColor: "ecoGreen",
  primaryShade: { light: 6, dark: 4 },
  /* autoContrast picks the label colour per fill. The dark primary sits at a
     luminance of ~0.26, under Mantine's default 0.3 cut-off, which would give
     it a white label at 3.4:1; 0.2 gives it the dark label at 5.5:1. */
  autoContrast: true,
  luminanceThreshold: 0.2,
  colors: {
    dark,
    gray,
    ecoGreen,
    warningAmber,
    dangerRed,
    infoBlue,
    /* TRANSITIONAL aliases: pages not yet redone still name these. Each page's
       redo moves it to the semantic tokens; the aliases go when the last one
       does (the audit has no row for them, so the checklist tracks it). */
    voltTeal: ecoGreen,
    successLime: ecoGreen,
    bloomViolet: infoBlue,
  },
  /* Mantine resolves a variant's colours ONCE, not per colour scheme, so it
     picked the label from the LIGHT primary shade (#096834 -> white) and baked
     it in: white on the dark primary #349D63 is 3.42:1, and its hover was
     DARKER than its rest state on dark. Found 2026-09-22 by the design review;
     the 82-pair token check could not see it because it tests token pairs, not
     the rendered button. The filled primary is routed through the tokens, so the
     pairs the checker verifies are the pairs a person sees. */
  variantColorResolver: (input) => {
    const base = defaultVariantColorsResolver(input);

    if (input.variant === "filled" && input.color === "ecoGreen") {
      return {
        ...base,
        background: "var(--ec-primary)",
        hover: "var(--ec-primary-hover)",
        color: "var(--ec-on-primary)",
      };
    }

    /* The same for danger: a tinted "Stop" / "Delete" and a solid confirm, both
       through the tokens so light and dark each get their own pair. */
    if (input.color === "dangerRed" && input.variant === "light") {
      return {
        ...base,
        background: "var(--ec-bad-soft)",
        hover: "color-mix(in srgb, var(--ec-bad) 16%, var(--ec-bad-soft))",
        color: "var(--ec-bad-text)",
      };
    }
    if (input.color === "dangerRed" && input.variant === "filled") {
      return {
        ...base,
        background: "var(--ec-bad)",
        hover: "color-mix(in srgb, var(--ec-bad) 85%, var(--ec-text))",
        color: "var(--ec-on-bad)",
      };
    }

    return base;
  },
  black: "#06140C",
  white: "#FFFFFF",
  fontFamily:
    "var(--font-plex-sans), 'IBM Plex Sans', ui-sans-serif, system-ui, sans-serif",
  headings: {
    fontFamily:
      "var(--font-barlow-condensed), 'Barlow Condensed', ui-sans-serif, system-ui, sans-serif",
    fontWeight: "700",
    /* B2: at least four steps, ratio >= 1.25 (12 / 15 / 19 / 24 / 36) */
    sizes: {
      h1: { fontSize: "2.65rem", lineHeight: "1.1" },
      h2: { fontSize: "1.75rem", lineHeight: "1.2" },
      h3: { fontSize: "1.4rem", lineHeight: "1.3" },
      h4: { fontSize: "0.9375rem", lineHeight: "1.4" },
    },
  },
  fontSizes: {
    xs: "0.75rem",
    sm: "0.8125rem",
    md: "0.9375rem",
    lg: "1.1875rem",
    xl: "1.5rem",
  },
  fontFamilyMonospace:
    "var(--font-plex-mono), 'IBM Plex Mono', ui-monospace, monospace",
  defaultRadius: "md",
  radius: { xs: "4px", sm: "6px", md: "10px", lg: "14px", xl: "999px" },
  components: {
    Button: {
      defaultProps: { radius: "xl" },
      styles: { root: { fontWeight: 600 } },
    },
    Badge: { defaultProps: { radius: "xl" } },
    /* A dialog's title is a heading: same face and scale as every page title. */
    Modal: {
      styles: {
        title: {
          fontFamily: "var(--font-heading)",
          fontSize: "calc(1.1875rem * var(--ec-heading-scale))",
          fontWeight: 700,
          letterSpacing: "0.01em",
          color: "var(--ec-heading)",
        },
      },
    },
    Paper: { defaultProps: { radius: "lg" } },
    Card: { defaultProps: { radius: "lg" } },
  },
  other: { darkTokens, lightTokens },
});

function ecVars(t: EcTokens): Record<string, string> {
  return {
    "--ec-bg": t.bg,
    "--ec-panel": t.panel,
    "--ec-raised": t.raised,
    "--ec-border": t.border,
    "--ec-edge": t.edge,
    "--ec-text": t.text,
    "--ec-text-2": t.text2,
    "--ec-muted": t.muted,
    "--ec-heading": t.heading,
    "--ec-primary": t.primary,
    "--ec-primary-hover": t.primaryHover,
    "--ec-on-primary": t.onPrimary,
    "--ec-primary-soft": t.primarySoft,
    "--ec-primary-text": t.primaryText,
    "--ec-warn": t.warn,
    "--ec-warn-soft": t.warnSoft,
    "--ec-warn-text": t.warnText,
    "--ec-bad": t.bad,
    "--ec-on-bad": t.onBad,
    "--ec-bad-soft": t.badSoft,
    "--ec-bad-text": t.badText,
    "--ec-info": t.info,
    "--ec-info-soft": t.infoSoft,
    "--ec-info-text": t.infoText,
    "--ec-blob-a": t.blobA,
    "--ec-blob-b": t.blobB,
    "--ec-shadow": t.shadow,
    /* Mantine's own surfaces follow the same tokens, so an untouched
       component (Modal, Menu, Notification) is on-brand by default. */
    "--mantine-color-body": t.panel,
    "--mantine-color-text": t.text,
    "--mantine-color-dimmed": t.text2,
    "--mantine-color-placeholder": t.muted,
    "--mantine-color-default": t.panel,
    "--mantine-color-default-hover": t.raised,
    "--mantine-color-default-color": t.text,
    "--mantine-color-default-border": t.edge,
    "--mantine-color-anchor": t.primaryText,
    /* Mantine paints a default-primary filled control (a Button with no colour
       prop, a Checkbox, a Switch) from THESE, and only sets --button-bg /
       --button-hover inline when a colour is passed. Left alone, dark hover
       went to shade 5 (#1A874B): DARKER than the rest state, 4.1:1 under its
       label. Now rest, hover and label are the tokens the checker verifies. */
    "--mantine-primary-color-filled": t.primary,
    "--mantine-primary-color-filled-hover": t.primaryHover,
    "--mantine-primary-color-contrast": t.onPrimary,
    "--mantine-color-error": t.badText,
  };
}

export const cssVariablesResolver: CSSVariablesResolver = () => ({
  variables: {},
  light: ecVars(lightTokens),
  dark: ecVars(darkTokens),
});
