# learn.wearebcc.org and learn.wearebgc.org cutover

Refs #1436 #1437 #1434. Goal: the moment IT adds DNS, both hosts work within minutes with no code change.

## State as of 2026-12-13

- Both domains are already added to the Vercel project `learning-portal` (team `beyond-code-collective`) and sit unverified, waiting on DNS. Nothing to add on the Vercel side.
- App side is ready: `DOMAIN_MAP` (`src/lib/programs/index.ts`) and `BRAND_HOSTS` / `BRAND_ORIGINS` (`src/lib/programs/brand.ts`) already name both hosts, and emailed links are built from the request host (`getLinkOrigin`). `BRAND_ORIGINS` and the feed CORS list are code constants, not env vars, and already hold the right values, so there is nothing to flip for them.
- Neither host resolves yet. DNS for both zones is in Route 53 (Macktez), so IT edits there.

## 1. Records for IT (send this block)

Four records, two per host. Domain verification needs the TXT records; routing needs the CNAMEs. Add all four.

| Type | Name | Value |
|---|---|---|
| TXT | `_vercel.wearebcc.org` | `vc-domain-verify=learn.wearebcc.org,1dc55433363b1a7cbf02` |
| CNAME | `learn.wearebcc.org` | `8f482061923fea35.vercel-dns-016.com.` |
| TXT | `_vercel.wearebgc.org` | `vc-domain-verify=learn.wearebgc.org,e007b569874fca6970fe` |
| CNAME | `learn.wearebgc.org` | `8f482061923fea35.vercel-dns-016.com.` |

Notes for IT:

- `_vercel.wearebcc.org` already carries a TXT for `www.wearebcc.org`. Add a second TXT value on the same name; do not replace the existing one.
- `cname.vercel-dns.com.` is the older equivalent target and also works. Do not add A records or change `www` or the apex of either domain.
- Do not proxy through a CDN in front of Vercel. TTL 300 is fine.

Re-pull the exact values any time (they can change if a domain is removed and re-added):

```sh
vercel api "/v9/projects/learning-portal/domains" --scope beyond-code-collective   # verification TXT
vercel api "/v6/domains/learn.wearebgc.org/config" --scope beyond-code-collective  # recommendedCNAME
```

## 2. Before IT finishes (Fonz, 2 minutes, one time)

Supabase Auth, project `qrtvbclbrumsrwbugvrr`, Authentication, URL Configuration. The CLI token on this machine is read-only (a PATCH returned 403), so this is a manual step.

- **Site URL:** leave as `https://bccacademy.io`. Emailed links use the host the learner signed in on, so Site URL is only a fallback.
- **Redirect URLs:** add these four to the existing allow list (current list: `https://bccacademy.io/**`, `https://bccacademy.io/auth/callback*`, `http://localhost:3000/**`, `http://localhost:3000/auth/callback*`, `https://*-beyond-code-collective.vercel.app/auth/callback*`):

```
https://learn.wearebcc.org/**
https://learn.wearebcc.org/auth/callback*
https://learn.wearebgc.org/**
https://learn.wearebgc.org/auth/callback*
```

Without these, magic links and the sign-in code redirect fail on the new hosts.

## 3. Env vars to flip at cutover

None of these can be flipped before the hosts resolve, because they point real users and the marketing sites at the new hosts.

| Where | Variable | Change to | Why |
|---|---|---|---|
| Vercel `learning-portal`, Production | `BGC_LEARN_BASE` | `https://learn.wearebgc.org` | BGC feed `register_url` moves off the apex (default `https://bccacademy.io`). Needs a redeploy to take effect. |
| Vercel `learning-portal`, Production | `BCC_LEARN_BASE` | leave unset | Default is already `https://learn.wearebcc.org`. |
| wearebgc.org project | `LXP_FEED_BASE` | `https://learn.wearebgc.org` | Where the BGC site reads the events feed. |
| wearebgc.org project | `NEXT_PUBLIC_LEARN_BASE_URL` | `https://learn.wearebgc.org` | Sign-in and register links. Build time, so redeploy. |
| wearebcc.org project | its LXP feed and link host variables | `https://learn.wearebcc.org` | Same pair as BGC. Confirm the exact names in that repo; they were not visible from here. |
| Code | `BRAND_ORIGINS`, feed CORS | no change | Constants already correct. CORS lists the marketing sites (`wearebcc.org`, `wearebgc.org`, with and without `www`); the learn hosts read the feed same-origin and need no entry. |
| Vercel, optional | `NEXT_PUBLIC_SITE_URL` | leave | Only used by the Sentinel journeys, which keep probing `bccacademy.io`. |

Set the Vercel one without leaving the terminal:

```sh
vercel env add BGC_LEARN_BASE production --scope beyond-code-collective   # paste https://learn.wearebgc.org
```

## 4. Ten-minute cutover

1. **T-0, IT** adds the four records in section 1. Start a clock.
2. **T+1 to 5** Vercel verifies on its own. Check: `vercel api "/v9/projects/learning-portal/domains" --scope beyond-code-collective | grep -E 'name|verified'`. Both learn hosts should show `verified: true`. The certificate issues automatically a minute or two after. If one is stuck, run `vercel certs issue learn.wearebgc.org --scope beyond-code-collective`.
3. **T+5** run the smoke check: `node scripts/smoke-learn-hosts.mjs`. Expect HTTPS, login, feed and brand all PASS on both hosts. A fail on `https` alone usually means DNS or the cert has not propagated yet; wait two minutes and rerun.
4. **T+6** confirm the Supabase redirect URLs from section 2 are saved.
5. **T+7** set `BGC_LEARN_BASE` in Vercel production (section 3) and redeploy production from the Vercel dashboard (Redeploy on the latest production deployment). Never `vercel --prod` from a laptop.
6. **T+9** run `node scripts/smoke-learn-hosts.mjs --strict-register`. The extra check confirms every `register_url` now sits on the brand's own learn host.
7. **T+10** sign in once on each host with a test account (Supabase code or magic link) and confirm the landing page and the email link both use the learn host. Warn before sending any test email to a real inbox.
8. **Apex carve-out removed (done).** `hostScopeIds` in `src/lib/events-server.ts` now scopes every host with `eventsBrandForHost`, so BGC event detail and register pages 404 on bccacademy.io, previews and localhost, and only load on learn.wearebgc.org (or a `BGC_EXTRA_HOSTS` alias). Keep `BGC_LEARN_BASE` set in production so the feed never points BGC registration at the apex.
9. Then flip the wearebgc.org and wearebcc.org variables and redeploy those sites. Do this last, so the marketing sites never point at a host that is not ready.

## 5. Rollback

Each step undoes on its own, and nothing destructive happens to data.

- **Marketing sites:** revert their feed and link variables to `https://bccacademy.io` and redeploy. This is the fastest way to stop sending visitors to the new hosts.
- **Feed registration links:** delete `BGC_LEARN_BASE` in Vercel production and redeploy. The feed falls back to the apex.
- **Hosts:** the DNS records and Vercel domains can stay; they are harmless when nothing links to them. To take a host fully offline, IT removes its CNAME, or `vercel domains rm learn.wearebgc.org learning-portal --scope beyond-code-collective`.
- **Supabase allow list:** extra entries are harmless; leave them.
- Sessions are host-scoped, so learners who signed in on a learn host sign in again on `bccacademy.io` after a rollback. No data is lost.

## 6. Smoke script

`scripts/smoke-learn-hosts.mjs` is read-only (GET only). Per host it checks:

- **https:** the home page answers under 400 and stays on the same host.
- **login:** `/login` returns 200 with a sign-in form.
- **feed:** `/api/public/events` returns JSON with an `events` array and absolute `register_url` values. With `--strict-register` each must be on the brand's own host.
- **brand:** the `/events` page title names the right brand and not the other one (`Beyond Code Collective` for BCC, `Black Girls Code` for BGC).

Flags: `--only=bcc|bgc|all`, `--strict-register`. Exit code 1 on any failure. The pure checks are unit-tested in `src/lib/learn-hosts-smoke.test.ts`.

## What only Fonz or IT can do

- IT: add the four DNS records in Route 53.
- Fonz: add the four Supabase redirect URLs (token here is read-only), set `BGC_LEARN_BASE` and redeploy, and flip the two marketing sites' variables.
