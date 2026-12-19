// Small line drawings beside words that already say the thing: drawn in the text's own colour, hidden from a screen
// reader, never the only way something is said. One drawing for every project, since nothing here knows what a
// project is about.
import { h } from "../dom.js";

/** @typedef {'overview' | 'project' | 'back' | 'done' | 'person' | 'working' | 'waiting' | 'open'} IconName */

/** @type {Record<IconName, import("../dom.js").Nested>} */
const SHAPES = {
  overview: [h("rect", { x: "2.5", y: "2.5", width: "4.5", height: "4.5" }), h("rect", { x: "9", y: "2.5", width: "4.5", height: "4.5" }), h("rect", { x: "2.5", y: "9", width: "4.5", height: "4.5" }), h("rect", { x: "9", y: "9", width: "4.5", height: "4.5" })],
  project: h("path", { d: "M2.5 4.5h4l1.5 1.5h5.5v7h-11z" }),
  back: h("polyline", { points: "10,3 5,8 10,13" }),
  done: h("polyline", { points: "3.5,8.5 6.5,11.5 12.5,4.5" }),
  person: [h("circle", { cx: "8", cy: "5.5", r: "2.5" }), h("path", { d: "M3.5 13.5c0-2.5 2-4 4.5-4s4.5 1.5 4.5 4" })],
  working: [h("circle", { cx: "8", cy: "8", r: "5.5" }), h("polyline", { points: "8,5 8,8 10,9.5" })],
  waiting: [h("path", { d: "M4.5 2.5h7M4.5 13.5h7M5.5 2.5c0 3 5 3 5 5.5s-5 2.5-5 5.5M10.5 2.5c0 3-5 3-5 5.5s5 2.5 5 5.5" })],
  open: h("rect", { x: "4.5", y: "4.5", width: "7", height: "7" }),
};

/** @param {IconName} name */
export function icon(name) {
  return h("svg", { class: "icon", viewBox: "0 0 16 16", width: "16", height: "16", fill: "none", stroke: "currentColor", "stroke-width": "1.3", "aria-hidden": "true", focusable: "false" }, SHAPES[name]);
}
