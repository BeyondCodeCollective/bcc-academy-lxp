#!/usr/bin/env node
// Read-only smoke check for the two learn.* front doors: HTTPS, login page,
// events feed and brand. Safe to run any time; it only issues GET requests.
//
//   node scripts/smoke-learn-hosts.mjs [--only=bcc|bgc|all] [--strict-register]
//
// --strict-register also requires every feed register_url to be on the brand's
// own learn host (true once BGC_LEARN_BASE is flipped). Exit 1 on any failure.

import { LEARN_HOSTS, brandsToCheck, evalHttps, evalLogin, evalFeed, evalBrand, formatLine } from "./lib/learn-hosts.mjs";

const args = process.argv.slice(2);
const flag = (name) => args.find((a) => a.startsWith(`--${name}`));
const only = flag("only")?.split("=")[1];
const strictRegister = Boolean(flag("strict-register"));

async function get(url) {
  try {
    const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(15000), headers: { "user-agent": "learn-hosts-smoke/1" } });
    return { status: res.status, finalUrl: res.url, body: await res.text() };
  } catch (e) {
    const cause = e?.cause?.code ?? e?.cause?.message ?? e?.message ?? "error";
    return { status: 0, finalUrl: url, body: "", error: String(cause) };
  }
}

let failures = 0;
for (const key of brandsToCheck(only)) {
  const { host } = LEARN_HOSTS[key];
  const base = `https://${host}`;
  const [home, login, feed, events] = await Promise.all([get(`${base}/`), get(`${base}/login`), get(`${base}/api/public/events?limit=1`), get(`${base}/events`)]);
  const results = [
    ["https", evalHttps(home, host)],
    ["login", evalLogin(login)],
    ["feed", evalFeed(feed, host, strictRegister)],
    ["brand", evalBrand(events, key)],
  ];
  for (const [name, r] of results) {
    console.log(formatLine(host, name, r));
    if (!r.ok) failures += 1;
  }
}
console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
