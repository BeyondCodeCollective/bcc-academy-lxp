// Pure helpers for scripts/smoke-learn-hosts.mjs (unit-tested, no network).
// Each evaluator takes what the script fetched and returns { ok, detail }.

export const LEARN_HOSTS = {
  bcc: { host: "learn.wearebcc.org", brandMarker: "Beyond Code Collective", otherMarker: "Black Girls Code" },
  bgc: { host: "learn.wearebgc.org", brandMarker: "Black Girls Code", otherMarker: "Beyond Code Collective" },
};

/** Brand keys to check from an `--only=` value; throws on an unknown brand. */
export function brandsToCheck(only) {
  if (!only || only === "all") return Object.keys(LEARN_HOSTS);
  if (!Object.hasOwn(LEARN_HOSTS, only)) throw new Error(`Unknown brand "${only}". Use bcc, bgc or all.`);
  return [only];
}

const pass = (detail) => ({ ok: true, detail });
const fail = (detail) => ({ ok: false, detail });

/** HTTPS reachable: a response under 400 after redirects, served from the expected host. */
export function evalHttps({ status, finalUrl, error = "" }, host) {
  if (error) return fail(`no HTTPS response (${error})`);
  if (!(status >= 200 && status < 400)) return fail(`status ${status}`);
  let finalHost = "";
  try {
    finalHost = new URL(finalUrl).host;
  } catch {
    return fail(`unreadable final URL ${finalUrl}`);
  }
  if (finalHost !== host) return fail(`redirected off-host to ${finalHost}`);
  return pass(`status ${status}`);
}

/** Login page renders: 200 and a sign-in form (email field or a sign-in heading). */
export function evalLogin({ status, body }) {
  if (status !== 200) return fail(`status ${status}`);
  const text = String(body ?? "");
  if (!/sign\s*in/i.test(text) || !/<input/i.test(text)) return fail("no sign-in form in the page");
  return pass("sign-in form present");
}

/**
 * Events feed answers as JSON with an `events` array. With strictRegister, every
 * register_url must sit on the brand's own learn host (the post-cutover state).
 */
export function evalFeed({ status, body }, host, strictRegister = false) {
  if (status !== 200) return fail(`status ${status}`);
  let json;
  try {
    json = JSON.parse(body);
  } catch {
    return fail("response is not JSON");
  }
  if (!json || !Array.isArray(json.events)) return fail("no events array in the response");
  const urls = json.events.map((e) => e?.register_url).filter((u) => typeof u === "string");
  const bad = urls.filter((u) => !/^https:\/\/[^/\s]+\//.test(u));
  if (bad.length) return fail(`non-absolute register_url: ${bad[0]}`);
  if (strictRegister) {
    const off = urls.find((u) => new URL(u).host !== host);
    if (off) return fail(`register_url not on ${host}: ${off}`);
  }
  return pass(`${json.events.length} event(s) returned`);
}

/** Page <title> text, or "". */
export function titleOf(html) {
  const m = /<title[^>]*>([^<]*)<\/title>/i.exec(String(html ?? ""));
  return m ? m[1].trim() : "";
}

/** Brand: the events page title names this brand and not the other one. */
export function evalBrand({ status, body }, brandKey) {
  if (status !== 200) return fail(`status ${status}`);
  const { brandMarker, otherMarker } = LEARN_HOSTS[brandKey];
  const title = titleOf(body);
  if (!title) return fail("no <title>");
  if (!title.includes(brandMarker)) return fail(`title "${title}" does not name ${brandMarker}`);
  if (title.includes(otherMarker)) return fail(`title "${title}" shows the other brand`);
  return pass(`title "${title}"`);
}

/** One printable line per check. */
export function formatLine(host, name, result) {
  return `${result.ok ? "PASS" : "FAIL"}  ${host}  ${name}  ${result.detail}`;
}
