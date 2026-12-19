import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { checkoutHolding, isSameCheckout, mayTakeHere } from "./checkout.mjs";

const main = join("C:", "work", "shop");
const nested = join(main, ".claude", "worktrees", "shop-north");
const worktrees = [{ folder: main, branch: "main" }, { folder: nested, branch: "feature/north" }];

describe("the checkout a companion runs in", () => {
  it("is the deepest listed checkout that holds the folder, so a worktree inside the main checkout is itself", () => {
    assert.deepEqual(checkoutHolding(worktrees, nested), { worktree: "shop-north", branch: "feature/north" });
    assert.deepEqual(checkoutHolding(worktrees, join(nested, "web")), { worktree: "shop-north", branch: "feature/north" });
    assert.deepEqual(checkoutHolding(worktrees, join(main, "web")), { worktree: "shop", branch: "main" });
    assert.equal(checkoutHolding(worktrees, join("C:", "elsewhere")), undefined);
  });

  it("matches an owner only on every part the owner records", () => {
    const here = { worktree: "shop-north", branch: "feature/north" };
    assert.equal(isSameCheckout({ branch: "feature/north", worktree: "shop-north" }, here), true);
    assert.equal(isSameCheckout({ branch: "feature/north", worktree: "shop-south" }, here), false);
    assert.equal(isSameCheckout({ branch: "feature/north" }, here), true);
    assert.equal(isSameCheckout({ branch: "feature/north" }, undefined), false);
  });

  it("offers this conversation an answer only when no owner is on file or the owner is observed in this very checkout", () => {
    const here = { worktree: "shop-north", branch: "feature/north" };
    assert.equal(mayTakeHere({ known: false, basis: "unknown" }, here), true);
    assert.equal(mayTakeHere({ known: true, branch: "feature/north", worktree: "shop-north", basis: "observed" }, here), true);
    assert.equal(mayTakeHere({ known: true, branch: "feature/north", basis: "inferred" }, here), false);
    assert.equal(mayTakeHere({ known: true, branch: "feature/south", worktree: "shop-south", basis: "observed" }, here), false);
  });
});
