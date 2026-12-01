import { blockFrom } from "./round-page-block.mjs";

// Runs in the browser with no network. Picks and words are kept in local storage under the round's key.
export const ROUND_PAGE_SCRIPT = `
${blockFrom.toString()}
(function () {
  var body = document.body;
  var storageKey = "quartermaster-round:" + body.dataset.key;
  var items = Array.prototype.slice.call(document.querySelectorAll(".item"));
  var also = document.getElementById("also");
  var block = document.getElementById("block");
  var status = document.getElementById("status");

  function pickOf(item) {
    var chosen = item.querySelector("input[type=radio]:checked");
    return chosen ? chosen.value : "";
  }
  function itemsNow() {
    return items.map(function (item) {
      return { id: item.dataset.id, hash: item.dataset.hash, pick: pickOf(item), words: item.querySelector("textarea").value };
    });
  }
  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ items: itemsNow(), also: also.value, alsoFor: body.dataset.key }));
    } catch (problem) { /* no storage in a private window: the page works without it */ }
  }
  function restoreItem(item, saved) {
    var entry = (saved.items || []).filter(function (kept) { return kept.id === item.dataset.id && kept.hash === item.dataset.hash; })[0];
    if (!entry) return;
    item.querySelector("textarea").value = entry.words || "";
    Array.prototype.forEach.call(item.querySelectorAll("input[type=radio]"), function (radio) {
      radio.checked = radio.value === entry.pick;
    });
  }
  function restore() {
    try {
      var saved = JSON.parse(localStorage.getItem(storageKey) || "null");
      if (!saved) return;
      items.forEach(function (item) { restoreItem(item, saved); });
      also.value = saved.alsoFor === body.dataset.key ? saved.also || "" : "";
    } catch (problem) { /* a stored value that does not read is left alone */ }
  }
  function refresh() {
    block.value = blockFrom({ plural: body.dataset.plural, noun: body.dataset.noun, items: itemsNow(), also: also.value });
    save();
  }
  function say(text) {
    status.textContent = text;
  }
  function copy() {
    block.select();
    var done = navigator.clipboard ? navigator.clipboard.writeText(block.value) : Promise.resolve(document.execCommand("copy"));
    done.then(function () { say("Copied. Paste it into the session."); }, function () { say("Select the text and copy it by hand."); });
  }
  function takeRecommended() {
    items.forEach(function (item) {
      var recommended = item.querySelector("input[data-recommended]");
      if (recommended) recommended.checked = true;
    });
    refresh();
    say("Every recommended answer is picked. Change any you disagree with.");
  }

  restore();
  var form = document.getElementById("answers");
  form.addEventListener("input", refresh);
  form.addEventListener("change", refresh);
  document.getElementById("copy").addEventListener("click", copy);
  document.getElementById("recommended").addEventListener("click", takeRecommended);
  refresh();
})();
`;
