import { whereShownLine } from "./where-shown-line.mjs";

// The one line every place that shows a round or a review says: Sidequest's words for its plans, copied in by the sync,
// so the person reads the same thing from both plugins.
export const showInHint = (place, canDrawPane = true) => whereShownLine(place, canDrawPane);

export const SHOW_IN_HINT = {
  pane: showInHint("pane"),
  page: showInHint("page"),
  artifact: showInHint("artifact"),
  chat: showInHint("chat"),
};
