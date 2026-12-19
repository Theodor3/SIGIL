from datetime import date, timedelta
import unittest

from research.offline.session_clock import iso, session_clock, utc_ms


class SessionClock(unittest.TestCase):
    def test_christmas_week(self):
        self.assertEqual(session_clock("2026-12-17").timestamps(), dict(
            close="2026-12-17T21:00:00.000Z", midnight="2026-12-18T05:00:00.000Z",
            decision="2026-12-18T14:39:00.000Z", entry="2026-12-18T14:40:00.000Z",
            exit="2026-12-28T14:40:00.000Z"))

    def test_spring_and_fall_weekends(self):
        for day, close, entry in [
            ("2026-03-06", "21:00", "2026-03-09T13:40"),
            ("2026-10-30", "20:00", "2026-11-02T14:40"),
            ("2026-11-27", "18:00", "2026-11-30T14:40"),
            ("2026-07-02", "20:00", "2026-07-06T13:40"),
        ]:
            result = session_clock(day).timestamps()
            self.assertEqual(result["close"], f"{day}T{close}:00.000Z")
            self.assertEqual(result["entry"], entry + ":00.000Z")

    def test_all_2026_windows(self):
        first = date(2026, 1, 1)
        holidays = {"01-01", "01-19", "02-16", "04-03", "05-25", "06-19", "07-03",
                    "09-07", "11-26", "12-25"}
        days = [first + timedelta(days=i) for i in range(365)]
        sessions = [d.isoformat() for d in days if d.isoweekday() < 6
                    and d.isoformat()[5:] not in holidays]
        self.assertEqual(len(sessions), 251)
        sessions.extend(["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07",
                         "2027-01-08", "2027-01-11"])
        for d in days:
            key = d.isoformat()
            if key not in sessions:
                with self.assertRaises(ValueError):
                    session_clock(key)
                continue
            i = sessions.index(key)
            c = session_clock(key)
            self.assertEqual(iso(c.entry)[:10], sessions[i+1])
            self.assertEqual(iso(c.exit)[:10], sessions[i+6])
            self.assertEqual(c.entry - c.decision, 60_000)
            self.assertLess(c.close, c.midnight)
            self.assertLess(c.midnight, c.decision)

    def test_coarse_clock_offsets_and_truncation_rejected(self):
        for bad in ("2026-01-01", "2026-02-29T01:00:00Z", "2026-01-01T12:00:00",
                    "2026-01-01T01:00:00-04:00", "2026-01-01T01:00:00.0001Z", None, 0):
            with self.assertRaises(ValueError):
                utc_ms(bad)
        self.assertEqual(iso(utc_ms("2026-01-01T00:00:00.001Z")), "2026-01-01T00:00:00.001Z")

    def test_historical_holidays_and_cross_year(self):
        for day, next_day, exit_day in [
            ("2024-12-31", "2025-01-02", "2025-01-10"),
            ("2025-01-08", "2025-01-10", "2025-01-17"),
            ("2026-12-31", "2027-01-04", "2027-01-11"),
        ]:
            result = session_clock(day).timestamps()
            self.assertEqual(result["entry"][:10], next_day)
            self.assertEqual(result["exit"][:10], exit_day)
        for day in ("2024-07-03", "2025-07-03"):
            self.assertEqual(session_clock(day).timestamps()["close"][11:16], "17:00")
        self.assertEqual(session_clock("2026-12-24").timestamps()["close"][11:16], "18:00")

    def test_calendar_scope(self):
        for bad in ("2026-01-01", "2025-01-09", "2023-12-28", "2027-01-04", "20261217"):
            with self.assertRaises(ValueError):
                session_clock(bad)
