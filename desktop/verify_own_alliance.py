"""Offline regression tests: no game process, cloud writes or messages."""
import json
import tempfile
import unittest
from pathlib import Path
TEST_NAME="".join(chr(c) for c in [0x73A9,0x5BB6,0x2728])
from own_alliance import ALLIANCE_ID, cloud_roster, game_sunday, is_36c_sync_endpoint, roster_members, usable_profile, observation, with_history, write_exports, build_message_plan, import_mining_jsonl

class OwnAllianceTests(unittest.TestCase):
    def setUp(self):
        self.roster={"allianceId":ALLIANCE_ID,"list":[{"uid":"10000000000000001","name":TEST_NAME,"power":100,"rank":3},{"uid":"2","name":"Second","power":80}]}
        self.members=roster_members(self.roster,ALLIANCE_ID)
        self.profiles={"10000000000000001":{"status":"found","profile":{"uid":"10000000000000001","name":TEST_NAME,"power":120,"migratePower":10,"sciencePower":0}},"2":{"status":"no_response"}}
    def snap(self,at="2026-11-29T20:00:00Z"):
        return observation(ALLIANCE_ID,at,self.members,self.profiles)
    def test_identity(self):
        with self.assertRaises(ValueError):roster_members({**self.roster,"allianceId":"wrong"},ALLIANCE_ID)
        with self.assertRaises(ValueError):roster_members({"allianceId":ALLIANCE_ID,"list":[]},ALLIANCE_ID)
        with self.assertRaises(ValueError):roster_members({"allianceId":ALLIANCE_ID,"list":[{"uid":123}]},ALLIANCE_ID)
        self.assertFalse(usable_profile("1",{"uid":"2","power":0}))
        self.assertTrue(usable_profile("1",{"uid":"1","power":0}))
    def test_missing_and_membership(self):
        s=self.snap();self.assertEqual(s["members"][0]["metrics"]["sciencePower"],0)
        self.assertIsNone(s["members"][1]["metrics"]["power"])
        self.profiles["10000000000000001"]["profile"]["allianceId"]="different"
        s=self.snap();self.assertEqual(s["coverage"]["membershipMismatches"],1)
        self.assertNotIn("migrationPosition",s["members"][0])
    def test_history(self):
        old=self.snap("2026-11-22T20:00:00Z")
        old["members"][0]["metrics"]["power"]=100
        s=with_history(self.snap(),[old]);d=s["historyComparisons"][0]["metricDeltas"]
        self.assertEqual(d["10000000000000001"]["power"],20)
        self.assertNotIn("power",d["2"])
        old["configuredAllianceId"]="other"
        self.assertEqual(with_history(self.snap(),[old])["historyComparisons"],[])
    def test_exports_and_drafts(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder=Path(tmp);write_exports(folder,self.snap(),self.profiles,self.roster)
            data=json.loads((folder/"activation-recipients.json").read_text(encoding="utf-8"))
            self.assertEqual(data["recipients"][0]["uid"],"10000000000000001")
            self.assertEqual(data["recipients"][0]["name"],TEST_NAME)
            with self.assertRaises(ValueError):build_message_plan(self.snap(),{},"Hi {name} {activation_link}")
            links={r["uid"]:"https://36c.state261.app/activate?token=test-only-"+r["uid"] for r in self.members}
            plan=build_message_plan(self.snap(),links,"Hi {name}\n{activation_link}")
            self.assertEqual(plan["version"],1)
            self.assertEqual(set(plan["messages"][0]),{"uid","body"})
            self.assertIn(TEST_NAME,plan["messages"][0]["body"])
    def test_import_exact_alliance(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/"test.jsonl"
            p.write_text(json.dumps({"alliance_id":"other","uid":"ignored"})+"\n"+json.dumps({"alliance_id":ALLIANCE_ID,"uid":"123","name":"Test","minedAt":"2026-11-20T00:00:00Z","migratePower":100,"member_list_power":200}),encoding="utf-8")
            s,_,_=import_mining_jsonl(p,ALLIANCE_ID)
            self.assertEqual(s["coverage"]["roster"],1)
            self.assertEqual(s["members"][0]["metrics"]["migratePower"],100)
    def test_transport_constraints(self):
        text=(Path(__file__).parent/"agent/part06f_own_alliance.js").read_text()
        self.assertIn('ids.length > 20',text)
        self.assertIn('directDuelQueue.push',text)
        self.assertNotIn('Interceptor.attach',text)
        gui=(Path(__file__).parent/"app_own_alliance_v186.py").read_text()
        self.assertIn('if is_36c_sync_endpoint(endpoint):',gui)
        self.assertIn('if self.own_sync_endpoint and reason in',gui)
        self.assertIn('CTkScrollableFrame',gui)
        self.assertIn('self.own_generation+=1',gui)

    def test_growth_reset_and_cloud_payload(self):
        self.assertFalse(game_sunday("2026-12-07T01:59:59Z"))
        self.assertTrue(game_sunday("2026-12-07T02:00:00Z"))
        self.assertTrue(game_sunday("2026-12-08T01:59:59Z"))
        self.assertFalse(game_sunday("2026-12-08T02:00:00Z"))
        self.assertTrue(game_sunday("2026-07-06T02:00:00Z"))
        sunday = cloud_roster({**self.snap(), "rosterObservedAt": "2026-12-07T02:00:00Z"})
        self.assertEqual(sunday["members"][0]["metrics"]["migratePower"], 10)
        self.assertNotIn("profile", sunday["members"][0])
        daily = cloud_roster({**self.snap(), "rosterObservedAt": "2026-12-07T01:59:59Z"})
        self.assertEqual(daily["members"][0]["metrics"], {})
        self.assertTrue(is_36c_sync_endpoint("https://36c.state261.app/api/sync"))
        self.assertFalse(is_36c_sync_endpoint("https://36c.state261.app.evil.test/api/sync"))
        self.assertFalse(is_36c_sync_endpoint("https://wdz.state305.cc/api/sync"))

if __name__=="__main__":unittest.main()
