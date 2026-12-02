import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, it } from "node:test";
import { repositoryRoot } from "../scripts/repository.mjs";

// A trail and the side reading of a conversation leave the machine masked the same way, but a hooks module cannot import
// the scripts, so Quartermaster keeps two copies. They are held to one fixture here. Node reads the hooks copy by stripping
// its types; the hooks import their siblings without an extension, which the bundler resolves and node does not.
registerHooks({
  resolve(specifier, context, nextResolve) {
    const isSiblingOfAHooksFile = /^\.\.?\//.test(specifier) && !/\.[a-z]+$/i.test(specifier) && String(context.parentURL).endsWith(".ts");
    return nextResolve(isSiblingOfAHooksFile ? `${specifier}.ts` : specifier, context);
  },
});

const quartermasterFile = (...parts) => pathToFileURL(join(repositoryRoot, "plugins", "quartermaster", ...parts)).href;

const NAMES = ["casey", "workstation-7"];

const FIXTURE = [
  "the password is hunter2 and the token is abc123, ok?",
  "set DB_PASSWORD=s3cret and run it",
  "Authorization: Bearer abcdefghijklmnop",
  "connect to postgres://admin:p@ss@db.internal:5432/app",
  "open C:\\Users\\casey\\projects\\shop\\src\\cart.ts please",
  "it lives in /home/casey/work/notes.md and ~/secrets/keys",
  "mail casey@example.com or ping 10.0.0.12 on build.corp",
  "the staging box at api.staging.example.com is down",
  "Casey asked workstation-7 to use sk_live_abc and whsec_x1",
  "push it to github.com and read README.md first",
  "pw: hunter2 then key is 42",
  "export GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123456789 && npm publish",
  "\\\\fileserver\\share\\casey\\plan.docx is where the plan is",
];

describe("the side reading and the trail mask a text the same way", () => {
  it("gives every fixture line the same masked text from both copies", async () => {
    const script = await import(quartermasterFile("scripts", "trail-masking.mjs"));
    const hooks = await import(quartermasterFile("hooks", "conversation-masking.ts"));
    for (const text of FIXTURE) assert.equal(hooks.withoutPrivateDetails(text, NAMES), script.withoutPrivateDetails(text, NAMES), text);
  });
});
