import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, it } from "node:test";
import { repositoryRoot } from "../scripts/repository.mjs";

// A person is asked once where plans and rounds are shown, by whichever plugin shows something first, and reads one
// line about it everywhere. The two plugins were built apart and once disagreed on the state key and on the words.
const hookFile = (plugin, name) => join(repositoryRoot, "plugins", plugin, "hooks", name);
const lineModuleOf = (plugin) => import(pathToFileURL(hookFile(plugin, "where-shown-line.mjs")).href);
const sourceOf = (plugin, name) => readFileSync(hookFile(plugin, name), "utf8");

const stateKeysNamed = (source, plugin) =>
  [...source.matchAll(new RegExp(`plugin: '${plugin}', key: '([A-Za-z]+)'`, "g"))].map((match) => match[1]);

describe("Sidequest and Quartermaster agree on where things are shown", () => {
  it("both say the same line for each of the four places, with and without a pane", async () => {
    const sidequest = await lineModuleOf("sidequest");
    const quartermaster = await lineModuleOf("quartermaster");
    assert.deepEqual(quartermaster.PLAN_PLACES, sidequest.PLAN_PLACES);
    assert.deepEqual(sidequest.PLAN_PLACES, ["pane", "page", "artifact", "chat"]);
    for (const place of sidequest.PLAN_PLACES) {
      for (const canDrawPane of [true, false]) {
        assert.equal(quartermaster.whereShownLine(place, canDrawPane), sidequest.whereShownLine(place, canDrawPane));
      }
    }
  });

  it("both recognise the same words and follow an artifact only as a page", async () => {
    const sidequest = await lineModuleOf("sidequest");
    const quartermaster = await lineModuleOf("quartermaster");
    const listed = ["pane", "side pane", "sidebar", "board", "page", "html", "web page", "artifact", "chat", "text", " Chat "];
    const merely = ["the chat is broken", "show me a page", "browser", "webpage", "plain text", "make it an artifact", ""];
    for (const words of listed) assert.equal(quartermaster.placeFromWords(words), sidequest.placeFromWords(words), words);
    for (const words of merely) assert.equal(sidequest.placeFromWords(words), undefined, words);
    assert.equal(sidequest.placeFromWords(" Side Pane "), "pane");
    assert.equal(sidequest.placeFollowedFrom("artifact"), "page");
    assert.equal(sidequest.placeFollowedFrom("chat"), "chat");
    assert.equal(sidequest.placeFollowedFrom("carrier pigeon"), undefined);
    assert.equal(quartermaster.followedArtifactLine("a", "b"), sidequest.followedArtifactLine("a", "b"));
  });

  it("the first-time question says the answer counts for plans and rounds alike, and an artifact only for what it was asked about", async () => {
    const sidequest = await lineModuleOf("sidequest");
    const asked = sidequest.firstTimeQuestion("plans", true);

    assert.match(asked, /it counts for plans and improvement rounds alike when you use both \(an artifact only for plans\)/);
    assert.match(sidequest.firstTimeQuestion("improvement rounds and reviews", false), /\(an artifact only for improvement rounds and reviews\)/);
  });

  it("each reads the state key the other publishes", () => {
    const quartermasterTool = sourceOf("quartermaster", "show-in-tool.ts");
    const sidequestRegister = sourceOf("sidequest", "register.tsx");
    const sidequestSources = `${sidequestRegister}\n${sourceOf("sidequest", "store.ts")}`;

    const readByQuartermaster = stateKeysNamed(quartermasterTool, "sidequest");
    assert.deepEqual(readByQuartermaster, ["showPlansIn"]);
    assert.match(sidequestSources, /showPlansIn/);

    const readBySidequest = stateKeysNamed(sidequestRegister, "quartermaster");
    const publishedByQuartermaster = stateKeysNamed(quartermasterTool, "quartermaster");
    assert.equal(readBySidequest.length > 0, true);
    for (const key of readBySidequest) assert.equal(publishedByQuartermaster.includes(key), true);
  });
});
