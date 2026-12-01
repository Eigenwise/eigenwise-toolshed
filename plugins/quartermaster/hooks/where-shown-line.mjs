// The words about where things are shown, kept in plain JavaScript and copied into Sidequest and Quartermaster by the
// sync, so the page script, the mod and both plugins say the same words: the question asked once, and the one quiet line
// every showing carries (where it is shown, and what to type to have it shown elsewhere).
export const PLAN_PLACES = ["pane", "page", "artifact", "chat"];

const SHOWN_IN = {
  pane: "Shown in the side pane.",
  page: "Shown on a page on this machine.",
  artifact: "Shown as an artifact, kept by Claude's service and opened anywhere.",
  chat: "Shown here in the chat.",
};

export const WORDS_TO_TYPE = {
  pane: "\"use the pane\"",
  page: "\"show me a page\"",
  artifact: "\"make it an artifact\"",
  chat: "\"use the chat\"",
};

// A value counts as a place only when it IS one of these, trimmed and lower-cased, never when it merely contains one:
// "the chat is broken" is not an answer. What a person typed in a sentence is read by the session, not by this list.
const WORDS_FOR_PLACE = {
  pane: ["pane", "side pane", "sidebar", "board"],
  page: ["page", "html", "web page"],
  artifact: ["artifact"],
  chat: ["chat", "text"],
};

export const placeFromWords = (value) => {
  if (typeof value !== "string") return undefined;
  const words = value.trim().toLowerCase();

  return PLAN_PLACES.find((place) => WORDS_FOR_PLACE[place].includes(words));
};

// An artifact leaves the machine, so a plugin follows another plugin's pick of it only as a page on this machine.
export const placeFollowedFrom = (published) => {
  const place = placeFromWords(published);

  return place === "artifact" ? "page" : place;
};

export const followedArtifactLine = (otherThings, ownThings) =>
  `You chose an artifact for ${otherThings}. ${ownThings[0].toUpperCase()}${ownThings.slice(1)} are shown as a page on this machine, and as an artifact only if you ask: say "make it an artifact".`;

export const inWords = (choices) =>
  choices.length < 2 ? (choices[0] ?? "") : `${choices.slice(0, -1).join(", ")} or ${choices.at(-1)}`;

const otherPlaces = (shown, canDrawPane) => PLAN_PLACES.filter((place) => place !== shown && (place !== "pane" || canDrawPane));

export const whereShownLine = (shown, canDrawPane = true) =>
  `${SHOWN_IN[shown]} Say ${inWords(otherPlaces(shown, canDrawPane).map((place) => WORDS_TO_TYPE[place]))} to change that.`;

const CHOICE_WORDS = {
  pane: "the side pane next to this chat, where you pick and send without leaving it",
  page: "a page on this machine, one file you open in your browser, pick and type on, then paste one block back here",
  artifact: "an artifact, the same page kept by Claude's service outside this machine, so it opens anywhere",
  chat: "plain text here in the chat",
};

const offeredPlaces = (canDrawPane) => (canDrawPane ? ["pane", "page", "artifact", "chat"] : ["chat", "page", "artifact"]);

const choiceText = (place, index) => `${"ABCD"[index] ?? ""}: ${CHOICE_WORDS[place]}${index === 0 ? " (recommended)" : ""}.`;

// What the person is asked the first time, by whichever plugin has something to show first; `subject` is what is shown.
export const firstTimeQuestion = (subject, canDrawPane) => {
  const places = offeredPlaces(canDrawPane);
  const changeWords = inWords(places.map((place) => WORDS_TO_TYPE[place]));

  return `Where should ${subject} show in this project? ${places.map(choiceText).join(" ")} I'll remember it for this project, it counts for plans and improvement rounds alike when you use both (an artifact only for ${subject}), and you can change it any time by saying so: ${changeWords}.`;
};
