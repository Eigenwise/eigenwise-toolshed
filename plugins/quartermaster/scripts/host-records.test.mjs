import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, test } from "node:test";

import { hostProjectSlug, isSamePath, readJsonOrEmpty } from "./host-records.mjs";

describe("reading the host's records", () => {
  let scratch;

  before(() => {
    scratch = mkdtempSync(join(tmpdir(), "quartermaster-host-records-"));
  });

  after(() => rmSync(scratch, { recursive: true, force: true }));

  const fileWith = (name, text) => {
    const path = join(scratch, name);
    writeFileSync(path, text);
    return path;
  };

  test("a record that is missing, broken or null reads as empty", () => {
    assert.deepEqual(readJsonOrEmpty(join(scratch, "none.json")), {});
    assert.deepEqual(readJsonOrEmpty(fileWith("broken.json", "{ nope")), {});
    assert.deepEqual(readJsonOrEmpty(fileWith("null.json", "null")), {});
  });

  test("a record that parses is read as it is", () => {
    assert.deepEqual(readJsonOrEmpty(fileWith("record.json", '{"version":2,"plugins":{}}')), { version: 2, plugins: {} });
  });

  test("one folder spelled two ways is the same path, and two folders are not", () => {
    const folder = join(scratch, "project");
    mkdirSync(folder);
    assert.equal(isSamePath(folder, join(scratch, "elsewhere", "..", "project")), true);
    assert.equal(isSamePath(folder, join(scratch, "other")), false);
  });

  test("a link to a folder is the folder it links to", () => {
    const folder = join(scratch, "linked-to");
    const link = join(scratch, "link");
    mkdirSync(folder);
    symlinkSync(folder, link, "junction");
    assert.equal(isSamePath(link, folder), true);
  });

  test("a path that does not exist yet is compared as it was given", () => {
    assert.equal(isSamePath(join(scratch, "not-yet", "here"), join(scratch, "not-yet", "here")), true);
    assert.equal(isSamePath(join(scratch, "not-yet", "here"), join(scratch, "not-yet", "there")), false);
  });

  test("on Windows the case of a path does not matter", { skip: process.platform !== "win32" }, () => {
    assert.equal(isSamePath(join(scratch, "Project"), join(scratch, "project")), true);
  });

  test("the host names a project's folder by its full path with every other character a dash", () => {
    const slug = hostProjectSlug(join(scratch, "a project"));
    assert.match(slug, /^[a-zA-Z0-9-]+-a-project$/);
    assert.equal(slug.length, resolve(scratch, "a project").length);
  });
});
