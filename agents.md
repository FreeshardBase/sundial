# Sundial

Ground-up rewrite of the Freeshard web-terminal as a **no-build, no-framework** SPA.
Vanilla HTML/CSS/JS, native ES modules, light-DOM custom elements + CSS `@scope`,
"Daylight Instrument" design system. Spec: `~/knowledge_base/freeshard/sundial-rewrite-spec.md`.

## Hard constraints

- No framework, no build step. Files edited == files served. Native ESM + import maps.
- Deps allowed only as no-build ESM, vendored under `vendor/`.
- Existing REST API only (`/core/public/*`, `/core/protected/*`, same-origin absolute paths).
- WebSockets, never SSE. Live data: `/core/protected/ws/updates`.
- Subpath-aware from day one: app must work served at `/` AND at `/sundial/`.
  Own routes/assets relative or base-prefixed; API stays absolute (`/core/...`).
- Design tokens verbatim from `~/knowledge_base/freeshard/ui-style/tokens/` (copied to `css/`).
- Remote: `FreeshardBase/sundial` (public). Push feature branches + open PRs
  (reviewer max-tet); never self-merge.

## Stack / architecture

- `index.html` — single entry, import map, loads `css/tokens.css` + `css/app.css`, `js/main.js`.
- `js/store.js` — tiny central store: `store.get()`, `store.set(patch)`, `store.subscribe(keys, fn)`.
  Load-all-upfront: boot hydrates meta/apps/terminals/profile/disk/tours, then WS patches.
- `js/router.js` — History-API router, base-path aware (`<base href>` / detected prefix).
- `js/api/` — API access. `openapi.json` (dumped from shard_core FastAPI app),
  `client.js` GENERATED — do not hand-edit; regenerate with `tools/gen_client.py`.
- `js/views/*.js` — one custom element per route.
- `js/components/*.js` — shared custom elements (dock, badge, sparkline, avatar, editable-text, ...).
- `js/i18n.js` + `js/i18n/{en,de}.json` — internationalization (see below).
- Style isolation: light-DOM custom elements + `@scope (fs-xyz) { ... }` blocks in component CSS.
- Fonts self-hosted: Inter + IBM Plex Mono woff2 in `assets/fonts/`.

## i18n (EN + DE)

- No-build: hand-rolled JSON catalogs `js/i18n/en.json` (source) + `de.json`,
  fetched at boot by `initI18n()`; `t(key, params)` in `js/i18n.js`. No i18n libs.
- Catalog values may contain trusted HTML (links, <b>). `{param}` placeholders are
  HTML-escaped; `{!param}` inserts raw (for pre-built markup like links). Plural
  values are objects `{ one, other }` selected via `Intl.PluralRules` on `params.count`.
- Active locale lives in the store (`locale`). `FsElement.watch()` implicitly
  subscribes to `'locale'`, so every watching component re-renders on switch; views
  that render imperatively call `this.watch('locale', ...)`; the dock adds `'locale'`
  to its own subscribe list. Set `document.title` inside `render()`, not
  `connectedCallback()`, so titles re-translate.
- Detection at boot: `GET /protected/preferences` → `{ language }`
  (freeshard#168 — endpoint NOT implemented server-side yet, 404/HTML fallback is
  the normal case) → `localStorage['sundial.locale']` → `navigator.language` → `en`.
  Client: `js/api/preferences.js` (hand-written, isolated; swap for the generated
  client once #168 ships).
- Settings has a language card; switching calls `setLocale()`: store + localStorage
  + fire-and-forget `PUT /protected/preferences`.
- All date/number/currency formatting goes through `Intl` bound to the active locale:
  `fmtNumber/fmtPercent/fmtCurrencyEur` (i18n.js), `formatRelative` (util.js),
  `formatBytes` (metrics.js).
- Adding a language: add `js/i18n/<code>.json` (translate every key of en.json),
  add the code to `SUPPORTED_LOCALES` + `INTL_TAGS` in i18n.js, add
  `settings.language.<code>` label keys to ALL catalogs. Run `python3
  tools/check_i18n.py` (t()-key/catalog consistency, both directions) — it and
  `just check` must stay clean.
- DE catalog is AI-generated (du-form) — pending native review by Max.

## Security (see docs/security-audit.md)

- Untrusted markdown (identity description, CMS banners) reaches `innerHTML`
  ONLY via `renderMarkdown()` in `js/sanitize.js` (allowlist sanitizer).
  Never call `marked.parse()` directly. Everything else: `esc()`/`textContent`.
- Strict CSP, no unsafe-inline/unsafe-eval. Source of truth: the `<meta>` tag
  in index.html; `tools/dev_server.py` parses it into a header (+
  `frame-ancestors 'none'`, X-Frame-Options DENY, nosniff);
  `deploy/nginx-sundial.conf` must stay identical (unit test enforces).
  The inline import map is allowed by sha256 hash — if the import map changes,
  regenerate the hash in the meta CSP AND nginx conf
  (`tests/unit/csp.test.js` goes red otherwise). No other inline scripts,
  no inline event handlers (`onerror=` etc.), no `style=` attributes —
  use `addEventListener` (`attachIconFallback`) and CSSOM (`fillDiskBar`).
- WS payloads are untrusted: `validateMessage()` in `js/ws.js` shape-checks
  before store patches; extend it when adding message types.
- API-provided navigation URLs (approval_url etc.) go through
  `isSafeHttpUrl()`; app names through `isSafeAppName()`/`encodeURIComponent`.
- Auth JWT is a backend-set cookie; the client never touches it. Keep tokens
  out of localStorage.
- Regression tests: `tests/unit/{csp,ws}.test.js`, `tests/e2e/security.spec.js`.

## PWA (installability only)

- `manifest.webmanifest` (name/icons/standalone, `start_url`+`scope` "./" so it
  works at / AND /sundial/) + `sw.js` (network-passthrough, registered by
  `js/pwa.js` against `document.baseURI` → scope follows the base).
- **NO offline caching, NO push** — a caching SW would fight the no-build
  "edited files == served" invariant (stale assets). Push deferred →
  FreeshardBase/freeshard#170. `tests/unit/manifest.test.js` enforces sw.js
  stays passthrough-only (no caches/indexedDB/importScripts).
- Icons generated by `tools/gen_icons.py` from `assets/img/favicon.png`
  (192/512 any + 512 maskable + 180 apple-touch); rerun only on logo change.
- CSP unchanged: worker-src falls back to script-src 'self'; manifest-src to
  default-src 'self'. dev_server registers the `.webmanifest` MIME type
  (nginx's mime.types already has it).
- Tests: `tests/unit/manifest.test.js`, `tests/e2e/pwa.spec.js` (manifest +
  icons resolve at both bases, SW scope, controlled page stays live under CSP).

## Testing

- Layers: **unit** (`node:test`, `tests/unit/` — store, router, i18n, generated
  client, preferences client; browser globals stubbed in
  `tests/unit/helpers/env.js`), **e2e** (Playwright, `tests/e2e/` — real
  Chromium against the mock-API dev server on :8021), **no-build smoke**
  (`tests/e2e/nobuild.spec.js` — every served file byte-identical to the repo
  file, entry is native ESM, no build tooling/artifacts allowed in the repo).
- Run: `npm test` (both), `npm run test:unit`, `npm run test:e2e`.
  Playwright's `webServer` starts `uv run tools/dev_server.py` itself and
  reuses an already-running one locally (CI always starts fresh).
- `package.json` is **dev-only tooling** (type:module for node:test ESM); the
  served app never touches node_modules — the nobuild spec enforces this
  (no `dependencies`, no build/bundle scripts). Don't add either.
- E2e specs must stay **read-only towards the mock server's STATE** (no
  installs/deletes) — workers run in parallel against one shared server.
  App-store blob metadata is stubbed per-test via `page.route`; keep e2e
  hermetic (no live Azure fetches).
- Router unit tests import `js/router.js` with a query-suffix
  (`import('.../router.js?x')`) to get a fresh module per BASE value.
- CI: `.github/workflows/ci.yml` — npm ci, Playwright Chromium (cached),
  check_i18n, unit, e2e+smoke. Runs once the repo is pushed to GitHub.

## Commands

- First mechanical step when starting any work here: `just get-openapi && just
  gen-client` (needs a `freeshard` clone checked out on its current `main`,
  override location with `--set SOURCE_DIR`). `js/api/openapi.json` is a
  one-time offline dump, not live-synced, so it drifts from `freeshard` main
  the moment that repo moves — `.github/workflows/openapi-drift.yml` catches
  it on every PR, but by then the regen is competing for review attention with
  whatever the PR is actually about. Running it before touching anything else
  means drift-check is never a surprise and the regeneration, if any, lands as
  its own clean diff rather than tangled into unrelated work.
- `just serve` — static server on :8021 (dev, proxies /core to a live shard).
- `npm test` — unit + e2e + no-build smoke (see Testing).
- `python3 tools/check_i18n.py` — i18n key consistency (t() calls vs catalogs).
- Mock owner email: a new address goes pending; `/?confirm_email=dev-token` confirms it.
  `uv run tools/dev_server.py --no-email` mimics a self-hosted shard (no mail, set directly).
- `tools/gen_client.py` — regenerate `js/api/client.js` from `js/api/openapi.json`.
- Dump fresh spec: in `~/projects/freeshard/freeshard`:
  `uv run python -c "from shard_core.app_factory import create_app; import json; print(json.dumps(create_app().openapi()))"`

## Discovery inventory (parity checklist, from FreeshardBase/web-terminal @ 0.39.2)

Views (all must exist in Sundial; branch-switching in Apps deliberately DROPPED):

- **Home** — app-icon grid (installed apps sorted by display name via
  `sortAppsForDisplay` since the apps API gives no stable order, sundial#40; status dot,
  busy spinner, min-vm-size block + popover w/ upgrade link, opens `https://{app}.{host}`);
  usage-prompt modal on first visit (tour `usage prompt`); title `Shard [xxxxxx] - Home`.
- **Welcome** (public, no auth) — avatar (initials fallback), name, markdown
  description (no email: the owner's address is not public, freeshard#220), shard-id badge, Pair (anon) / Edit (authed) button, freeshard.net link.
- **Pair** — pairing-code form (autofocus, mono), device object auto-built from UA
  (name "Browser on OS" + icon smartphone/tablet/notebook), `?code=` auto-pair in URL,
  redirect to `/` when already terminal-typed, error alert.
- **Terminals** ("Devices") — terminal cards (icon, name inline-edit, icon rotate when editing,
  last-connection relative time ticking 1s, "This" badge for own device, unpair via DELETE,
  worded "Unpair"/"Entkoppeln" so it sounds like the pairing it undoes);
  pair-new-device modal: GET pairing-code, QR link `https://{domain}/#/pair?code=X`
  (Sundial: use its own pair URL), expiry progress bar (created→valid_until), refresh on expiry,
  closes on WS `terminal_add`. Below everything, "Pair new device" included, a muted "Not fully unpaired yet" line
  (store `unpaired_terminals`, from `GET /protected/terminals/unpaired`, replaced live by WS
  `unpaired_terminals_update`): devices unpaired but still holding undelivered app lockouts
  (OIDC back-channel logouts, never named that to the user). Bottom-aligned: the view is a flex column filling the viewport above the dock's
  reserved clearance (`#view` padding-bottom), so on a short page the section rests just above the dock and
  on a long one it follows the button. Hidden when empty; one small pill
  per device (danger tone when any lockout `failed`), an info popup, and a click-through detail
  with paired/last-seen/unpaired timestamps (`null` → `common.unknown`), per-app lockout state copy, and —
  only when a lockout failed — Retry (`POST .../unpaired/{id}/retry`) and Dismiss
  (`DELETE .../unpaired/{id}`, confirmed). Pure copy helpers in `js/unpaired-terminals.js`; app
  display names via `appDisplayName`, falling back to `app_name`.
- **Apps** (store) — installed + available sections; store metadata from Azure blob
  `https://storageaccountportab0da.blob.core.windows.net/app-store/master/all_apps/store_metadata.json`
  (branch fixed to `master` in Sundial; NO branch switching); installed apps sorted by
  display name (`sortAppsForDisplay`, same as Home), available apps featured-first sort;
  update detection (installed `meta.app_version` != store `app_version`), update-all;
  version gate: not-yet-installed apps whose `minimum_freeshard_version` exceeds the shard's
  own running version (read from `GET /core/public/meta/version`, plain fetch — NOT the
  generated client) are **hidden** from the available list, not badged (unlike the size gate,
  a too-old shard isn't an upgrade the owner buys here). Shared helper in `appstore.js`
  (`minimumFreeshardVersionCompatible`) reads the field from both the flat store shape and the
  nested `meta` shape — one place, so no per-file split drifts (sundial#6); unknown/unparseable
  version fails safe to hidden;
  per-app detail (modal in old app): long description, hints, featured star, min-size gate
  w/ upgrade link, install/remove/update/reinstall-on-error/open; custom app upload
  (multipart POST `/core/protected/apps`, multiple files, danger warning);
  refresh store button. App icons: installed → `/core/protected/apps/{name}/icon`,
  store → blob `.../all_apps/{name}/{icon}`.
- **Peers** — list (name, short id linked to `https://{id}.freeshard.cloud`), add by id (PUT),
  refresh peer, delete. (Hidden in old navbar `v-if=false` but route works. Port it; keep
  reachable via router, low-prominence.)
- **Public** — edit own identity: avatar upload/clear (square-image warning), name,
  description (textarea rows=5, markdown help + preview), warning that it's public,
  link to /welcome. PUT `/core/protected/identities` with `{id, field}`.
- **Settings** — sections:
  - Owner (`js/components/owner-card.js`, first card) — the owner's user row
    (`GET/PATCH /protected/users/me`), not identity/profile. Name writes through; email
    becomes `pending_email` until the mailed link is opened. States from
    `ownerEmailState()` in `js/owner-email.js`: none (prompt) / pending (live + candidate,
    resend, discard) / set; `GET /protected/settings` → `email_enabled: false` (self-hosted)
    sets directly, no resend. A 502 from PATCH **with the API's JSON detail** means "stored,
    mail not sent" (`isDeliveryFailure()`): refetch, say so, offer resend; a bare proxy 502
    is a real failure. Settings keeps one card instance across its re-renders.
    The card mirrors its loaded/edited user row into store `user` so the
    app-shell owner-email banner stays in step. It is the first card, so a link
    to Settings lands on it with no scroll needed.
  - Subscription (profile-driven states: trial w/ delete_after countdown, interstitial
    (`?sub=return` → poll 3s/60s timeout), active (+pending upgrade), grace/ended;
    subscribe/reactivate → POST `management/api/shards/self/subscribe` → approval_url redirect;
    price computed via lib/pricing mirror; `?sub=cancel` → cancel alert; PayPal manage link).
  - Disk Space (progress bar used/total, low/warning alerts, prune button →
    `/core/protected/settings/prune-images`).
  - Backup (nightly note, show last report, start now, passphrase reveal flow w/
    last-access info + never-viewed warning; `/core/protected/backup/{info,passphrase,start}`).
  - Size (resize xs..xl gated by max_vm_size, POST `management/api/shards/self/resize`
    → approval_url or /restart; pending-resize lock).
  - Reset Welcome Screen (DELETE `/core/protected/help/tours`).
  - About (machine id, full shard id 16-char-wrapped mono, created, assigned, delete-after, UI version, public key PEM).
- **Confirm email** (`confirm-email`, Sundial-only) — landing for the controller's mail
  link `https://<shard>/?confirm_email=<token>`. `main.js` takes the token out of the URL
  (`history.replaceState`) before routing and hands it to the view; the route is exempt
  from the anonymous → welcome redirect (link opened on unpaired devices). Confirms only on
  click (prefetchers would burn the single-use token); `POST /public/users/confirm-email`
  answers 204 whether or not the token matched, so the success copy is hedged. Never log
  the token.
- **Restart** — spinner page, polls whoareyou every 2s; phase pending→unresponsive;
  escalating messages over minutes; on recovery `location.replace('/')`.

Shared components:

- **Navbar → bottom dock** (Sundial: dock at bottom, macOS/GNOME-like). Carries: shard-id
  badge (→ home), Home/Apps/Devices/Public/Settings items with active state, WS-disconnected
  warning (only after 5s grace), UI-update-available notice (version.json polled 60s vs own
  version → "refresh to update"), disk low/warning icon → settings, feedback (always visible,
  corner, → modal/popover: textarea + send, one-off message note + contact links).
  Sundial extras: "Classic UI" link → `/` (when at /sundial/), theme toggle.
- **Banner** — CMS banners from blob `cnc/banners.json` (from_ts/to_ts window, markdown,
  variant), shown above nav (Sundial: above content / attached to dock).
- **OwnerEmailBanner** (`js/components/owner-email-banner.js`) — persistent, non-dismissable
  shell hint shown while the owner has no verified address (store `user`: role `owner`,
  `email` null): some apps cannot sign the owner in until the address is confirmed. A
  confirmable candidate (`pending_email` set **and** store `email_enabled`) → points to the
  inbox + resend; otherwise (no address, or a leftover candidate on a mail-disabled shard) →
  links to the Owner card (Settings). Goes away once `email` is set. Sits
  with the update banner in the sticky `#top-banners` column so the two stack rather than
  overlap.
- **ShardIdBadge** — Daylight Instrument spec: diamond logomark + 6-char short id mono,
  variable-width perimeter fingerprint frame (hash-derived; port of `build_guide.py badge()`;
  NOTE ids are base36 not hex — JS uses base36 parse + mulberry32 PRNG, deterministic but
  not bit-identical to the Python reference).
- **AvatarWrapper** — img or initials fallback (first+last word initial).
- **EditableText / EditableAvatar / TextField** — inline edit pattern (off/on/syncing),
  markdown for multiline.
- **UsagePromptModal/Card** — onboarding app picker (vaultwarden, paperless-ngx, navidrome,
  linkding, immich, actual) with images from `assets/usage-prompt/`, install selected.
- Toasts (success/error), error-message extraction (`detail || error || message || data || message`).

State (old Vuex → Sundial store): `meta` {is_anonymous, device_id, device_name, identity
{id,name,email,description,public_key_pem,domain}}, `version`, `profile` (nullable — controller
passthrough may fail), `user` (owner row from `GET /protected/users/me`; null until loaded /
when unreadable), `email_enabled` (`GET /protected/settings`; false = self-hosted shard that
cannot send mail), `apps[]`, `terminals[]`, `unpaired_terminals[]` (devices unpaired but still
holding undelivered app lockouts), `tours[]`, `disk_usage` {total_gb, free_gb,
disk_space_low, +derived disk_space_warning free<5}, `websocket` {disconnectedSince}.
Getters: short id = `identity.id[:6]`, shard_href, tour_seen(name).

Boot sequence (old App.vue): parallel query meta+tours+profile+version+disk; if anonymous →
redirect /welcome (unless already Pair/Welcome); WS connect loop 1s when authed; version poll
60s. WS messages: `heartbeat` (30s), `apps_update`, `terminals_update`, `unpaired_terminals_update`,
`terminal_add`, `backup_update` {error?}, `disk_usage_update`, `app_install_error` {name,error},
`subscription_updated` (→ force profile refetch). Toasts on install error / backup done+failed.

Auth: JWT cookie issued by `POST /core/public/pair/terminal?code=X` (body: {name, icon}).
`whoami` type: `anonymous` | `terminal`.

## API surface (shard_core v26; spec dump in js/api/openapi.json)

Public: `GET /public/meta/{whoami,whoareyou,avatar,version}`, `GET /public/health`,
`POST /public/pair/terminal?code=`, `POST /public/users/confirm-email {token}` (204 either
way, 422 malformed, 429 on a flood of misses). (`meta/version` → `{version}`, the shard's own running
freeshard version; read as plain JSON for the store version gate, not via the generated client.)
Protected: apps (GET list, GET/POST/DELETE `{name}`, POST `{name}/reinstall`, GET `{name}/icon`,
POST multipart custom), terminals (GET, GET/PUT/DELETE `id/{id}` — DELETE unpairs — GET `name/{name}`,
GET `pairing-code`, GET `unpaired`, POST `unpaired/{id}/retry`, DELETE `unpaired/{id}`), identities (GET/PUT, default, avatar GET/PUT/DELETE, make-default),
peers (GET/PUT, GET/DELETE `{id}`), backup (info, passphrase, start), stats (disk, tasks),
help/tours (GET/PUT/DELETE), feedback/quick (POST), settings (GET → `{email_enabled}`),
settings/prune-images (POST), users/me (GET, PATCH `{display_name?, email?}` — email null
clears; 403 non-owner, 429 rate limit, 502 stored-but-not-mailed), users/me/email/resend
(POST, 409 nothing pending / mail disabled), users/me/email/pending (DELETE),
management passthrough `/protected/management/{rest}` (profile, api/shards/self/{resize,subscribe}).
WS: `/protected/ws/updates` (not in OpenAPI).
All under `/core` prefix when served on a shard (traefik strips it).

**Metrics API (freeshard#155): NOT implemented server-side yet.** Only `/protected/stats/disk`
+ `/stats/tasks` exist. Resource monitor v1 polls disk + renders CPU/mem seam; upgrade path:
snapshot REST `/protected/stats` + per-app `/protected/apps/{name}/stats`, later WS
`/protected/stats/stream`. Never SSE.

## Packaging & release (single container)

- `Dockerfile` — `FROM nginx:alpine`, no build stage (no-build invariant: the
  repo files ARE the app). COPYs only the runtime set (index.html, js/, css/,
  assets/, vendor/, manifest.webmanifest, sw.js, version.json) to `/srv`;
  `.dockerignore` keeps dev tooling out of the context. Serves at root — the
  core-release drop-in replacing web-terminal (subpath-awareness stays in code
  for the `/sundial/` coexistence setup in `deploy/`).
- `data/nginx.conf` — SPA fallback (`try_files ... /index.html`), no-cache on
  index.html/sw.js/version.json (via `expires -1`, which doesn't suppress
  inherited `add_header`), security headers identical to the meta CSP +
  frame-ancestors (`tests/unit/csp.test.js` enforces this conf AND
  `deploy/nginx-sundial.conf`), MIME fixes for `.webmanifest` and `.mjs`
  (absent from nginx:alpine's mime.types; served as octet-stream otherwise,
  which breaks ESM loading).
- Build/run locally: `docker build -t sundial .` then
  `docker run -d -p 8099:80 sundial`. Standalone container has no `/core`
  backend — API/WS errors are expected; traefik provides `/core` on a shard.
- Release: `.github/workflows/release.yml` — on GitHub release *created*,
  builds and pushes `ghcr.io/freeshardbase/sundial:<release tag>`
  (GITHUB_TOKEN auth, mirrors web-terminal). `ci.yml` (test suite) is separate
  and untouched.
- Cutting a release (Max does this): `just set-version <v>` (bumps
  version.json + js/version.js — the pair the update notice compares — and
  commits "set version to <v>"), push, create a GitHub release with tag `<v>`.

## Deployment (coexistence, Max's personal shard only)

Shards run docker-compose: `web-terminal` image (nginx, static `/srv`), traefik routes
`PathPrefix(/) priority 1` → web-terminal:80, `/core` → shard_core (prefix stripped).
Alongside-install plan (a): get Sundial files to `/srv/sundial/` + nginx
`location /sundial/ { try_files $uri $uri/ /sundial/index.html; }`. Like
`data/nginx.conf`, `deploy/nginx-sundial.conf` no-caches `index.html`, `sw.js`
and `version.json` (nested `location ~ ^/sundial/(…)$ { expires -1; }`, which
inherits the subpath's security `add_header` set) so the update reload isn't
served stale — missing it reloads the old version on Firefox Android home-screen
installs (#37). `tests/unit/nginx-cache.test.js` enforces both confs.
Max's shard: geszt8.freeshard.cloud (controller id 337) — currently STOPPED + past
delete_after (expired trial); deploy blocked until revived.

## Conventions

- Pending/confirm flows (a change accepted but not in effect yet): render the candidate
  with `pendingChange()` from `js/components/pending-change.js` (dashed sheet, state label,
  status line or warning notice, equal-weight follow-up actions); keep the state derivation
  a pure function (`js/owner-email.js`) so it is unit-testable. The owner email is the first
  caller; generalise the helper when a second one shows what varies.
- Custom element names: `fs-*` (e.g. `fs-dock`, `fs-sparkline`, `view-home`).
- Component = one JS file, template via template literal, styles in a `@scope`d <style> in
  its light DOM or in `css/components/*.css`.
- No hand edits to generated `js/api/client.js`.
- Keyboard nav per DECISIONS: Alt-hold hints, Alt+letter tier-1, Alt+1..9 tier-2,
  arrows everywhere, `.fs-focusable` ring.
- Every value shown must be honest (no flattering rounding; gauges encode real ratios).

## Commits

[Scoped Commits](https://scopedcommits.com/): `<scope>: <description>`. The scope is the area of the tree the change touches, never a change type — write `pwa: make the service worker subpath-aware`, not `fix(pwa): ...`. Body and trailers are optional; a change's reasoning belongs in the body, not in a code comment.

Scopes for this repo: `api` `components` `views` `i18n` `css` `tests` `tools` `deploy` `docs` `pkg` `pwa` `security` `ci` `meta`

`meta` covers repo-level files (agents.md, README, justfile). For a change spanning several scopes, use a broader one, list two comma-separated, or use `treewide`. Merges, reverts and generated commits (`set version to <v>`) keep their own format. Don't generate a changelog from the commit log — release notes come from merged PRs.
