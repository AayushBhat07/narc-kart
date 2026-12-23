# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

---

## What this is

**NARC KART** — a static-deployed intelligence dashboard for publicly available Indian drug seizure data. Cyberpunk/tactical-styled 3D wireframe globe (black sphere, white hairline borders) with sidebar panels (RADAR / INTEL / NETWORK / TRENDING / AGENCY / COMPARE / TERMINAL), live feed, and case-file modals.

Originally a FastAPI + SQLite + Cloudflare-tunnel full-stack app. It is now **fully static**: a single `frontend/public/data.json`, deployed to Vercel (free Hobby plan), refreshed daily by a GitHub Action. The backend, Supabase and serverless code were removed; they're in git history if ever needed.

Strategic framing and anti-references live in `PRODUCT.md`. Full design system lives in `DESIGN.md` and `frontend/src/styles/design-system.css`. **Read both before any design/frontend work.**

---

## Commands

### Frontend (the only thing that ships)

```bash
cd frontend
npm install
npm run dev          # vite dev server on http://localhost:5173
npm run build        # tsc -b && vite build  →  frontend/dist/
npm run preview      # serve the built dist
```

`frontend/public/data.json` is served at `/data.json`.

### Data refresh (local)

```bash
python scripts/update_data.py --dry-run   # stdlib only, no pip install
python scripts/update_data.py
```

---

## Architecture

Static only. `useApi` (`frontend/src/hooks/useApi.ts`) fetches `/data.json`, maps the flat records into the `Seizure` type, caches them in localStorage, and applies `FilterState` client-side.

### Data pipeline

1. `.github/workflows/scrape-daily.yml` (daily 18:00 IST) runs `scripts/update_data.py`: Google News RSS → keep headlines with drug + quantity + known city, drop destruction events, filings and running totals (`NOT_A_SEIZURE`) → take the agency from the headline (`"Not stated"` when it names none; the outlet stays in `sourceName`) → **merge** into `data.json`, skipping the same bust reported twice (`is_duplicate`) → recompute `stats`. CI rejects any record whose `sourceUrl` doesn't lead to a story (`is_traceable`: no bare homepages or invented paths). `--reclean` re-applies these rules to existing records and is the only path that removes any; run it by hand and review its printout.
2. If `data.json` changed, the job commits it. Vercel's GitHub integration deploys every push to `main`, including the bot's.
3. **World data** (being built): `.github/workflows/world-data.yml` (monthly, 1st, plus manual) runs `scripts/update_world.py`: downloads UNODC's Individual Drug Seizures file (government-reported, free to copy with credit to the UNODC Drugs Monitoring Platform), keeps busts of 10 kg+ (or 10,000+ tablets) since 2025, maps drugs onto the site's types, places each on its city with the GeoNames list from the `cities.json` npm package (`geo` says city, region or country centre), adds per-country yearly totals, and writes `frontend/public/data_world.json`. Rows over 50 t are left out as unit mix-ups. Needs `openpyxl`; `--file`/`--cities` run it offline. India, the US and the UK aren't in IDS.
4. `ci.yml` builds the frontend and validates every record and the `stats` keys.

The `stats` block uses snake_case keys (`total_seizures`, `by_state`, ...). `fetchStaticData()` throws if they're missing, so don't hand-edit them; rerun the script.

---

## Frontend layout (the parts that matter)

- **`App.tsx`** — three-column shell: `Sidebar` (tabs) · center panel (map or `IntelPanel`/`NetworkPanel`/`TrendingPanel`/`AgencyPanel`/`ComparePanel`/`TerminalPanel`) · `LiveFeed` (right). Also wires `FilterPanel` modal, `SeizureModal`, `LoadingScreen`, `OfflineBadge`, `StatBoxes`.
- **`hooks/useApi.ts`** — the data contract. `useApi()` returns `{ seizures, stats, filters, applyFilters, resetFilters, refresh, isOffline, lastUpdate }`. Every panel reads from this; do not introduce another data-fetching path.
- **`types/index.ts`** — the `Seizure` / `FilterState` / `ApiStats` types are the schema. The static JSON uses flat fields (`city`, `state`, `lat`, `lon`); the in-app `Seizure` type wraps them in `location: { city, state, lat, lon }`. The mapping lives in `fetchStaticData()`.
- **`components/SeizureMap.tsx`** + **`components/map/FlatMap.ts`** — the map, used on the main page, the festival tab and timeline playback. A flat, tilted three.js table: each Indian state is a black block whose height is the drugs seized there, cities are ring markers with HUD callouts, world borders are hairlines. Clicking a state raises it and opens its supply busts as 3D models (`map/models/`: boat, cargo ship, jet, and a lab per drug — meth rig, heroin refinery, cannabis farm, pill factory), drawn black and white by `hudify()`. On the festival tab a state opens its venue models instead (stage, nightclub, villa, beach, cruise, supply ring; `utils/venue.ts` classifies them from the event name), and the producer countries carry big crop landmarks (coca fields, poppy valley) from `map/models/real3.js`. In an open state, busts of the same type share one model (on the city with the most of them) with a `TYPE ×N` label; clicking it lists those busts. **The supply and venue models are currently set aside** (`HAS_MODELS` in `FlatMap.ts` is false for both maps): an open state shows only its towers and city markers, and the PORTS/LABS toggles are hidden. Set a map to true there to bring its models back; the crop landmarks are unaffected. Supply busts are classified from headlines in `utils/supply.ts`; busts at sea come from `public/data_sea.json`. `map/geo.ts` holds the projection, trafficking routes and the producer countries (illicit crop areas, with sources). `SeizureMap` is lazy-loaded so three.js stays out of the first chunk.
- **Shareable views**: `utils/deepLink.ts`. The URL hash mirrors what is open (`#/case/<id>`, `#/state/<name>`, `#/tab/<tab>`); `App.tsx` reads it once the data loads and rewrites it with `replaceState`. `vite.config.ts` also writes a static page per case at `/case/<id>` (link-preview tags, then a redirect to the hash), and `public/og.png` is the preview image.
- **Freshness**: the updater stamps each new record with `addedAt`; `utils/freshness.ts` marks records added in the last 7 days as NEW in the header, ticker, map callouts and case file.
- **Source-to-bust trace**: `utils/trace.ts` infers a likely route (source region → corridor → bust) from drug type and where it was caught; `FlatMap.trace()` draws it and flies the camera along it. Cannabis, MDMA and lab busts get none.
- **New Year watch**: `utils/newYearWatch.ts` + `components/NewYearWatch.tsx`. On the festival tab from Dec 20 to Jan 2 (IST), or any day with `?nyw` in the URL: a countdown strip (in the festival panel on phones), this season's party busts (MDMA, cocaine, ketamine, MD, LSD, hydro weed; Dec 1 to Jan 5, one bust per city+day+drug) as cyan light towers per city and last season's as wireframe ghosts (`FlatMap.setWatch`). Last season comes from the hand-checked `public/data_newyear.json` (every record read in its source story).
- **Attract mode**: `hooks/useAttractMode.ts` tours the biggest recent busts after 25 s without input (not with reduced motion); any input hands control back.
- **`styles/design-system.css`** — CSS custom properties for the whole app. Always reach for a token (`--accent`, `--bg-secondary`, `--severity-critical`, etc.) instead of hardcoding hex.
- **`context/AppContext.tsx`** — `useReducer`-based shell state. Currently a thin layer; `App.tsx` mostly uses local `useState` instead. Don't add global state to it without reason.

Panel components (`IntelPanel`, `TrendingPanel`, `NetworkPanel`, etc.) are self-contained — they call `useApi()` directly. The `FilterPanel` writes back through `applyFilters` / `resetFilters`.

---

## Design constraints (non-negotiable)

Read `DESIGN.md` and `PRODUCT.md` first. Highlights that must be respected:

- **Signal Red rule.** `#E83D3D` (the accent) appears on ≤5% of any screen — only active nav border, critical severity, LIVE pulse, primary buttons. Never on decorative borders or fills.
- **Severity scale.** Red = critical (>100kg), orange = high (>10kg), yellow = low. The thresholds are in `map/FlatMap.ts` (`severity`), `SeizurePopup.tsx` and the CSS tokens. They encode meaning — do not reuse these colors for decoration.
- **Mono-only.** All UI text is `Share Tech Mono` (`--font-mono`). Never switch to sans-serif "for readability." Inter is the fallback, not a substitute.
- **Flat by default.** No shadows anywhere. Depth comes from `bg-primary → bg-secondary → bg-tertiary` tonal layering.
- **CLASSIFIED watermark** + "CLASSIFIED" stamps are brand. The diagonal overlay on `App.tsx` (`App.module.css` `.classifiedWatermark`) is committed.
- **Anti-references (per `PRODUCT.md`):** not Stripe/Linear/Vercel-style SaaS, not neon cyberpunk pastiche, not beige cream warmth, not mobile-first. If a change could be confused with a generic productivity dashboard, it's wrong.
- **Accessibility stance** is "in-frame, on-brand." Real work: WCAG AA contrast (terminal green / white-on-black passes), visible focus rings, `prefers-reduced-motion` honored, keyboard nav through panel tabs and modal. Not "neutralize the aesthetic for compliance."

When working on frontend code, the `impeccable` design skill at `.github/skills/impeccable/SKILL.md` is available — invoke it for craft/audit/polish work, or for any new component that needs design judgment.

For any visual work (UI, the map, 3D models, screenshots or demo media): Make visuals look better.

---

## Deployment

- **Production**: https://narc-kart.vercel.app. The Vercel project `narc-kart` deploys every push through its GitHub integration (the older `narc-kart-v2` and `nk-dashboard` projects are being disconnected); no workflow or secrets needed. The root `vercel.json` builds `frontend/` and serves `frontend/dist/` (the Vercel projects use the repo root as their root directory). Vite `base` is `/`.

---

## Things there aren't

- **No test suite.** `package.json` has no `test` script; CI only builds and validates `data.json`. QA lives in `qa/` as markdown checklists (`functionality-tests.md`, `code-review-checklist.md`, etc.) — use them as a guide, not a runnable suite.
- **No lint config.** TypeScript strict mode is the only enforced guardrail (`tsconfig.json`: `strict`, `noUnusedLocals`, `noUnusedParameters`).
- **No Cursor / Copilot rules files** in the repo.
- **No mobile-first design.** The dashboard is desktop ambient viewing; mobile is best-effort.

---

## Things to know that aren't obvious

- `frontend/public/data.json` is committed and is the only data the site reads. The daily job appends to it.
- Drug types are `heroin`, `cocaine`, `meth`, `mephedrone` (MD), `ketamine`, `mdma`, `cannabis`, `opium`, `methaqualone`, `other`. Adding one touches `types/index.ts` (`DrugType`), the updater (`VALID_DRUGS`, `DRUG_PATTERNS`), `data/drugIntel.ts` (a card whose every line cites a public source), `FilterPanel.tsx` and `LAB_MODEL` in `map/FlatMap.ts`.
- `drug_seizures_india.json` at repo root is an older 2,759-record dataset (many UNODC rows geocoded to the centre of India). Nothing reads it.
- The map's outline files (`countries-50m.json`, `map/india-districts.topojson`) are imported with `?url` in `map/mapFiles.ts`, so both are hashed `/assets` files with the long cache, and a plugin in `vite.config.ts` preloads them from `index.html`. Bust models and crop landmarks are built the first time they open (`fill()` in `FlatMap.ts`), not at load. Which maps show bust models at all is `HAS_MODELS` in `FlatMap.ts`; a bust's label comes from the record (`kindOf`), never from its model. The opening WORLD camera is `worldView()` in `FlatMap.ts`.
- `useApi.ts` passes an `isMounted` guard into `load()` to avoid setState-after-unmount. Keep that pattern if you add fetches.
- The 1-hour localStorage cache (`narc_kart_cache`) is what makes the dashboard load instantly on repeat visits and surface the `OfflineBadge` when the network drops mid-session. The cache is the offline story — don't bypass it.
- `AppContext.tsx` exists but `App.tsx` uses local state. If you reach for global state, decide first whether to wire it through the context or add a new hook.
- Several sibling agents/tools have left scratchpads: `.mavis/audit/` (audits), `.impeccable/` (design state), `.opencode/` (older skills). Useful as background, not as the source of truth.
