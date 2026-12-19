// Whether the person last used the keyboard or a pointer, written on the root element. A heading that takes focus after
// a pressed link then shows no ring, while one reached by keyboard still does.

/** @param {HTMLElement} root */
export function followInputMode(root) {
  window.addEventListener("keydown", () => { root.dataset.input = "keyboard"; }, true);
  window.addEventListener("pointerdown", () => { root.dataset.input = "pointer"; }, true);
}
