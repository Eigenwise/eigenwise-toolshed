// System, light or dark, remembered in this browser.

/** @typedef {'system' | 'light' | 'dark'} ThemeChoice */

const storageKey = "companion.theme";
/** @type {ThemeChoice[]} */
export const themeChoices = ["system", "light", "dark"];

/** @param {unknown} value @returns {value is ThemeChoice} */
function isThemeChoice(value) {
  return themeChoices.some((choice) => choice === value);
}

/** @returns {ThemeChoice} */
export function readThemeChoice() {
  try {
    const stored = localStorage.getItem(storageKey);
    return isThemeChoice(stored) ? stored : "system";
  } catch {
    return "system";
  }
}

/** @param {ThemeChoice} choice */
export function applyTheme(choice) {
  if (choice === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", choice);
}

/** @param {ThemeChoice} choice */
export function saveThemeChoice(choice) {
  applyTheme(choice);
  try {
    localStorage.setItem(storageKey, choice);
  } catch {
    // A browser that refuses storage still shows the choice until the page closes.
  }
}

applyTheme(readThemeChoice());
