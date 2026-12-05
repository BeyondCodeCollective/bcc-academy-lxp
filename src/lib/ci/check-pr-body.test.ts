import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkPrBody } from "../../../scripts/check-pr-body.mjs";

const template = readFileSync(".github/pull_request_template.md", "utf8");

const filled = template
  .replace("Closes #\n", "Closes #1411\n")
  .replace(/(## What and why\n\n<!--[^]*?-->\n)/, "$1Adds the commitments page.\n")
  .replace(/(## How tested\n\n<!--[^]*?-->\n)/, "$1Ran pnpm test and clicked through /dashboard/admin/mvp.\n");

const withMigrationOwner = filled.replace(
  /\nNone\n$/,
  "\nWho applies it to prod: @BeyondCodeCollective\nWhen: right after merge\n",
);

const migration = ["supabase/migrations/20261204_mvp.sql"];

describe("checkPrBody", () => {
  it("fails an empty description", () => {
    expect(checkPrBody("", [])).toHaveLength(1);
    expect(checkPrBody(null, [])).toHaveLength(1);
  });

  it("fails the untouched template", () => {
    const errors = checkPrBody(template, []);
    expect(errors.join("\n")).toMatch(/no issue number/);
    expect(errors.join("\n")).toMatch(/What and why" is empty/);
    expect(errors.join("\n")).toMatch(/How tested" is empty/);
  });

  it("fails free text that ignores the template", () => {
    expect(checkPrBody("Fixes stuff #12", [])[0]).toMatch(/does not use the PR template/);
  });

  it("passes a filled-in template with no migration", () => {
    expect(checkPrBody(filled, [])).toEqual([]);
    expect(checkPrBody(filled, ["src/lib/mvp/x.ts"])).toEqual([]);
  });

  it("does not count the example issue number inside a comment", () => {
    const body = filled.replace("Closes #1411", "Closes #").replace("No issue yet?", "e.g. #1234. No issue yet?");
    expect(checkPrBody(body, []).join("\n")).toMatch(/no issue number/);
  });

  it("accepts an issue URL", () => {
    const body = filled.replace(
      "Closes #1411",
      "https://github.com/BeyondCodeCollective/bcc-academy-lxp/issues/1411",
    );
    expect(checkPrBody(body, [])).toEqual([]);
  });

  it("fails a new migration left as None", () => {
    expect(checkPrBody(filled, migration).join("\n")).toMatch(/who applies it to prod and when/);
  });

  it("fails a new migration with a blank owner", () => {
    const body = filled.replace(/\nNone\n$/, "\nWho applies it to prod:\nWhen: right after merge\n");
    expect(checkPrBody(body, migration)).toHaveLength(1);
  });

  it("passes a new migration with an owner and a time", () => {
    expect(checkPrBody(withMigrationOwner, migration)).toEqual([]);
  });

  it("names a section that was deleted", () => {
    const body = filled.replace(/## How tested[\s\S]*?(?=## Migrations)/, "");
    expect(checkPrBody(body, [])).toEqual(['Missing the "## How tested" section from the template.']);
  });
});
