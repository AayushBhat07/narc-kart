#!/usr/bin/env python3
"""World seizures: UNODC's Individual Drug Seizures (IDS) → frontend/public/data_world.json.

UNODC publishes the seizures governments report to it, one row per seizure,
as Excel files on its Drugs Monitoring Platform (https://dmp.unodc.org/downloadIDS).
The data may be copied freely with credit to the UNODC Drugs Monitoring Platform.

This script downloads the latest period's file, keeps the big busts (10 kg or
more, or 10,000+ tablets), maps each drug onto the site's drug types, places
every bust on its city with the open GeoNames city list (the `cities.json` npm
package, CC BY 4.0; region or country centre when the city isn't found), and
adds per-country totals of everything reported.

    python scripts/update_world.py                  # download and write
    python scripts/update_world.py --file IDS.xlsx  # use a downloaded file
    python scripts/update_world.py --dry-run        # print, don't write

Needs openpyxl. The city list is read from --cities, or downloaded from npm.
"""
import argparse
import hashlib
import io
import json
import re
import sys
import tarfile
import unicodedata
import urllib.request
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "frontend" / "public" / "data_world.json"
COUNTRIES = ROOT / "scripts" / "data" / "countries.json"

IDS_PAGE = "https://dmp.unodc.org/downloadIDS"
CITIES_NPM = "https://registry.npmjs.org/cities.json/-/cities.json-1.1.67.tgz"
UA = {"User-Agent": "narc-kart-data-updater"}

MIN_KG = 10.0
MIN_TABLETS = 10_000
# Above this a row is almost surely a unit mix-up (tablets or grams typed as kg):
# the biggest real single seizures are around 20 tonnes. Such rows are left out.
MAX_KG = 50_000
# Busts on or after this date go on the map; totals cover the whole file.
DEFAULT_SINCE = "2025-01-01"


# ── Download ─────────────────────────────────────────────────────────────

def get(url: str, timeout: int = 120) -> bytes:
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def latest_ids_urls() -> list[str]:
    """The newest IDS period file, e.g. IDS-data-2023-2026.xlsx, in every spelling the page links."""
    html = get(IDS_PAGE).decode("utf-8", "replace")
    links = sorted(set(re.findall(r'href="([^"]*IDS-data-(\d{4})[-_](\d{2,4})[^"]*\.xlsx)"', html)), key=lambda m: (m[1], m[2]))
    if not links:
        raise SystemExit("No IDS file linked on the download page: has it moved?")
    newest = (links[-1][1], links[-1][2])
    urls = [m[0] for m in links if (m[1], m[2]) == newest]
    full = [u if u.startswith("http") else "https://dmp.unodc.org" + u for u in urls]
    # The page links each file twice; one of the two paths is dead. Try dmp.local first: it's the one that serves.
    return sorted(full, key=lambda u: "dmp.local" not in u)


def download_ids() -> tuple[bytes, str]:
    errors = []
    for url in latest_ids_urls():
        try:
            data = get(url, timeout=600)
            if data[:2] == b"PK":  # an xlsx is a zip
                return data, url
            errors.append(f"{url}: not an xlsx")
        except Exception as e:  # noqa: BLE001 - report every failed spelling
            errors.append(f"{url}: {e}")
    raise SystemExit("IDS download failed:\n  " + "\n  ".join(errors))


def load_cities(path: str | None):
    """GeoNames places of 1,000+ people: {(iso2, name): [(lat, lon, admin1)]} plus admin1 names."""
    if path:
        base = Path(path)
        cities = json.loads((base / "cities.json").read_text())
        admin1 = json.loads((base / "admin1.json").read_text())
    else:
        tar = tarfile.open(fileobj=io.BytesIO(get(CITIES_NPM)), mode="r:gz")
        read = lambda n: json.loads(tar.extractfile(f"package/{n}").read())  # noqa: E731
        cities, admin1 = read("cities.json"), read("admin1.json")
    by_name = defaultdict(list)
    by_admin = defaultdict(list)
    for c in cities:
        lat, lon = float(c["lat"]), float(c["lng"])
        by_name[(c["country"], norm(c["name"]))].append((lat, lon, c["admin1"]))
        by_admin[(c["country"], c["admin1"])].append((lat, lon))
    admin_names = defaultdict(dict)  # iso2 → {normalised name: code}
    for a in admin1:
        iso2, code = a["code"].split(".", 1)
        admin_names[iso2][norm(a["name"])] = code
    centres = {k: (sum(p[0] for p in v) / len(v), sum(p[1] for p in v) / len(v)) for k, v in by_admin.items()}
    return by_name, admin_names, centres


# ── Cleaning ─────────────────────────────────────────────────────────────

def norm(s: str) -> str:
    """Lower case, no accents or punctuation: 'G. Kazan' and 'Kazań' both → 'kazan'."""
    s = unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"\(.*?\)", " ", s)
    # Russian-style settlement prefixes: "G.O. Odintsovo", "Chudovskiy Rayon D. Syabrenitsy" → the settlement.
    s = re.sub(r"(^|\s)st\.\s*", r"\1saint ", s)
    m = re.search(r"(?:^|\s)(?:g\.o|r\.p|pgt|pos|gor|rp|d|s|p|g)\.\s*(.+)$", s)
    if m:
        s = m.group(1)
    s = re.sub(r"^(city of|municipality of|town of)\s+", "", s.strip())
    s = re.sub(r"\b(city|municipality|district|province|region|governorate|oblast|state)\b", " ", s)
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


UNKNOWN = {"", "data not available", "unknown", "n a", "na", "none", "not available", "other"}

# (pattern on UNODC's drug name, site drug type). First match wins.
DRUG_RULES = [
    (r"precursor|acetic|ephedrine|pseudoephedrine|p2np|phenyl-2|safrole|piperonal|anhydride|\bbmk\b|\bpmk\b|potassium permanganate", "precursor"),
    (r"mephedrone|4-mmc", "mephedrone"),
    (r"methamphetamine", "meth"),
    (r"\bmdma\b|ecstasy|\bmda\b", "mdma"),
    (r"ketamine", "ketamine"),
    (r"methaqualone|mandrax", "methaqualone"),
    (r"heroin", "heroin"),
    (r"opium|morphine|poppy", "opium"),
    (r"coca|crack", "cocaine"),
    (r"cannabis|marijuana|hashish|\bthc\b", "cannabis"),
    (r"tramadol|pregabalin|diazepam|alprazolam|clonazepam|codeine|methadone|oxycodone|fentanyl|benzodiazepine|"
     r"flunitrazepam|zolpidem|phenobarbital|buprenorphine|subutex|pharmaceutical|sedative|tranquilli", "pharma"),
]


def drug_type(name: str) -> str:
    n = name.lower()
    for pattern, kind in DRUG_RULES:
        if re.search(pattern, n):
            return kind
    return "other"


def short_drug_name(name: str) -> str:
    """'Cocaine hydrochloride (HCl, powder cocaine)' → 'cocaine hydrochloride'."""
    return re.sub(r"\s*\(.*?\)", "", name).strip().lower()


def haul(unit: str, qty) -> tuple[float, int | None, str | None]:
    """(kg, count, count unit). Litres count 1 kg each, as UNODC does; tablets stay a count."""
    try:
        q = float(str(qty).replace(",", ""))
    except ValueError:
        return 0.0, None, None
    u = (unit or "").lower()
    if u == "kg":
        return q, None, None
    if u == "g":
        return q / 1000, None, None
    if u in ("lt", "l", "litre", "liter"):
        return q, None, None
    if u.startswith("tablet") or u == "pill":
        return 0.0, int(q), "tablets"
    return 0.0, None, None  # plants, seeds, "units": not comparable


def clean(v) -> str:
    s = str(v or "").strip()
    return "" if norm(s) in UNKNOWN else s.replace("&#039;", "'")


# ── Geocoding ────────────────────────────────────────────────────────────

class Geocoder:
    def __init__(self, by_name, admin_names, centres, countries):
        self.by_name, self.admin_names, self.centres, self.countries = by_name, admin_names, centres, countries
        self.memo = {}
        self.hits = defaultdict(int)

    def place(self, iso3: str, city: str, region: str):
        """(lat, lon, precision): 'city', 'region' or 'country'; None if the country is unknown."""
        key = (iso3, city, region)
        if key not in self.memo:
            self.memo[key] = self._place(iso3, city, region)
        res = self.memo[key]
        self.hits[res[2] if res else "none"] += 1
        return res

    def _admin_code(self, iso2: str, region: str):
        names = self.admin_names.get(iso2, {})
        r = norm(region)
        if not r:
            return None
        if r in names:
            return names[r]
        # "Lombardia" vs "Lombardy", "Respublika Tatarstan" vs "Tatarstan": a word-overlap match.
        words = set(r.split()) - {"respublika", "republic", "of", "the"}
        best = max(names.items(), key=lambda kv: len(words & set(kv[0].split())), default=None)
        if best and words & set(best[0].split()):
            return best[1]
        return None

    def _place(self, iso3: str, city: str, region: str):
        c = self.countries.get(iso3)
        if not c:
            return None
        iso2 = c["iso2"]
        admin = self._admin_code(iso2, region)
        cands = self.by_name.get((iso2, norm(city)), []) if city else []
        # The region is often the city's English name: "Antwerpen" in "Antwerp", "Praha" in "Prague".
        if not cands and region:
            cands = self.by_name.get((iso2, norm(region)), [])
        if cands:
            in_region = [x for x in cands if admin and x[2] == admin]
            lat, lon, _ = (in_region or cands)[0]
            return round(lat, 4), round(lon, 4), "city"
        if admin and (iso2, admin) in self.centres:
            lat, lon = self.centres[(iso2, admin)]
            return round(lat, 4), round(lon, 4), "region"
        return c["lat"], c["lon"], "country"


# ── Main ─────────────────────────────────────────────────────────────────

def read_rows(xlsx: bytes):
    import openpyxl  # noqa: PLC0415 - only this script needs it

    wb = openpyxl.load_workbook(io.BytesIO(xlsx), read_only=True)
    for ws in wb.worksheets:
        if not re.fullmatch(r"\d{4}", ws.title.strip()):
            continue  # "Drug list and Measurement Units"
        rows = ws.iter_rows(values_only=True)
        header = [str(h or "").strip().lower() for h in next(rows)]
        col = {name: header.index(name) for name in header}
        for r in rows:
            if r and r[col["country/territory of seizure"]]:
                yield {k: r[i] for k, i in col.items()}


def record_id(r: dict) -> str:
    raw = "|".join(str(r.get(k, "")) for k in ("date", "iso3", "city", "region", "drugName", "quantityKg", "count", "place", "transport"))
    return "UN-" + hashlib.sha1(raw.encode()).hexdigest()[:12]


def build(rows, geo: Geocoder, since: str):
    seizures, seen, outliers = [], set(), []
    totals = defaultdict(lambda: {"name": "", "years": defaultdict(lambda: {"seizures": 0, "kg": 0.0})})
    for row in rows:
        d = row["seizure date"]
        day = d.date().isoformat() if isinstance(d, datetime) else str(d)[:10]
        iso3 = clean(row["iso3"]).upper()
        country = clean(row["country/territory of seizure"])
        drug = clean(row["drug/substance"])
        if not (iso3 and drug and re.fullmatch(r"\d{4}-\d{2}-\d{2}", day)):
            continue
        kg, count, unit = haul(row["measurement unit"], row["quantity seized"])
        if kg > MAX_KG:
            outliers.append(f"{day} {country} {drug}: {kg:,.0f} kg")
            continue
        t = totals[iso3]
        t["name"] = country
        y = t["years"][day[:4]]
        y["seizures"] += 1
        y["kg"] += kg
        if day < since or not (kg >= MIN_KG or (count or 0) >= MIN_TABLETS):
            continue
        city, region = clean(row["city"]), clean(row["administrative region"])
        where = geo.place(iso3, city, region)
        if not where:
            continue
        rec = {
            "country": country, "iso3": iso3, "city": city or region or country, "region": region,
            "lat": where[0], "lon": where[1], "geo": where[2],
            "drugType": drug_type(drug), "drugName": short_drug_name(drug),
            "quantityKg": round(kg, 3), "date": day,
            "place": clean(row["physical seizure location"]),
            "transport": clean(row["trafficking mode of transportation"]),
        }
        if count:
            rec["count"], rec["unit"] = count, unit
        rec["id"] = record_id(rec)
        if rec["id"] in seen:
            continue  # the same row reported twice
        seen.add(rec["id"])
        seizures.append(rec)
    seizures.sort(key=lambda r: (r["date"], r["quantityKg"]), reverse=True)
    if outliers:
        print(f"left out {len(outliers)} rows over {MAX_KG:,} kg (unit mix-ups?):\n  " + "\n  ".join(outliers[:20]))
    countries = {
        k: {"name": v["name"], "n3": geo.countries.get(k, {}).get("n3", ""), "years": {y: {"seizures": s["seizures"], "kg": round(s["kg"], 1)} for y, s in sorted(v["years"].items())}}
        for k, v in sorted(totals.items())
    }
    return seizures, countries


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--file", help="a downloaded IDS .xlsx instead of fetching it")
    ap.add_argument("--cities", help="folder with cities.json + admin1.json (the cities.json npm package)")
    ap.add_argument("--since", default=DEFAULT_SINCE, help=f"first day of busts kept for the map (default {DEFAULT_SINCE})")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    if args.file:
        xlsx, url = Path(args.file).read_bytes(), args.file
    else:
        xlsx, url = download_ids()
    print(f"IDS file: {url} ({len(xlsx) / 1e6:.1f} MB)")

    countries = json.loads(COUNTRIES.read_text())["countries"]
    geo = Geocoder(*load_cities(args.cities), countries)
    seizures, totals = build(read_rows(xlsx), geo, args.since)

    if not seizures:
        raise SystemExit("No busts parsed: refusing to write an empty file.")
    old = json.loads(OUT.read_text()) if OUT.exists() else None
    if old and len(seizures) < 0.5 * len(old.get("seizures", [])):
        raise SystemExit(f"Only {len(seizures)} busts vs {len(old['seizures'])} before: refusing to shrink by half.")

    precision = {k: v for k, v in geo.hits.items()}
    by_type = defaultdict(int)
    for s in seizures:
        by_type[s["drugType"]] += 1
    last = max(s["date"] for s in seizures)
    out = {
        "source": "UNODC Drugs Monitoring Platform, Individual Drug Seizures (government reported)",
        "sourceUrl": IDS_PAGE,
        "file": url.rsplit("/", 1)[-1],
        "places": "GeoNames via the cities.json package (CC BY 4.0); geo = city, region or country centre",
        "minKg": MIN_KG,
        "minTablets": MIN_TABLETS,
        "since": args.since,
        "lastSeizure": last,
        "seizures": seizures,
        "countries": totals,
    }
    print(f"{len(seizures)} busts since {args.since} (latest {last}) in {len({s['iso3'] for s in seizures})} countries; "
          f"totals for {len(totals)} countries")
    print(f"placed by: {precision}")
    print(f"drug types: {dict(sorted(by_type.items(), key=lambda kv: -kv[1]))}")

    if args.dry_run:
        return
    text = json.dumps(out, ensure_ascii=False, separators=(",", ":"))
    if old and {k: v for k, v in old.items() if k != "fetchedAt"} == out:
        print("No change.")
        return
    out["fetchedAt"] = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"wrote {OUT.relative_to(ROOT)} ({len(text) / 1e6:.2f} MB)")


if __name__ == "__main__":
    sys.exit(main())
