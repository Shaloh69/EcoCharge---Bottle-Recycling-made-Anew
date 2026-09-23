export type ThemeChoice = "system" | "light" | "dark";

export const THEME_STORAGE_KEY = "ecocharge-theme";

export function readThemeChoice(): ThemeChoice {
  try {
    const v = localStorage.getItem(THEME_STORAGE_KEY);

    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

export function applyThemeChoice(choice: ThemeChoice) {
  const dark =
    choice === "dark" ||
    (choice === "system" && matchMedia("(prefers-color-scheme: dark)").matches);

  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

export function saveThemeChoice(choice: ThemeChoice) {
  try {
    if (choice === "system") localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, choice);
  } catch {
    // Private mode or blocked storage: the choice still applies for this visit.
  }

  applyThemeChoice(choice);
}

/**
 * Inlined in <head> so the saved theme is on <html> before first paint - a
 * dark-mode visitor never sees a white flash. Keep it self-contained: it runs
 * before any bundle loads.
 */
export const themeInitScript = `(function(){try{var k=${JSON.stringify(
  THEME_STORAGE_KEY,
)},v=null;try{v=localStorage.getItem(k)}catch(e){}var m=matchMedia("(prefers-color-scheme: dark)");function a(){var c=v==="light"||v==="dark"?v:(m.matches?"dark":"light");document.documentElement.dataset.theme=c}a();m.addEventListener("change",function(){try{v=localStorage.getItem(k)}catch(e){}if(v!=="light"&&v!=="dark")a()})}catch(e){}})();`;
