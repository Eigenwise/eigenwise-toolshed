// The page runs this very function, converted to text, so the block a person pastes back is the one the tests read.
// It names nothing outside itself for that reason.
export function blockFrom({ plural, noun, items, also }) {
  const oneLine = (text) => text.replace(/\s+/g, " ").trim();
  const picks = items.map((item) => `${item.id} ${item.pick === "" ? "not answered" : item.pick}`).join(", ");
  const remarks = items.filter((item) => oneLine(item.words) !== "").map((item) => `On ${noun} ${item.id}: ${oneLine(item.words)}`);
  const alsoLines = oneLine(also) === "" ? [] : [`Also: ${oneLine(also)}`];
  return [`${plural}: ${picks}`, ...remarks, ...alsoLines].join("\n");
}
