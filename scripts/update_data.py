#!/usr/bin/env python3
"""
Daily data updater for Narc Kart.

Pulls recent Indian drug-seizure headlines from Google News RSS, keeps only
the ones that name a drug, a quantity and a known Indian city, and MERGES
them into frontend/public/data.json. Existing records are never dropped.

Standard library only, so the GitHub Action needs no pip install.

    python scripts/update_data.py            # update data.json in place
    python scripts/update_data.py --dry-run  # print what would be added
    python scripts/update_data.py --reclean  # also re-check existing records:
                                             # drug type, agency, non-seizures, duplicates
"""

import argparse
import email.utils
import hashlib
import html
import json
import re
import sys
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_FILE = ROOT / "frontend" / "public" / "data.json"
CITIES_FILE = Path(__file__).resolve().parent / "data" / "cities.json"

QUERIES = [
    "drugs seized kg India",
    "heroin seized kg",
    "ganja seized kg",
    "cocaine seized kg India",
    "mephedrone seized kg",
    "methamphetamine seized kg India",
    "charas seized kg",
    "NCB seizure kg",
    "opium poppy husk seized kg",
    "chitta seized kg",
    "ketamine seized kg",
    "MD drugs factory busted",
    "drug manufacturing unit busted kg",
    "codeine syrup seized",
    "cough syrup bottles seized",
    "CBCS bottles seized",
    "tramadol tablets seized",
    "alprazolam tablets seized",
    "Operation Vajra seized",
    "ephedrine seized",
    "pseudoephedrine seized",
    "acetic anhydride seized",
    "precursor chemicals seized drugs kg",
]
RSS_URL = "https://news.google.com/rss/search?q={q}+when:7d&hl=en-IN&gl=IN&ceid=IN:en"
USER_AGENT = "Mozilla/5.0 (compatible; NarcKartBot/1.0; +https://github.com/AayushBhat07/narc-kart)"

# Order matters: more specific phrases first.
DRUG_PATTERNS = [
    (r"\bbrown sugar\b|\bsmack\b|\bheroin\b|\bchitta\b", "heroin"),
    (r"\bcocaine\b", "cocaine"),
    # MD is mephedrone in Indian reporting; uppercase only, so "md" in other words doesn't count.
    (r"\bmephedrone\b|\bmeow meow\b|\bmd drugs?\b|(?-i:\bMD\b)", "mephedrone"),
    (r"\bketamine\b", "ketamine"),
    (r"\bmethamphetamine\b|\bmeth\b|\byaba\b|\bice\b", "meth"),
    (r"\bmdma\b|\becstasy\b", "mdma"),
    (r"\bganja\b|\bcannabis\b|\bmarijuana\b|\bcharas\b|\bhashish\b|\bhash oil\b|\bbhang\b|\bweed\b", "cannabis"),
    (r"\bopium\b|\bpoppy husk\b|\bpoppy straw\b|\bdoda post\b|\bafeem\b", "opium"),
    (r"\bpseudo-?ephedrine\b|\bephedrine\b|\bacetic anhydride\b|\bprecursors?\b", "precursor"),
    (r"\bcodeine\b|\bcough syrups?\b|\bCBCS\b|\btramadol\b|\balprazolam\b|\bnitrazepam\b|\bpregabalin\b|"
     r"\btapentadol\b|\bbuprenorphine\b|\bpentazocine\b|\bpharma(ceutical)? drugs?\b|"
     r"\bnarcotic (tablets?|capsules?|injections?|syrups?)\b|\bintoxicant (tablets?|capsules?)\b", "pharma"),
    (r"\bamphetamine\b|\bnarcotic tablets?\b|\bdrugs?\b|\bnarcotics?\b|\bcontraband\b", "other"),
]

# Not a seizure: drugs destroyed after earlier cases, court or ED filings,
# and running totals ("seized 5 kg in 2026", "in October", "in 32 cases").
NOT_A_SEIZURE = re.compile(
    r"\bdestroy(s|ed|ing)?\b|\bdestruction\b|\bincinerat|\bdispos(al|ed|es)\b|\bburnt\b|\u0928\u0937\u094d\u091f|"
    r"\bfiles? (complaint|chargesheet)|\bchargesheet\b|"
    r"\b(?:in|during) (?:20\d\d|(?:january|february|march|april|may|june|july|august|"
    r"september|october|november|december))\s*[,;]|\bso far (?:this|in)\b|\bsince january\b|\bthis year\b|"
    r"\bin \d+ cases\b",
    re.I,
)

# Who made the bust, from the headline. More specific names first; the
# outlet that published the story stays in sourceName.
AGENCIES = [
    (r"\bNCB\b|narcotics control bureau", "NCB"),
    (r"\bDRI\b|directorate of revenue intelligence", "DRI"),
    (r"\bBSF\b|border security force", "BSF"),
    (r"coast ?guard|\bICG\b", "Coast Guard"),
    (r"\bnavy\b", "Navy"),
    (r"assam rifles", "Assam Rifles"),
    (r"\bCISF\b", "CISF"),
    (r"\bSSB\b|sashastra seema bal", "SSB"),
    (r"\bITBP\b", "ITBP"),
    (r"\bRPF\b|\bGRP\b|railway police", "Railway Police"),
    (r"\bcustoms\b", "Customs"),
    (r"\bANTF\b|anti-?narcotics task force", "ANTF"),
    (r"\bATS\b|anti-?terrorism squad", "ATS"),
    (r"\bSTF\b|special task force", "STF"),
    (r"\bexcise\b", "Excise"),
    (r"crime branch", "Crime Branch"),
    (r"\bpolice\b|\bcops?\b|\bSSP\b|\bSP\b|\bANC\b|anti-?narcotics? (cell|unit|squad)|\bSMC\b|cordon and search", "Police"),
]
UNKNOWN_AGENCY = "Not stated"


def parse_agency(text: str, state: str = "") -> str:
    for pattern, name in AGENCIES:
        if re.search(pattern, text, re.I):
            # Police forces are run by the states: "Punjab Police", "Delhi Police".
            return f"{state} Police" if name == "Police" and state else name
    return UNKNOWN_AGENCY

# Headlines that mention a raid but aren't drug seizures.
EXCLUDE = re.compile(
    r"corruption|disproportionate|assets|gold|liquor|cash seized|hawala|"
    r"illegal arms|sand mining|red sanders|ivory|wildlife|gutka|tobacco|"
    r"\bcricket\b|\belection\b|\bed raid",
    re.I,
)

# Indian grouping too: "5,17,000 gm" is 517 kg, not 17.
QTY = re.compile(
    r"(?<![\d,.])(\d{1,3}(?:,\d{2,3})+|\d+(?:\.\d+)?)\s*(?:-\s*)?"
    r"(kgs?|kilograms?|kilos?|tonnes?|tons?|quintals?|grams?|gms?|g)\b",
    re.I,
)

# Pharma hauls are counted, not weighed: "42,960 bottles", "1.2 crore tablets",
# "12240 tramadol tablets". Up to three words may sit between number and unit.
COUNT = re.compile(
    r"(?<![\w.])(\d{1,3}(?:,\d{2,3})+|\d+(?:\.\d+)?)\s*(lakh|lac|crore|million)?\s+"
    r"((?:(?!worth\b|rs\b|rupees\b|lakh\b|crore\b)[a-z-]+,?\s+){0,3}?)"
    r"(bottles?|tablets?|pills?|capsules?|strips?|injections?|vials?|ampoules?|litres?|liters?|ltrs?)\b",
    re.I,
)
COUNT_UNIT = {"bottle": "bottles", "tablet": "tablets", "pill": "tablets", "capsule": "capsules",
              "strip": "strips", "injection": "injections", "vial": "injections", "ampoule": "injections",
              "litre": "litres", "liter": "litres", "ltr": "litres"}
MULTIPLIER = {"lakh": 1e5, "lac": 1e5, "crore": 1e7, "million": 1e6}
COUNTED_DRUGS = {"pharma", "precursor"}

# The specific drug a pharma/precursor card names.
DRUG_NAMES = [
    (r"\bpseudo-?ephedrine\b", "pseudoephedrine"),
    (r"\bephedrine\b", "ephedrine"),
    (r"\bacetic anhydride\b", "acetic anhydride"),
    (r"\bcodeine\b|\bcough syrups?\b|\bCBCS\b", "codeine syrup"),
    (r"\btramadol\b", "tramadol"),
    (r"\balprazolam\b", "alprazolam"),
    (r"\bnitrazepam\b", "nitrazepam"),
    (r"\bpregabalin\b", "pregabalin"),
    (r"\btapentadol\b", "tapentadol"),
    (r"\bbuprenorphine\b", "buprenorphine"),
    (r"\bpentazocine\b", "pentazocine"),
]

INDIA_BBOX = (6.0, 37.5, 68.0, 97.5)  # lat_min, lat_max, lon_min, lon_max
VALID_DRUGS = {"heroin", "cocaine", "meth", "mephedrone", "ketamine", "mdma", "cannabis", "opium",
               "pharma", "precursor", "other"}
VALID_UNITS = set(COUNT_UNIT.values())


# Other names headlines use for cities in cities.json (new name -> listed name).
CITY_ALIASES = {
    "bengaluru": "bangalore", "gurugram": "gurgaon", "mysuru": "mysore", "mangaluru": "mangalore",
    "belagavi": "belgaum", "kalaburagi": "gulbarga", "vizag": "visakhapatnam", "cochin": "kochi",
    "prayagraj": "allahabad", "baroda": "vadodara", "bombay": "mumbai", "calcutta": "kolkata",
    "madras": "chennai", "shivamogga": "shimoga", "tumakuru": "tumkur", "ballari": "bellary",
    "vijayapura": "bijapur",
}


def load_cities():
    cities = json.loads(CITIES_FILE.read_text(encoding="utf-8"))["cities"]
    by_name = {}
    for c in cities:
        by_name.setdefault(c["name"].lower(), c)
    names = dict(by_name)
    for alias, listed in CITY_ALIASES.items():
        if listed in by_name and alias not in names:
            names[alias] = by_name[listed]
    # Longest names first so "Navi Mumbai" wins over "Mumbai".
    return [
        (re.compile(rf"\b{re.escape(key)}\b", re.I), c)
        for key, c in sorted(names.items(), key=lambda kv: -len(kv[0]))
    ]


def fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=30) as resp:  # TLS verified by default
        return resp.read()


def parse_quantity(text: str):
    best = None
    for num, unit in QTY.findall(text):
        qty = float(num.replace(",", ""))
        u = unit.lower()
        if u.startswith(("tonne", "ton")):
            qty *= 1000
        elif u.startswith("quintal"):
            qty *= 100
        elif u.startswith(("g", "gram")) and not u.startswith("k"):
            qty /= 1000
        if qty > 0 and (best is None or qty > best):
            best = qty
    return round(best, 3) if best else None


def parse_count(text: str):
    """Largest counted haul in the text, as (count, unit); None if there isn't one."""
    best = None
    for num, mult, _between, unit in COUNT.findall(text):
        n = float(num.replace(",", "")) * MULTIPLIER.get(mult.lower(), 1)
        u = COUNT_UNIT[re.sub(r"s$", "", unit.lower())]
        if n >= 1 and (best is None or n > best[0]):
            best = (int(round(n)), u)
    return best


def parse_drug_name(text: str):
    for pattern, name in DRUG_NAMES:
        if re.search(pattern, text, re.I):
            return name
    return None


def parse_drug(text: str):
    for pattern, drug in DRUG_PATTERNS:
        if re.search(pattern, text, re.I):
            return drug
    return None


def parse_city(text: str, cities):
    for rx, c in cities:
        if rx.search(text):
            return c
    return None


def clean_title(title: str) -> str:
    # Google News titles end with " - Publisher".
    return re.sub(r"\s+-\s+[^-]+$", "", html.unescape(title)).strip()


def item_to_record(item, cities):
    raw_title = item.findtext("title") or ""
    title = clean_title(raw_title)
    if not title or EXCLUDE.search(title) or NOT_A_SEIZURE.search(title):
        return None

    drug = parse_drug(title)
    qty = parse_quantity(title)
    # Weight wins; a pharma or precursor haul may be counted instead.
    counted = None if qty or drug not in COUNTED_DRUGS else parse_count(title)
    city = parse_city(title, cities)
    if not (drug and (qty or counted) and city):
        return None

    pub = item.findtext("pubDate")
    try:
        date = email.utils.parsedate_to_datetime(pub).date().isoformat()
    except Exception:
        date = datetime.now(timezone.utc).date().isoformat()

    source_el = item.find("source")
    source_name = (source_el.text if source_el is not None else "") or "News report"

    record = {
        "city": city["name"],
        "state": city["state"],
        "lat": city["lat"],
        "lon": city["lon"],
        "drugType": drug,
        "quantityKg": qty or 0,
        "date": date,
        "sourceName": source_name.strip(),
        "sourceUrl": item.findtext("link") or "",
        "agency": parse_agency(title, city["state"]),
        "description": title[:300],
        "images": [],
    }
    if drug in COUNTED_DRUGS:
        record["drugName"] = parse_drug_name(title) or drug
    if counted:
        record["count"], record["unit"] = counted
    key = f"{record['date']}|{record['city']}|{record['drugType']}|{haul_key(record)}"
    record["id"] = "sz-" + hashlib.md5(key.encode()).hexdigest()[:8]
    record["caseNo"] = f"NK-{date[:4]}-{record['id'][3:9].upper()}"
    return record


def haul_key(r) -> str:
    return f"{r['count']} {r['unit']}" if r.get("count") else str(r["quantityKg"])


def has_haul(r) -> bool:
    """Weighed (quantityKg > 0) or, for pharma and precursors, counted."""
    if isinstance(r.get("quantityKg"), (int, float)) and r["quantityKg"] > 0:
        return "count" not in r and "unit" not in r
    return (
        r.get("drugType") in COUNTED_DRUGS
        and isinstance(r.get("count"), int) and not isinstance(r["count"], bool) and r["count"] > 0
        and r.get("unit") in VALID_UNITS
        and r.get("quantityKg") == 0
    )


def is_http_url(u) -> bool:
    """Only plain http(s) URLs may reach the site's <a href> / <img src>."""
    if not isinstance(u, str) or re.fullmatch(r"https?://[^\s/]+\.[^\s/]+(/\S*)?", u) is None:
        return False
    parts = urllib.parse.urlsplit(u)
    return parts.scheme in ("http", "https") and bool(parts.netloc)


def is_traceable(u) -> bool:
    """A link that leads to the story itself. Early hand-made placeholder
    records pointed at a police homepage or at an invented path such as
    /meth-0.3441490484665608; nobody can check those."""
    if not is_http_url(u):
        return False
    path = urllib.parse.urlsplit(u).path.strip("/")
    return bool(path) and re.search(r"-0\.\d{6,}$", path) is None


def is_valid(r) -> bool:
    lat_min, lat_max, lon_min, lon_max = INDIA_BBOX
    try:
        return (
            r["drugType"] in VALID_DRUGS
            and has_haul(r)
            and (r.get("drugName") is None or (isinstance(r["drugName"], str) and len(r["drugName"]) <= 40))
            and lat_min <= float(r["lat"]) <= lat_max
            and lon_min <= float(r["lon"]) <= lon_max
            and re.fullmatch(r"\d{4}-\d{2}-\d{2}", r["date"]) is not None
            and is_traceable(r.get("sourceUrl"))
            and isinstance(r.get("images", []), list)
            and all(is_http_url(u) for u in r.get("images", []))
            and len(r.get("description") or "") <= 600
        )
    except (KeyError, TypeError, ValueError):
        return False


def same_qty(a: float, b: float) -> bool:
    """6.44 and 6.447 kg, or 1,100 and 1,102 kg, are the same haul rounded differently."""
    return abs(a - b) <= max(0.05, 0.02 * max(a, b))


def same_story(a, b) -> bool:
    """Two links to the same article. A bare site address (older hand-entered
    records point at a police homepage) says nothing."""
    return bool(a) and a == b and len(urllib.parse.urlsplit(a).path.strip("/")) > 0


def same_haul(a, b) -> bool:
    if a.get("count") or b.get("count"):
        return a.get("unit") == b.get("unit") and same_qty(a.get("count") or 0, b.get("count") or 0)
    return same_qty(a.get("quantityKg") or 0, b.get("quantityKg") or 0)


def same_drug(a: str, b: str) -> bool:
    # Outlets name the same haul differently: "100 kg MD" vs "100 kg of drugs".
    return a == b or "other" in (a, b) or {a, b} == {"meth", "mephedrone"}


# A big haul in one city is one case however each outlet rounds it
# ("517 kg", "499 kg", "99 kg of MDMA and chemicals").
BIG_KG = 50


def same_big_case(a, b) -> bool:
    return (
        a["drugType"] == b["drugType"] != "other"
        and max(a.get("quantityKg") or 0, b.get("quantityKg") or 0) >= BIG_KG
        # a 1 kg bust next to yesterday's 60 kg one is its own case
        and min(a.get("quantityKg") or 0, b.get("quantityKg") or 0) >= 0.15 * max(a.get("quantityKg") or 0, b.get("quantityKg") or 0)
        and abs((datetime.fromisoformat(a["date"]) - datetime.fromisoformat(b["date"])).days) <= 2
    )


def is_duplicate(r, existing) -> bool:
    """The same seizure reported twice: same story URL, or same city, a matching
    drug and quantity within 4 days, or the same big case (same_big_case)."""
    d = datetime.fromisoformat(r["date"])
    for e in existing:
        if e["id"] == r["id"] or (same_story(e.get("sourceUrl"), r.get("sourceUrl"))):
            return True
        if (
            e["city"] == r["city"]
            and same_drug(e["drugType"], r["drugType"])
            and same_haul(e, r)
            and abs((datetime.fromisoformat(e["date"]) - d).days) <= 4
        ) or (e["city"] == r["city"] and same_big_case(e, r)):
            return True
    return False


def reclean(records):
    """Apply today's rules to records already in data.json. Prints every change.

    - drops records whose link can't be followed to a story (is_traceable);
    - drops destruction events, filings and running totals (NOT_A_SEIZURE);
    - gives 'other' a specific drug when the headline names one, and splits
      mephedrone out of meth;
    - takes the agency from the headline where the outlet's name stood in for it;
    - drops later copies of the same seizure (keeps the one with the more
      specific drug type, then the earlier record).
    """
    kept, dropped = [], 0
    specific = lambda x: 0 if x["drugType"] == "other" else 1
    # Biggest first within a day, so a case keeps its fullest report.
    for x in sorted(records, key=lambda x: (-specific(x), x["date"], -(x.get("quantityKg") or 0), x["id"])):
        text = x.get("description") or ""
        if not is_traceable(x.get("sourceUrl")):
            print(f"- no source       {x['id']}  {x.get('sourceUrl')}")
            dropped += 1
            continue
        q = parse_quantity(text)
        if q and not x.get("count") and q != x.get("quantityKg") and q > (x.get("quantityKg") or 0):
            print(f"~ {x.get('quantityKg')} kg -> {q} kg  {x['id']}  {text[:70]}")
            x["quantityKg"] = q
        if NOT_A_SEIZURE.search(text):
            print(f"- not a seizure   {x['id']}  {text[:90]}")
            dropped += 1
            continue
        drug = parse_drug(text)
        if drug and drug != x["drugType"] and (
            (x["drugType"] == "other" and drug != "other") or drug in ("mephedrone", "ketamine")
        ):
            print(f"~ {x['drugType']:>9} -> {drug:<10} {x['id']}  {text[:80]}")
            x["drugType"] = drug
        if x["drugType"] in COUNTED_DRUGS and not x.get("drugName"):
            x["drugName"] = parse_drug_name(text) or x["drugType"]
        # Older records carry the outlet's name as the agency; real ones stay.
        if not x.get("agency") or x["agency"] == x.get("sourceName"):
            x["agency"] = parse_agency(text, x.get("state", ""))
        if is_duplicate({**x, "id": None}, kept):
            print(f"- duplicate       {x['id']}  {text[:90]}")
            dropped += 1
            continue
        kept.append(x)
    print(f"reclean: {dropped} dropped, {len(kept)} kept")
    order = {id(x): i for i, x in enumerate(records)}
    return sorted(kept, key=lambda x: order[id(x)])  # file order unchanged: small diffs


def compute_stats(seizures):
    by_state, by_drug, by_month, by_loc = {}, {}, {}, {}
    week_ago = (datetime.now(timezone.utc) - timedelta(days=7)).date().isoformat()
    for s in seizures:
        by_state[s["state"]] = by_state.get(s["state"], 0) + 1
        by_drug[s["drugType"]] = by_drug.get(s["drugType"], 0) + 1
        by_month[s["date"][:7]] = by_month.get(s["date"][:7], 0) + 1
        loc = by_loc.setdefault((s["city"], s["state"]), {"count": 0, "kg": 0.0})
        loc["count"] += 1
        loc["kg"] += s.get("quantityKg") or 0
    top = sorted(by_loc.items(), key=lambda kv: (-kv[1]["count"], -kv[1]["kg"]))[:10]
    return {
        "total_seizures": len(seizures),
        "total_quantity_kg": round(sum(s.get("quantityKg") or 0 for s in seizures), 2),
        "raids_this_week": sum(1 for s in seizures if s["date"] >= week_ago),
        "by_state": dict(sorted(by_state.items(), key=lambda kv: -kv[1])),
        "by_drug_type": dict(sorted(by_drug.items(), key=lambda kv: -kv[1])),
        "by_month": dict(sorted(by_month.items())),
        "top_locations": [
            {"location": f"{c}, {st}", "city": c, "state": st, "count": v["count"], "kg": round(v["kg"], 2)}
            for (c, st), v in top
        ],
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--reclean", action="store_true", help="re-check existing records too (may remove some)")
    ap.add_argument("--offline", action="store_true", help="skip the news feeds")
    args = ap.parse_args()

    data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    existing = data["seizures"]
    if args.reclean:
        existing = reclean(existing)
    before = len(existing)
    cities = load_cities()

    added, failures = [], 0
    for q in ([] if args.offline else QUERIES):
        url = RSS_URL.format(q=urllib.parse.quote_plus(q))
        try:
            root = ET.fromstring(fetch(url))
        except Exception as e:  # one bad feed shouldn't sink the run
            failures += 1
            print(f"[warn] {q!r}: {e}", file=sys.stderr)
            continue
        for item in root.iter("item"):
            r = item_to_record(item, cities)
            if r and is_valid(r) and not is_duplicate(r, existing + added):
                added.append(r)

    if not args.offline and failures == len(QUERIES):
        sys.exit("All feeds failed; leaving data.json untouched.")

    for r in added:
        haul = f"{r['count']:>9} {r['unit']}" if r.get("count") else f"{r['quantityKg']:>9} kg"
        print(f"+ {r['date']} {r['city']:<15} {r['drugType']:<9} {haul}  {r['description'][:70]}")
    print(f"{len(added)} new, {before} existing")

    # The site marks records from the latest sweep as NEW.
    today = datetime.now(timezone.utc).date().isoformat()
    for r in added:
        r["addedAt"] = today

    merged = sorted(existing + added, key=lambda s: s["date"], reverse=True)
    assert len(merged) >= before, "refusing to shrink the dataset"

    if args.dry_run:
        return

    # Recompute stats every run: raids_this_week moves with the calendar.
    data["seizures"] = merged
    data["stats"] = compute_stats(merged)
    if added:
        data["lastUpdated"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    DATA_FILE.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
