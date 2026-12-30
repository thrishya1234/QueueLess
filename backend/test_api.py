"""Comprehensive functional & concurrency tests for QueueLess REST API."""
import os
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor

# Use isolated temporary SQLite database for tests
_TMP_DIR = tempfile.TemporaryDirectory()
os.environ["DATABASE_PATH"] = os.path.join(_TMP_DIR.name, "test_queueless.db")
os.environ["ADMIN_USERNAME"] = "testadmin"
os.environ["ADMIN_PASSWORD"] = "TestPass@123"
os.environ["SECRET_KEY"] = "test-secret-key"

import app as queueless_app  # noqa: E402
from database import init_db  # noqa: E402


class QueueLessAPITest(unittest.TestCase):
    def setUp(self):
        # Reset tables cleanly between test runs
        if os.path.exists(os.environ["DATABASE_PATH"]):
            os.remove(os.environ["DATABASE_PATH"])
        init_db()
        self.client = queueless_app.app.test_client()

    def _login_admin(self):
        resp = self.client.post(
            "/api/admin/login",
            json={"username": "testadmin", "password": "TestPass@123"},
        )
        self.assertEqual(resp.status_code, 200, resp.get_json())
        token = resp.get_json()["token"]
        return {"Authorization": f"Bearer {token}"}

    def test_full_queue_lifecycle_and_wait_math(self):
        # 1. Health check
        r = self.client.get("/api/health")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.get_json()["status"], "healthy")

        # 2. Services seeded
        r = self.client.get("/api/services")
        self.assertEqual(r.status_code, 200)
        services = r.get_json()["services"]
        self.assertGreaterEqual(len(services), 5)
        gen = next(s for s in services if s["service_code"] == "GEN")
        bnk = next(s for s in services if s["service_code"] == "BNK")
        self.assertEqual(gen["average_service_time"], 4)

        # 3. Generate 3 tokens in GEN
        t1 = self.client.post("/api/tokens", json={"name": "Alice", "phone": "+919876543210", "service_id": gen["id"]})
        self.assertEqual(t1.status_code, 201)
        d1 = t1.get_json()["token"]
        self.assertEqual(d1["token_number"], "GEN-001")
        self.assertEqual(d1["queue_position"], 1)
        self.assertEqual(d1["customers_ahead"], 0)
        self.assertEqual(d1["estimated_wait_minutes"], 0)
        self.assertNotIn("phone", d1)  # Public API never leaks phone

        t2 = self.client.post("/api/tokens", json={"name": "Bob", "service_id": gen["id"]})
        d2 = t2.get_json()["token"]
        self.assertEqual(d2["token_number"], "GEN-002")
        self.assertEqual(d2["queue_position"], 2)
        self.assertEqual(d2["customers_ahead"], 1)
        self.assertEqual(d2["estimated_wait_minutes"], 4)

        t3 = self.client.post("/api/tokens", json={"name": "Carol", "service_id": gen["id"]})
        d3 = t3.get_json()["token"]
        self.assertEqual(d3["token_number"], "GEN-003")
        self.assertEqual(d3["queue_position"], 3)
        self.assertEqual(d3["customers_ahead"], 2)
        self.assertEqual(d3["estimated_wait_minutes"], 8)

        # 4. Generate independent token in BNK
        tb = self.client.post("/api/tokens", json={"name": "David", "service_id": bnk["id"]})
        db = tb.get_json()["token"]
        self.assertEqual(db["token_number"], "BNK-001")
        self.assertEqual(db["customers_ahead"], 0)
        self.assertEqual(db["estimated_wait_minutes"], 0)

        # 5. Track token case-insensitively
        lookup = self.client.get("/api/tokens/gen-002")
        self.assertEqual(lookup.status_code, 200)
        self.assertEqual(lookup.get_json()["token"]["customer_name"], "Bob")
        self.assertNotIn("phone", lookup.get_json()["token"])

        # 6. Admin auth required
        self.assertEqual(self.client.post("/api/admin/next", json={"service_id": gen["id"]}).status_code, 401)
        self.assertEqual(self.client.get("/api/admin/tokens").status_code, 401)

        headers = self._login_admin()

        # Verify phone masking on admin route
        adm_tokens = self.client.get("/api/admin/tokens", headers=headers).get_json()["tokens"]
        alice_adm = next(x for x in adm_tokens if x["token_number"] == "GEN-001")
        self.assertEqual(alice_adm["phone"], "*********3210")

        # 7. Call next in GEN -> GEN-001 SERVING
        call1 = self.client.post("/api/admin/next", json={"service_id": gen["id"]}, headers=headers)
        self.assertEqual(call1.status_code, 200)
        self.assertEqual(call1.get_json()["token"]["status"], "SERVING")

        # Ensure only one token per service can serve simultaneously
        dup_call = self.client.post("/api/admin/next", json={"service_id": gen["id"]}, headers=headers)
        self.assertEqual(dup_call.status_code, 409)

        # BNK can still serve independently
        bnk_call = self.client.post("/api/admin/next", json={"service_id": bnk["id"]}, headers=headers)
        self.assertEqual(bnk_call.status_code, 200)
        self.assertEqual(bnk_call.get_json()["token"]["token_number"], "BNK-001")

        # Check GEN-002 wait time while GEN-001 is SERVING (1 ahead -> 4 min)
        d2_after_call = self.client.get("/api/tokens/GEN-002").get_json()["token"]
        self.assertEqual(d2_after_call["current_serving_token"], "GEN-001")
        self.assertEqual(d2_after_call["customers_ahead"], 1)
        self.assertEqual(d2_after_call["estimated_wait_minutes"], 4)

        # 8. Complete GEN-001 -> GEN-002 drops to 0 ahead, 0 min
        comp = self.client.post(f"/api/admin/complete/{d1['id']}", headers=headers)
        self.assertEqual(comp.status_code, 200)
        d2_after_comp = self.client.get("/api/tokens/GEN-002").get_json()["token"]
        self.assertEqual(d2_after_comp["customers_ahead"], 0)
        self.assertEqual(d2_after_comp["estimated_wait_minutes"], 0)

        # 9. Admin changes GEN avg time from 4 to 7 -> GEN-003 wait becomes 1 * 7 = 7 min
        upd = self.client.put(
            f"/api/admin/services/{gen['id']}",
            json={"average_service_time": 7},
            headers=headers,
        )
        self.assertEqual(upd.status_code, 200)
        d3_after_upd = self.client.get("/api/tokens/GEN-003").get_json()["token"]
        self.assertEqual(d3_after_upd["customers_ahead"], 1)
        self.assertEqual(d3_after_upd["estimated_wait_minutes"], 7)

        # 10. Skip GEN-002 -> GEN-003 becomes 0 ahead, 0 min
        sk = self.client.post(f"/api/admin/skip/{d2['id']}", headers=headers)
        self.assertEqual(sk.status_code, 200)
        d3_after_skip = self.client.get("/api/tokens/GEN-003").get_json()["token"]
        self.assertEqual(d3_after_skip["customers_ahead"], 0)
        self.assertEqual(d3_after_skip["estimated_wait_minutes"], 0)

        # 11. Stats verification
        stats = self.client.get("/api/stats").get_json()
        self.assertEqual(stats["total_today"], 4)
        self.assertEqual(stats["waiting"], 1)
        self.assertEqual(stats["serving"], 1)
        self.assertEqual(stats["completed"], 1)
        self.assertEqual(stats["skipped"], 1)

        # 12. Persistence across init_db re-run
        init_db()
        persisted = self.client.get("/api/tokens/GEN-001").get_json()["token"]
        self.assertEqual(persisted["status"], "COMPLETED")

    def test_validation_and_error_handling(self):
        # Empty name
        self.assertEqual(self.client.post("/api/tokens", json={"name": "", "service_id": 1}).status_code, 400)
        # Invalid phone
        self.assertEqual(self.client.post("/api/tokens", json={"name": "Asha", "phone": "abc", "service_id": 1}).status_code, 400)
        # Unknown service
        self.assertEqual(self.client.post("/api/tokens", json={"name": "Asha", "service_id": 999}).status_code, 404)
        # Unknown token lookup
        self.assertEqual(self.client.get("/api/tokens/NOPE-999").status_code, 404)
        # Wrong admin password
        self.assertEqual(
            self.client.post("/api/admin/login", json={"username": "testadmin", "password": "wrong"}).status_code,
            401,
        )

    def test_concurrent_token_generation_is_unique(self):
        services = self.client.get("/api/services").get_json()["services"]
        svc_id = services[0]["id"]

        def make_token(i):
            c = queueless_app.app.test_client()
            resp = c.post("/api/tokens", json={"name": f"User {i}", "service_id": svc_id})
            return resp.status_code, resp.get_json().get("token", {}).get("token_number")

        with ThreadPoolExecutor(max_workers=8) as ex:
            results = list(ex.map(make_token, range(20)))

        codes = [r[0] for r in results]
        nums = [r[1] for r in results]
        self.assertTrue(all(c == 201 for c in codes), f"Unexpected status codes: {codes}")
        self.assertEqual(len(set(nums)), 20, f"Duplicate token numbers detected: {nums}")


if __name__ == "__main__":
    unittest.main(verbosity=2)

