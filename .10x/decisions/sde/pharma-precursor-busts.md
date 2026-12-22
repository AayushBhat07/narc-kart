# SDE: pharma-precursor-busts

Built:
- `scripts/update_data.py`: `pharma` / `precursor` types, `COUNT` parser (lakh/crore, up to 3 words before the unit, money ignored), `drugName`, `count`/`unit`, `has_haul` in `is_valid`, count-aware dedupe, 7 new searches.
- `scripts/test_update_data.py` (11 cases), run in CI.
- `frontend/src/utils/haul.ts`: `formatHaul`, `formatHaulShort`, `formatGroupHaul`, `haulWeight` (severity scale: 500 units ≈ 1 "kg", litres 1:1; never summed), `drugLabel`.
- Every single-haul display uses the helpers; kg totals untouched.
- Intel cards for pharma (codeine row from S.O. 1055(E)) and precursor (RCS Order 2013, no quantities table).
- Backfill: 7 hand-checked busts (Nov–Dec 2026) + DRI alprazolam lab retyped to pharma. Khordha, Tharad added to cities.json.

Debt / known:
- A headline with kg of one drug and counts of another keeps only the weighed drug.
- Busts ranking mixes kg and the count severity scale.
