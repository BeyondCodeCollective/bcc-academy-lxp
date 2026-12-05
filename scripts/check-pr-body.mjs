// Fails a pull request whose description does not follow
// .github/pull_request_template.md. Runs as the "pr-description" job in
// .github/workflows/pr-description.yml.
//
// It checks that the description:
//   - is not empty and is not the untouched template,
//   - links an issue (#1234 or an issue URL) in "Linked issue",
//   - fills in "What and why" and "How tested",
//   - says who applies a migration to prod and when, if the PR adds one.
//
// It cannot check that the issue is on the project board: the workflow token
// has no access to user-owned Projects. Reviewers check that by eye.
//
//   GITHUB_EVENT_PATH=event.json GITHUB_TOKEN=... node scripts/check-pr-body.mjs

import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const MIGRATIONS_DIR = "supabase/migrations/";

/** Drop HTML comments, which hold the template's instructions. */
function stripComments(text) {
  return text.replace(/<!--[\s\S]*?(-->|$)/g, "");
}

/** Split a description into { "linked issue": "...", ... } by `## ` heading. */
export function parseSections(body) {
  const sections = {};
  let current = null;
  for (const line of stripComments(body).split(/\r?\n/)) {
    const heading = line.match(/^#{2,3}\s+(.+?)\s*#*\s*$/);
    if (heading) {
      current = heading[1].toLowerCase();
      sections[current] = "";
    } else if (current) {
      sections[current] += `${line}\n`;
    }
  }
  for (const key of Object.keys(sections)) sections[key] = sections[key].trim();
  return sections;
}

const ISSUE_REF = /(^|[^\w&])#\d+\b|github\.com\/[\w.-]+\/[\w.-]+\/issues\/\d+/;

/**
 * @param {string | null | undefined} body  The PR description.
 * @param {string[]} addedFiles  Paths the PR adds.
 * @returns {string[]} One message per problem; empty means the check passes.
 */
export function checkPrBody(body, addedFiles) {
  const text = stripComments(body ?? "").trim();
  if (!text) {
    return ["The description is empty. Fill in the PR template (.github/pull_request_template.md)."];
  }

  const sections = parseSections(body ?? "");
  const missing = ["linked issue", "what and why", "how tested", "migrations"].filter(
    (name) => !(name in sections),
  );
  if (missing.length === 4) {
    return ["The description does not use the PR template. Copy .github/pull_request_template.md in and fill it in."];
  }

  const errors = [];
  for (const name of missing) errors.push(`Missing the "## ${title(name)}" section from the template.`);

  if ("linked issue" in sections && !ISSUE_REF.test(sections["linked issue"])) {
    errors.push('"Linked issue" has no issue number. Add one, like "Closes #1234", for an issue on the BCC Academy Work board.');
  }
  for (const name of ["what and why", "how tested"]) {
    if (name in sections && !sections[name]) errors.push(`"${title(name)}" is empty.`);
  }

  const migrations = addedFiles.filter((f) => f.startsWith(MIGRATIONS_DIR));
  if (migrations.length && "migrations" in sections) {
    const section = sections.migrations;
    const who = section.match(/^\s*(?:[-*]\s*)?who applies it to prod:[ \t]*(\S.*)$/im);
    const when = section.match(/^\s*(?:[-*]\s*)?when:[ \t]*(\S.*)$/im);
    if (!who || !when) {
      errors.push(
        `This PR adds ${migrations.join(", ")}, so "Migrations" must say who applies it to prod and when:\n` +
          "    Who applies it to prod: @name\n" +
          "    When: before merge / right after merge / a date",
      );
    }
  }
  return errors;
}

function title(name) {
  return name.charAt(0).toUpperCase() + name.slice(1);
}

async function addedFilesFor(pr, repo, token) {
  const added = [];
  for (let page = 1; page <= 30; page++) {
    const res = await fetch(
      `https://api.github.com/repos/${repo}/pulls/${pr}/files?per_page=100&page=${page}`,
      { headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json" } },
    );
    if (!res.ok) throw new Error(`Listing PR files failed: ${res.status} ${await res.text()}`);
    const files = await res.json();
    for (const f of files) if (f.status === "added" || f.status === "renamed") added.push(f.filename);
    if (files.length < 100) break;
  }
  return added;
}

async function main() {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
  const pr = event.pull_request;
  if (!pr) {
    console.log("Not a pull_request event; nothing to check.");
    return;
  }
  const added = await addedFilesFor(pr.number, event.repository.full_name, process.env.GITHUB_TOKEN);
  const errors = checkPrBody(pr.body, added);
  if (!errors.length) {
    console.log("PR description follows the template.");
    return;
  }
  console.log("::error::The PR description does not follow the template. Edit it and this check re-runs on its own.\n");
  for (const e of errors) console.log(`- ${e}`);
  process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
