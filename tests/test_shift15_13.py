"""Offline precision cases for the 13:00 shift."""
import unittest

from research.offline.shift15_13 import classify, eligible


DAY = "2026-01-02"
MIDNIGHT = DAY + "T00:00:00Z"
LATER = DAY + "T00:00:00.000001Z"


class TimestampPrecision(unittest.TestCase):
    def test_missing(self):
        self.assertEqual(classify(None), dict(state="missing", date=None,
                                              date_offset=None, instant=None))

    def test_date_has_no_intraday_value(self):
        for offset in (None, "Z", "+05:30", "-08:00"):
            with self.subTest(offset=offset):
                self.assertEqual(classify(DAY, date_offset=offset),
                                 dict(state="coarse", date=DAY, date_offset=offset, instant=None))
        self.assertEqual(classify("2024-02-29")["state"], "coarse")

    def test_invalid_separate_offsets_and_no_zone_inference(self):
        for value, offset in [(DAY, "+24:00"), (DAY, "-00:60"), (DAY, 0), (DAY, ""),
                              (MIDNIGHT, "+02:00"), (DAY + "T00:00:00", "Z")]:
            with self.subTest(value=value, offset=offset):
                self.assertEqual(classify(value, date_offset=offset)["state"], "invalid")

    def test_same_instant_across_reporting_days(self):
        local = DAY + "T00:15:00+05:30"
        utc = "2026-01-01T18:45:00Z"
        self.assertEqual(classify(local), classify(utc))
        self.assertEqual(classify(local)["instant"], utc)
        self.assertEqual(classify("2026-01-01T20:00:00-04:00"), classify(MIDNIGHT))
        self.assertTrue(eligible(local, utc, local, utc))

    def test_explicit_midnight_is_exact(self):
        self.assertEqual(classify(MIDNIGHT), dict(state="exact", date=None,
                                                  date_offset=None, instant=MIDNIGHT))
        self.assertEqual(classify(DAY + "T00:00:00+00:00"), classify(MIDNIGHT))

    def test_invalid_values(self):
        for bad in [
            "", " ", 0, True, [], {}, "2026-02-29", "2026-01-32", "20260102",
            "2026-02-29T11:00:00Z", DAY + "T11:00:00", DAY + "T11:00Z",
            DAY + "T00:00:00+24:00", DAY + "T00:00:00+00:60", DAY + "T00:00:00-00:00",
            DAY + "T00:00:00UTC", DAY + "X00:00:00Z", DAY + " 00:00:00Z",
            MIDNIGHT + "junk", MIDNIGHT + "\n", DAY + "T24:00:00Z", DAY + "T23:59:60Z",
            "0001-01-01T00:00:00+01:00", "9999-12-31T23:59:59-01:00",
        ]:
            with self.subTest(bad=bad):
                self.assertEqual(classify(bad), dict(state="invalid", date=None,
                                                     date_offset=None, instant=None))

    def test_no_sub_microsecond_truncation(self):
        stamp = "2024-02-29T23:59:59.123456Z"
        self.assertEqual(classify(stamp)["instant"], stamp)
        self.assertEqual(classify(stamp[:-1] + "7Z")["state"], "invalid")
        self.assertEqual(classify(DAY + "T00:00:00.1Z")["instant"], DAY + "T00:00:00.100000Z")

    def test_operation_publication_receipt_order(self):
        self.assertTrue(eligible(MIDNIGHT, MIDNIGHT, MIDNIGHT, MIDNIGHT))
        self.assertTrue(eligible(MIDNIGHT, LATER, LATER, LATER))
        self.assertFalse(eligible(MIDNIGHT, LATER, MIDNIGHT, LATER))
        self.assertFalse(eligible(LATER, MIDNIGHT, MIDNIGHT, LATER))
        self.assertFalse(eligible(MIDNIGHT, MIDNIGHT, LATER, MIDNIGHT))
        for index in range(4):
            for unknown in [None, DAY, DAY + "T00:00:00", DAY + "T00:00:00.0000001Z"]:
                with self.subTest(index=index, unknown=unknown):
                    fields = [MIDNIGHT] * 4
                    fields[index] = unknown
                    self.assertFalse(eligible(*fields))
