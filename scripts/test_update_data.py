"""Headline parsing checks for the daily updater: python3 scripts/test_update_data.py"""
import unittest
import xml.etree.ElementTree as ET

import update_data as u


def item(title, date="Thu, 18 Dec 2026 10:00:00 GMT"):
    return ET.fromstring(
        f"<item><title>{title} - Some Paper</title><link>https://example.com/news/story-123</link>"
        f"<pubDate>{date}</pubDate><source>Some Paper</source></item>"
    )


class Counts(unittest.TestCase):
    def test_plain_and_grouped(self):
        self.assertEqual(u.parse_count("Cough syrup racket busted, 42,960 bottles seized"), (42960, "bottles"))
        self.assertEqual(u.parse_count("NCB seizes 12240 tramadol tablets"), (12240, "tablets"))

    def test_lakh_crore(self):
        self.assertEqual(u.parse_count("Over 5 lakh tramadol, alprazolam tablets seized"), (500000, "tablets"))
        self.assertEqual(u.parse_count("CBN seizes 1.2 crore tramadol tablets"), (12000000, "tablets"))
        self.assertEqual(u.parse_count("Over 1 lakh codeine-based cough syrup bottles seized"), (100000, "bottles"))

    def test_money_is_not_a_count(self):
        self.assertIsNone(u.parse_count("Codeine syrup worth Rs 60 lakh seized"))
        self.assertEqual(u.parse_count("30,000 bottles of codeine syrup worth Rs 60 lakh seized"), (30000, "bottles"))

    def test_units(self):
        self.assertEqual(u.parse_count("500 litres of acetic anhydride seized"), (500, "litres"))
        self.assertEqual(u.parse_count("2,400 buprenorphine injections seized"), (2400, "injections"))


class Types(unittest.TestCase):
    def test_pharma_and_precursor(self):
        self.assertEqual(u.parse_drug("13,000 bottles of codeine-based syrup seized"), "pharma")
        self.assertEqual(u.parse_drug("Ahmedabad SOG seizes 5,050 cough syrup bottles"), "pharma")
        self.assertEqual(u.parse_drug("DRI seizes 50 kg ephedrine at airport"), "precursor")
        self.assertEqual(u.parse_drug_name("50 kg pseudoephedrine seized"), "pseudoephedrine")
        self.assertEqual(u.parse_drug_name("CBCS bottles seized in Tripura"), "codeine syrup")

    def test_specific_drugs_still_win(self):
        self.assertEqual(u.parse_drug("MD factory busted, ephedrine and 20 kg mephedrone seized"), "mephedrone")
        self.assertEqual(u.parse_drug("1060 kg charas and 12240 tramadol tablets seized"), "cannabis")


class Records(unittest.TestCase):
    cities = u.load_cities()

    def test_counted_record(self):
        r = u.item_to_record(item("Varanasi police seize 30,000 bottles of banned codeine syrup"), self.cities)
        self.assertIsNotNone(r)
        self.assertEqual((r["drugType"], r["drugName"], r["count"], r["unit"], r["quantityKg"]),
                         ("pharma", "codeine syrup", 30000, "bottles", 0))
        self.assertTrue(u.is_valid(r))

    def test_weight_wins(self):
        r = u.item_to_record(item("DRI seizes 50 kg ephedrine and 200 tablets in Mumbai"), self.cities)
        self.assertEqual((r["drugType"], r["quantityKg"], "count" in r), ("precursor", 50.0, False))
        self.assertTrue(u.is_valid(r))

    def test_counts_only_for_pharma(self):
        self.assertIsNone(u.item_to_record(item("Police seize 500 bottles of liquor-free drugs in Delhi"), self.cities))

    def test_invalid_hauls(self):
        r = u.item_to_record(item("Varanasi police seize 30,000 bottles of banned codeine syrup"), self.cities)
        self.assertFalse(u.is_valid({**r, "count": 0}))
        self.assertFalse(u.is_valid({**r, "unit": "crates"}))
        self.assertFalse(u.is_valid({**r, "drugType": "heroin"}))
        self.assertFalse(u.is_valid({**r, "quantityKg": 5}))

    def test_duplicates_by_count(self):
        a = u.item_to_record(item("Varanasi police seize 30,000 bottles of banned codeine syrup"), self.cities)
        b = {**a, "id": "x", "sourceUrl": "https://other.com/a/b", "count": 30100}
        c = {**b, "count": 3000}
        self.assertTrue(u.is_duplicate(b, [a]))
        self.assertFalse(u.is_duplicate(c, [a]))



class SameCase(unittest.TestCase):
    def test_indian_grouping(self):
        self.assertEqual(u.parse_quantity("Delhi Police seize 5,17,000 gm of MDMA"), 517.0)
        self.assertEqual(u.parse_quantity("1,100 kg of heroin"), 1100.0)

    def rec(self, kg, date="2026-12-08", drug="mdma"):
        return {"id": f"t{kg}{date}", "city": "Delhi", "drugType": drug, "quantityKg": kg, "date": date, "sourceUrl": f"https://x.com/{kg}"}

    def test_big_case_told_three_ways(self):
        seen = [self.rec(517.0)]
        self.assertTrue(u.is_duplicate(self.rec(499.0), seen))
        self.assertTrue(u.is_duplicate(self.rec(99.0, "2026-12-09"), seen))

    def test_small_bust_beside_big_one_stays(self):
        self.assertFalse(u.is_duplicate(self.rec(1.23, "2026-12-09"), [self.rec(60.0)]))
        self.assertFalse(u.is_duplicate(self.rec(499.0, "2026-12-20"), [self.rec(517.0)]))

if __name__ == "__main__":
    unittest.main()
