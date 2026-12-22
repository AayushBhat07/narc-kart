# Pharma and precursor busts — design

**Date:** 2026-12-22 · **Status:** awaiting review · **Decided by aayush:** real counts, not kg estimates

## Problem
The daily updater already searches codeine syrup, tramadol, alprazolam and precursor chemicals, but:
- `QTY` only reads kg/g, so headlines like "42,960 bottles" or "1.2 crore tablets" are dropped.
- Anything that survives is typed `other`; ephedrine, pseudoephedrine and acetic anhydride aren't matched.
Result: 1 of 231 records is a pharma case.

## Data model
Two new `DrugType`s: `pharma`, `precursor`. Three optional fields on a record:

| field | example | notes |
|---|---|---|
| `drugName` | `"codeine syrup"`, `"tramadol"`, `"ephedrine"` | specific name shown on cards |
| `count` | `42960` | only when the haul is counted, not weighed |
| `unit` | `bottles` \| `tablets` \| `capsules` \| `strips` \| `injections` \| `litres` | goes with `count` |

- A counted haul has `quantityKg: 0`; a weighed one (most precursors) keeps `quantityKg` and no `count`.
- A record is valid if `quantityKg > 0` **or** (`count > 0` and `unit` set).
- Kg totals stay weight-only: counted hauls add 0 kg but still count as busts.

## Updater (`scripts/update_data.py`)
- `COUNT` regex: number (with `,`, `lakh`, `crore`) + unit word (bottles, tablets, capsules, strips, injections, vials, litres). Weight wins when a headline has both.
- New patterns before `other`: `pharma` (codeine/cough syrup/CBCS, tramadol, alprazolam, nitrazepam, pregabalin, tapentadol, buprenorphine/injections, "narcotic tablets/capsules") and `precursor` (ephedrine, pseudoephedrine, acetic anhydride, "precursor chemicals").
- New queries: cough syrup bottles seized, CBCS seized, Operation Vajra, tramadol tablets seized, ephedrine seized, pseudoephedrine seized, acetic anhydride seized.
- Dedupe key uses `count|unit` when there's no kg.
- `--reclean` re-types existing `other` records that name a pharma/precursor drug.

## Site
- `types`: new types + fields. `formatHaul(r)` → "42,960 bottles" or "3.0 kg"; used wherever a single haul is printed (case file, busts list, popups, feed, terminal, city list on the map).
- Severity colour/size for counted hauls uses a count scale (e.g. ≥1 lakh units = top tier) instead of kg.
- Filter chips + colours for PHARMA and PRECURSOR; drug intel cards (NDPS Act schedule, sourced).
- Totals, compare, trending, agency: unchanged maths (kg), counted busts add to bust counts only.
- No new 3D model (models are set aside since #37).

## Backfill
Hand-checked real busts from Oct–Dec 2026 with story links, located with `cities.json`, through the same `is_valid`/`is_traceable` checks.

## Testing
- Updater: unit cases for count parsing ("42,960 bottles", "1.2 crore tablets", "5 lakh capsules", kg+bottles mixed) and typing.
- Build + `check-places.mjs` + screenshots of the case file, busts list and filter with the new types.

## Out of scope
Street value, per-drug 3D models, converting counts to kg.
