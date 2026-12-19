// The quiet top line, and behind one press the things a person rarely needs: the theme, whether the page is live, that
// it was started read-only, and where each part of the view comes from.
import { h } from "../dom.js";
import { evidenceSection } from "./evidence.js";

/**
 * @typedef {import("../model.js").Project} Project
 * @typedef {import("../theme.js").ThemeChoice} ThemeChoice
 * @typedef {'sample' | 'live' | 'lost' | 'connecting'} Connection
 * @typedef {{ theme: ThemeChoice, themeChoices: ThemeChoice[], connection: Connection, readOnly: boolean, project?: Project, now?: string }} SettingsView
 * @typedef {{ setTheme: (choice: ThemeChoice) => void }} SettingsActions
 */

const CONNECTION_WORDS = { sample: "Showing sample data", live: "Live: redraws when a board changes", lost: "Not connected: showing the last read", connecting: "Connecting" };

/** @param {ThemeChoice} choice @param {SettingsView} view @param {SettingsActions} actions */
function themeOption(choice, view, actions) {
  return h("label", { class: "segment", key: choice },
    h("input", { type: "radio", name: "theme", value: choice, checked: view.theme === choice, onchange: () => actions.setTheme(choice) }),
    h("span", null, choice[0].toUpperCase() + choice.slice(1)));
}

/** @param {SettingsView} view @param {SettingsActions} actions */
function settingsBody(view, actions) {
  return h("div", { class: "settings-body" },
    h("fieldset", { class: "segments" }, h("legend", { class: "level-label" }, "Theme"), view.themeChoices.map((choice) => themeOption(choice, view, actions))),
    h("p", { class: "quiet" }, CONNECTION_WORDS[view.connection]),
    view.readOnly ? h("p", { class: "quiet" }, "Started read-only: it takes no answers and writes nothing in the project. A running companion keeps one small instance file in the system's temporary folder.") : null,
    view.project && view.now ? evidenceSection(view.project, view.now) : null);
}

/** The top line: the page's name, a note only when the connection is lost, and Settings. @param {SettingsView} view @param {SettingsActions} actions */
export function topLine(view, actions) {
  return h(
    "header",
    { class: "top" },
    h("p", { class: "wordmark" }, "Workspace", view.readOnly ? h("span", { class: "read-only-word", title: "Started read-only: it takes no answers and writes nothing in the project" }, "read-only") : null),
    view.connection === "lost" ? h("p", { class: "connection-lost", role: "status" }, CONNECTION_WORDS.lost) : null,
    h("details", { class: "settings" }, h("summary", null, "Settings"), settingsBody(view, actions)),
  );
}
