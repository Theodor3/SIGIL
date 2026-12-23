import json
import unittest

from event_study import ROOT, adopted, build, changes, statement, implementation, window
from local_policy import normalized


class PolicyTests(unittest.TestCase):
    def test_hold_and_wrong_schema(self):
        self.assertEqual(normalized({"lower_pct":5,"upper_pct":5.25,"action":"hold"}),("hold",5,5.25))
        self.assertIsNone(normalized({"lower_pct":True,"upper_pct":1.25,"action":"raise"}))
        self.assertIsNone(normalized({"lower_pct":4,"upper_pct":5,"action":"cut"}))

    def test_dissent_and_disagreement(self):
        s,_=statement("20241218")
        n,_=implementation("20241218")
        self.assertEqual(adopted(s,n),("cut",4.25,4.5))
        with self.assertRaises(ValueError):
            adopted(s,implementation("20240918")[0])
        with self.assertRaises(ValueError):
            adopted(s+s,n)

    def test_empty_window(self):
        with self.assertRaises(ValueError):
            window({},"2024-05-16")

    def test_post_only_and_signs(self):
        dates=[f"2024-05-0{i}" for i in range(1,8)]
        fx={d:[1,1,1] for d in dates}
        spy={d:[1] for d in dates}
        fx[dates[0]]=[10,20,30]
        fx[dates[-1]]=[.9,1,.99]
        spy[dates[-1]]=[.8]
        for action,want in [("raise",15),("cut",-15),("hold",None)]:
            row=changes(fx,spy,dates[0],action)
            self.assertEqual(row["signed_basket_pct"],want)
            self.assertEqual(row["fx_start"],dates[1])
            self.assertEqual(row["spy_end"],dates[-1])

    def test_replay(self):
        result=build()
        saved=json.loads((ROOT/"fed_events.json").read_text())
        for r in [result,saved]:
            r.pop("generated_utc")
        self.assertEqual(result,saved)
        self.assertEqual(len(result["events"]),32)
        self.assertEqual(result["summary"]["n"],17)
        self.assertEqual(result["model"]["total"],4)
        for event in result["events"]:
            self.assertLess(event["date"],min(event["fx_start"],event["spy_start"]))
            self.assertEqual(event["action"]=="hold",event["signed_basket_pct"] is None)


if __name__=="__main__":
    unittest.main()
