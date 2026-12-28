import importlib
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path

import database


class AuthenticationTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.original = database.DATABASE_NAME
        database.DATABASE_NAME = Path(self.temp.name) / "auth.sqlite"
        self.api = importlib.import_module("app")
        database.init_db()
        self.api.init_auth(self.api.app)
        self.client = self.api.app.test_client()
        self.client.environ_base["HTTP_X_CUTSMART_REQUEST"] = "1"
        for name in ("alice", "bob"):
            self.client.post("/api/register", json={
                "username": name, "email": name + "@example.com", "password": "test-password",
            })
        result = self.client.post("/api/login", json={
            "email": "alice@example.com", "password": "test-password",
        })
        self.cookie = result.headers["Set-Cookie"]
        self.token = result.json["csrf_token"]
        self.client.environ_base["HTTP_X_CSRF_TOKEN"] = self.token

    def tearDown(self):
        database.DATABASE_NAME = self.original
        self.temp.cleanup()

    def test_requires_session_and_rejects_spoofed_user_ids(self):
        self.assertEqual(self.api.app.test_client().get("/api/weights/history/1").status_code, 401)
        self.assertEqual(self.client.get("/api/weights/history/2").status_code, 403)
        self.assertEqual(self.client.post("/api/weights", json={"user_id": 2}).status_code, 403)
        self.assertEqual(self.client.post("/api/foods/1/photo", data={"user_id": "2"}).status_code, 403)
        self.assertEqual(self.client.get("/api/uploads/food_photos/unknown.jpg").status_code, 404)

    def test_csrf_logout_and_cookie_flags(self):
        self.assertIn("HttpOnly", self.cookie)
        self.assertIn("SameSite=Lax", self.cookie)
        self.assertEqual(self.client.post("/api/logout", headers={"X-CSRF-Token": "wrong"}).status_code, 403)
        self.assertEqual(self.client.get("/api/session").status_code, 200)
        self.assertEqual(self.client.post("/api/logout").status_code, 200)
        self.assertEqual(self.client.get("/api/session").status_code, 401)

    def test_expired_session(self):
        connection = database.get_db_connection()
        connection.execute("UPDATE auth_sessions SET expires_at = 0")
        connection.commit()
        connection.close()
        self.assertEqual(self.client.get("/api/session").status_code, 401)

    def test_login_rate_limit_and_window_expiry(self):
        from auth import consume_auth_attempt
        with patch("auth.time.time", return_value=1000):
            for _ in range(10):
                self.assertEqual(consume_auth_attempt("login", "test-client"), 0)
            self.assertEqual(consume_auth_attempt("login", "test-client"), 900)
            self.assertEqual(consume_auth_attempt("login", "different-client"), 0)
        with patch("auth.time.time", return_value=1900):
            self.assertEqual(consume_auth_attempt("login", "test-client"), 0)

    def test_registration_limit_and_forwarded_header_spoof(self):
        # setUp already used two registration attempts from this address.
        for _ in range(3):
            self.client.post("/api/register", json={})
        response = self.client.post("/api/register", json={}, headers={"X-Forwarded-For": "8.8.8.8"})
        self.assertEqual(response.status_code, 429)
        self.assertGreater(int(response.headers["Retry-After"]), 0)

    def test_frontend_routes_do_not_expose_private_files(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "index.html").write_text("test application", encoding="utf-8")
            (root / "assets").mkdir()
            (root / "assets" / "app.js").write_text("test asset", encoding="utf-8")
            with patch.object(self.api, "FRONTEND_DIR", root):
                for url in ("/", "/dashboard", "/journeys/1", "/assets/app.js"):
                    response = self.client.get(url)
                    self.assertEqual(response.status_code, 200)
                    response.close()
                for url in ("/cutsmart_database", "/uploads/test.jpg", "/assets/../../auth.py", "/api/missing"):
                    self.assertEqual(self.client.get(url).status_code, 404)

    def test_private_photo_and_revoked_cookie_replay(self):
        connection = database.get_db_connection()
        connection.execute("INSERT INTO plan_journeys (user_id, initial_weight_kg, target_weight_kg) VALUES (1, 80, 70)")
        connection.execute("""INSERT INTO food_logs
            (user_id, journey_id, food_name, calories, meal_type, logged_date, logged_time, photo_path)
            VALUES (1, 1, 'Rice', 100, 'lunch', '2026-10-18', '12:00', 'food_photos/private.jpg')""")
        connection.commit()
        connection.close()
        with patch.object(self.api, "send_from_directory", return_value="image") as serve:
            self.assertEqual(self.client.get("/api/uploads/food_photos/private.jpg").status_code, 200)
            serve.assert_called_once()
            bob = self.api.app.test_client()
            bob.environ_base["HTTP_X_CUTSMART_REQUEST"] = "1"
            bob.post("/api/login", json={"email": "bob@example.com", "password": "test-password"})
            self.assertEqual(bob.get("/api/uploads/food_photos/private.jpg").status_code, 404)
            serve.assert_called_once()
        stolen = self.client.get_cookie("cutsmart_session").value
        self.client.post("/api/logout")
        self.client.set_cookie("cutsmart_session", stolen)
        self.assertEqual(self.client.get("/api/session").status_code, 401)

    def test_cross_site_form_login_rejected(self):
        self.assertEqual(self.api.app.test_client().post("/api/login", json={
            "email": "alice@example.com", "password": "test-password",
        }).status_code, 403)


class StayLoggedInTest(unittest.TestCase):
    """Remembered logins last 30 days and renew while used; unticked ones last 8 hours."""

    # Same accounts and login as AuthenticationTest, without running its tests again.
    setUp = AuthenticationTest.setUp
    tearDown = AuthenticationTest.tearDown

    def session_row(self, client=None):
        token = (client or self.client).get_cookie("cutsmart_session").value
        connection = database.get_db_connection()
        try:
            import hashlib
            return connection.execute("SELECT * FROM auth_sessions WHERE token_hash = ?",
                                      (hashlib.sha256(token.encode()).hexdigest(),)).fetchone()
        finally:
            connection.close()

    def set_expiry(self, seconds_from_now):
        import time
        connection = database.get_db_connection()
        connection.execute("UPDATE auth_sessions SET expires_at = ?", (int(time.time()) + seconds_from_now,))
        connection.commit()
        connection.close()

    def login_client(self, **extra):
        client = self.api.app.test_client()
        client.environ_base["HTTP_X_CUTSMART_REQUEST"] = "1"
        response = client.post("/api/login", json={
            "email": "bob@example.com", "password": "test-password", **extra,
        })
        return client, response

    def test_login_is_remembered_for_30_days_by_default(self):
        import time
        from auth import REMEMBER_SECONDS
        self.assertIn("Max-Age=2592000", self.cookie)
        row = self.session_row()
        self.assertEqual(row["remember"], 1)
        self.assertAlmostEqual(row["expires_at"], time.time() + REMEMBER_SECONDS, delta=5)

    def test_unticked_login_lasts_8_hours_and_ends_with_the_browser(self):
        import time
        from auth import SESSION_SECONDS
        client, response = self.login_client(remember=False)
        self.assertEqual(response.status_code, 200)
        cookie = response.headers["Set-Cookie"]
        self.assertNotIn("Max-Age", cookie)
        self.assertNotIn("Expires", cookie)
        self.assertIn("HttpOnly", cookie)
        row = self.session_row(client)
        self.assertEqual(row["remember"], 0)
        self.assertAlmostEqual(row["expires_at"], time.time() + SESSION_SECONDS, delta=5)

    def test_remember_must_be_true_or_false(self):
        for value in ("false", 0, None, "yes"):
            _, response = self.login_client(remember=value)
            self.assertEqual(response.status_code, 400, value)

    def test_fresh_session_is_not_rewritten_on_every_request(self):
        before = self.session_row()["expires_at"]
        response = self.client.get("/api/session")
        self.assertEqual(response.status_code, 200)
        self.assertNotIn("Set-Cookie", response.headers)
        self.assertEqual(self.session_row()["expires_at"], before)

    def test_remembered_session_is_renewed_after_a_day(self):
        import time
        from auth import REMEMBER_SECONDS
        self.set_expiry(REMEMBER_SECONDS - 2 * 24 * 60 * 60)  # logged in 2 days ago
        response = self.client.get("/api/session")
        self.assertEqual(response.status_code, 200)
        self.assertIn("Max-Age=2592000", response.headers["Set-Cookie"])
        self.assertAlmostEqual(self.session_row()["expires_at"], time.time() + REMEMBER_SECONDS, delta=5)
        # Still the same session: the CSRF token keeps working.
        self.assertEqual(self.client.post("/api/logout").status_code, 200)

    def test_session_near_its_end_is_renewed_by_use(self):
        self.set_expiry(60)  # one minute left
        self.assertEqual(self.client.get("/api/session").status_code, 200)
        self.set_expiry(-1)
        self.assertEqual(self.client.get("/api/session").status_code, 401)

    def test_unticked_session_is_never_renewed(self):
        client, _ = self.login_client(remember=False)
        self.set_expiry(60)
        before = self.session_row(client)["expires_at"]
        response = client.get("/api/session")
        self.assertEqual(response.status_code, 200)
        self.assertNotIn("Set-Cookie", response.headers)
        self.assertEqual(self.session_row(client)["expires_at"], before)

    def test_rejected_request_does_not_renew(self):
        self.set_expiry(60)
        before = self.session_row()["expires_at"]
        bad_csrf = self.client.post("/api/logout", headers={"X-CSRF-Token": "wrong"})
        self.assertEqual(bad_csrf.status_code, 403)
        self.assertNotIn("Set-Cookie", bad_csrf.headers)
        spoof = self.client.get("/api/weights/history/2")
        self.assertEqual(spoof.status_code, 403)
        self.assertNotIn("Set-Cookie", spoof.headers)
        self.assertEqual(self.session_row()["expires_at"], before)

    def test_logout_clears_the_cookie_even_when_renewal_is_due(self):
        self.set_expiry(60)
        response = self.client.post("/api/logout")
        self.assertEqual(response.status_code, 200)
        cookies = response.headers.getlist("Set-Cookie")
        self.assertEqual(len(cookies), 1)
        self.assertTrue("Max-Age=0" in cookies[0] or "1970" in cookies[0], cookies[0])
        self.assertEqual(self.client.get("/api/session").status_code, 401)


class OldSessionTableTest(unittest.TestCase):
    def test_sessions_from_before_the_change_keep_working_for_8_hours(self):
        import time
        temp = tempfile.TemporaryDirectory()
        original = database.DATABASE_NAME
        try:
            database.DATABASE_NAME = Path(temp.name) / "old.sqlite"
            api = importlib.import_module("app")
            database.init_db()
            connection = database.get_db_connection()
            connection.execute("""CREATE TABLE auth_sessions (
                token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
                csrf_token TEXT NOT NULL, expires_at INTEGER NOT NULL)""")
            import hashlib
            connection.execute("INSERT INTO users (username, email, password_hash) VALUES ('old', 'old@example.com', 'x')")
            connection.execute("INSERT INTO auth_sessions VALUES (?, 1, 'csrf', ?)",
                               (hashlib.sha256(b"old-token").hexdigest(), int(time.time()) + 60))
            connection.commit()
            connection.close()
            api.init_auth(api.app)
            client = api.app.test_client()
            client.set_cookie("cutsmart_session", "old-token")
            response = client.get("/api/session")
            self.assertEqual(response.status_code, 200)
            self.assertNotIn("Set-Cookie", response.headers)  # old sessions are not remembered
        finally:
            database.DATABASE_NAME = original
            temp.cleanup()
