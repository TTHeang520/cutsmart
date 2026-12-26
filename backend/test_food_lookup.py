"""Food lookup tests. The real food databases are never called from here."""
import http.server
import json
import os
import socket
import tempfile
import threading
import time
import unittest
import urllib.error
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

import database
import food_lookup
from test_launch_fixes import ApiTestCase, PLAN_INPUT


def usda_food(nutrients=None, **changes):
    values = {"208": 89, "203": 1.09, "205": 22.8, "204": 0.33} if nutrients is None else nutrients
    return {
        "fdcId": 173944, "description": "Bananas, raw", "dataType": "SR Legacy",
        "foodNutrients": [{"nutrientNumber": number, "value": value} for number, value in values.items()],
        **changes,
    }


class ParserTest(unittest.TestCase):
    def test_parse_usda_nutrient_numbers(self):
        items = food_lookup.parse_usda({"foods": [
            usda_food(), usda_food({"203": 1.0}), usda_food(foodNutrients=None),
            usda_food(foodNutrients=["bad", {}]), None,
        ]})
        self.assertEqual(items, [{
            "name": "Bananas, raw", "brand": None, "serving_label": "100 g",
            "calories": 89.0, "protein_g": 1.09, "carbs_g": 22.8, "fat_g": 0.33,
            "source": "usda", "source_ref": "173944",
        }])

    def test_foundation_foods_use_atwater_energy(self):
        # Foundation foods have no 208; "Chicken, breast, boneless, skinless, raw" gave 957: 106, 958: 112.
        cases = (
            ({"957": 106, "958": 112, "203": 22.5}, 112.0),
            ({"957": 106}, 106.0),
            ({"208": 89, "958": 95, "957": 90}, 89.0),
            ({"208": 0, "958": 5}, 0.0),  # a real 0 kcal is kept, not replaced
            ({"208": None, "958": 95}, 95.0),
        )
        for nutrients, expected in cases:
            with self.subTest(nutrients=nutrients):
                [item] = food_lookup.parse_usda({"foods": [usda_food(nutrients, dataType="Foundation")]})
                self.assertEqual(item["calories"], expected)

    def test_parse_usda_skips_bad_items(self):
        bad = [
            None, "text",
            usda_food(description=""), usda_food(description="  "), usda_food(description=None),
        ] + [usda_food(foodNutrients=value) for value in (42, True, "text", {"208": 1})] + [
            usda_food({"208": kcal}) for kcal in ("abc", "", True, -1, float("nan"), "inf", [], {}, 10 ** 400)
        ]
        items = food_lookup.parse_usda({"foods": [usda_food(description="First"), *bad,
                                                   usda_food({"208": "52"}, description="Last")]})
        self.assertEqual([(item["name"], item["calories"]) for item in items], [("First", 89.0), ("Last", 52.0)])

    def test_unusable_macros_become_null(self):
        [item] = food_lookup.parse_usda({"foods": [usda_food({"208": 0, "203": "n/a", "204": -2})]})
        self.assertEqual(item["calories"], 0)
        for field in ("brand", "protein_g", "carbs_g", "fat_g"):
            self.assertIsNone(item[field], field)

    def test_brand_is_kept_when_present(self):
        [item] = food_lookup.parse_usda({"foods": [usda_food(brandOwner="Farm Co")]})
        self.assertEqual(item["brand"], "Farm Co")

    def test_long_decimals_are_rounded(self):
        [item] = food_lookup.parse_usda({"foods": [usda_food({"208": 535.71428571429, "203": "3.5714285714286"})]})
        self.assertEqual((item["calories"], item["protein_g"]), (535.71, 3.57))

    def test_name_fits_the_food_log_limit(self):
        [item] = food_lookup.parse_usda({"foods": [usda_food(description="x" * 150)]})
        self.assertEqual(item["name"], "x" * 100)

    def test_unexpected_payload_is_an_error_not_an_empty_result(self):
        for payload in ([], None, "text", {}, {"error": "x"}, {"foods": None}):
            with self.subTest(payload=payload), self.assertRaises(ValueError):
                food_lookup.parse_usda(payload)


class FakeFetch:
    """Stands in for the network: records each call, returns a payload or raises."""

    def __init__(self, usda=None):
        self.answer = {"foods": [usda_food()]} if usda is None else usda
        self.calls = []
        self.threads = set()

    def __call__(self, url, headers, body=None):
        self.threads.add(threading.get_ident())
        self.calls.append({"url": urlsplit(url), "query": parse_qs(urlsplit(url).query),
                           "headers": headers, "body": body})
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer


class SearchTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        database_patch = patch.object(database, "DATABASE_NAME", Path(temp.name) / "food.sqlite")
        database_patch.start()
        self.addCleanup(database_patch.stop)

    def test_returns_usda_results_max_20(self):
        result = food_lookup.search_foods("apple", FakeFetch(usda={"foods": [usda_food()] * 25}))
        self.assertEqual([item["source"] for item in result["results"]], ["usda"] * 20)
        self.assertEqual(result["sources_failed"], [])
        self.assertIs(result["cached"], False)

    def test_search_starts_no_threads(self):
        # PythonAnywhere does not support threads in web apps.
        fetch = FakeFetch()
        food_lookup.search_foods("apple", fetch)
        self.assertEqual(len(fetch.calls), 1)
        self.assertEqual(fetch.threads, {threading.get_ident()})

    def test_usda_is_asked_by_post_with_a_json_body(self):
        # USDA's gateway often answers GET searches with 400 (seen on PythonAnywhere, 2026-12-26).
        fetch = FakeFetch()
        with patch.dict(os.environ, {"USDA_API_KEY": "test-key"}):
            food_lookup.search_foods("  Rice & peas ", fetch)
        [call] = fetch.calls
        self.assertEqual((call["url"].hostname, call["url"].path), ("api.nal.usda.gov", "/fdc/v1/foods/search"))
        self.assertEqual(call["query"], {"api_key": ["test-key"]})
        self.assertEqual(call["body"], {
            "query": "Rice & peas", "pageSize": 20,
            "dataType": ["Foundation", "SR Legacy", "Survey (FNDDS)"],
        })
        self.assertEqual(call["headers"]["User-Agent"], "CutSmart/1.1 (+https://github.com/TTHeang520/cutsmart)")

    def test_empty_usda_key_falls_back_to_demo_key(self):
        fetch = FakeFetch()
        with patch.dict(os.environ, {"USDA_API_KEY": ""}):
            food_lookup.search_foods("rice", fetch)
        self.assertEqual(fetch.calls[0]["query"]["api_key"], ["DEMO_KEY"])

    def test_failed_source_reported_logged_and_not_cached(self):
        error = urllib.error.URLError("refused for https://api.nal.usda.gov/?api_key=secret-key")
        with patch.dict(os.environ, {"USDA_API_KEY": "secret-key"}), \
                self.assertLogs("food_lookup", "WARNING") as logs:
            result = food_lookup.search_foods("apple", FakeFetch(usda=error))
        self.assertEqual(result, {"results": [], "sources_failed": ["usda"], "cached": False})
        [line] = logs.output
        self.assertIn("usda failed (URLError", line)
        self.assertNotIn("secret-key", line)
        # Nothing was cached, so the next search asks again.
        retry = FakeFetch()
        self.assertIs(food_lookup.search_foods("apple", retry)["cached"], False)
        self.assertEqual(len(retry.calls), 1)

    def test_unexpected_answer_is_a_failed_source(self):
        with self.assertLogs("food_lookup", "WARNING"):
            result = food_lookup.search_foods("apple", FakeFetch(usda=["not a dict"]))
        self.assertEqual(result, {"results": [], "sources_failed": ["usda"], "cached": False})

    def test_cache_hit_skips_fetch(self):
        first = food_lookup.search_foods("Apple", FakeFetch())
        unused = FakeFetch()
        second = food_lookup.search_foods("  apple ", unused)
        self.assertEqual(unused.calls, [])
        self.assertEqual(second, {**first, "cached": True})

    def test_rows_saved_by_the_old_version_are_ignored(self):
        # v1.1.0 saved "apple" with Open Food Facts results; those must not come back.
        connection = database.get_db_connection()
        food_lookup.ensure_cache_table(connection)
        connection.execute("INSERT INTO food_search_cache VALUES (?, ?, ?)",
                           ("apple", json.dumps([{"name": "Old", "source": "open_food_facts"}]), int(time.time())))
        connection.commit()
        connection.close()
        fetch = FakeFetch()
        result = food_lookup.search_foods("apple", fetch)
        self.assertEqual(len(fetch.calls), 1)
        self.assertEqual([item["name"] for item in result["results"]], ["Bananas, raw"])

    def test_cache_expires_after_7_days(self):
        food_lookup.search_foods("apple", FakeFetch())
        now = time.time()
        for days, expected_calls in ((6.9, 0), (7.1, 1)):
            with self.subTest(days=days), patch("time.time", return_value=now + days * 86400):
                fetch = FakeFetch()
                food_lookup.search_foods("apple", fetch)
                self.assertEqual(len(fetch.calls), expected_calls)

    def test_expired_rows_are_removed(self):
        food_lookup.search_foods("apple", FakeFetch())
        with patch("time.time", return_value=time.time() + 8 * 86400):
            food_lookup.search_foods("pear", FakeFetch())
        connection = database.get_db_connection()
        rows = connection.execute("SELECT query_key FROM food_search_cache").fetchall()
        connection.close()
        self.assertEqual([row["query_key"] for row in rows], ["v2:pear"])


class FetchTest(unittest.TestCase):
    """Uses a real server on this computer, because timeouts depend on real sockets."""

    TIMEOUT = 1  # instead of 5 s, to keep the tests short
    STALL = 4

    def setUp(self):
        self.requests = []
        self.methods = []
        self.bodies = []
        self.replies = []
        self.stop = threading.Event()
        test = self

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                test.requests.append(self.headers)
                test.methods.append(self.command)
                length = int(self.headers.get("Content-Length") or 0)
                test.bodies.append(self.rfile.read(length) if length else b"")
                reply = test.replies.pop(0)
                try:
                    if callable(reply):
                        reply(self)
                    else:
                        status, body = reply
                        self.send_response(status)
                        self.end_headers()
                        self.wfile.write(body)
                except OSError:
                    pass  # The client gave up, as it should.

            do_POST = do_GET

            def log_message(self, *args):
                pass

        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        self.addCleanup(self.stop.set)
        self.url = f"http://127.0.0.1:{server.server_port}/"
        timeout_patch = patch.object(food_lookup, "SOURCE_TIMEOUT_SECONDS", self.TIMEOUT)
        timeout_patch.start()
        self.addCleanup(timeout_patch.stop)

    def fetch(self, *replies, body=None):
        self.replies.extend(replies)
        return food_lookup._fetch_json(self.url, {"User-Agent": "CutSmart"}, body)

    def assert_times_out(self, action):
        started = time.monotonic()
        with self.assertRaises(OSError) as caught:  # TimeoutError and URLError are both OSErrors
            action()
        elapsed = time.monotonic() - started
        self.assertNotIsInstance(caught.exception, urllib.error.HTTPError)
        self.assertGreater(elapsed, self.TIMEOUT * 0.8)
        self.assertLess(elapsed, self.TIMEOUT + 0.5)

    def drip(self, handler, data):
        """Send one byte at a time, each well inside the timeout, for STALL seconds in total."""
        for byte in data:
            if self.stop.wait(self.STALL / len(data)):
                return
            handler.wfile.write(bytes([byte]))

    def test_returns_json_and_sends_headers(self):
        self.assertEqual(self.fetch((200, b'{"a": 1}')), {"a": 1})
        self.assertEqual(self.requests[0]["User-Agent"], "CutSmart")

    def test_body_is_posted_as_json_also_on_the_retry(self):
        self.assertEqual(self.fetch((400, b""), (200, b'{"ok": 1}'), body={"query": "rice"}), {"ok": 1})
        self.assertEqual(self.methods, ["POST", "POST"])
        self.assertEqual([json.loads(body) for body in self.bodies], [{"query": "rice"}] * 2)
        self.assertEqual(self.requests[0]["Content-Type"], "application/json")
        self.assertEqual(self.requests[0]["User-Agent"], "CutSmart")

    def test_without_a_body_it_is_a_get(self):
        self.fetch((200, b"{}"))
        self.assertEqual((self.methods, self.bodies), (["GET"], [b""]))

    def test_retries_once_after_a_gateway_error(self):
        # The USDA gateway sometimes answers a valid request with 400.
        self.assertEqual(self.fetch((400, b""), (200, b"{}")), {})
        with self.assertRaises(urllib.error.HTTPError):
            self.fetch((400, b""), (502, b""), (200, b"{}"))
        self.assertEqual(len(self.requests), 4)

    def test_does_not_retry_when_over_the_rate_limit(self):
        with self.assertRaises(urllib.error.HTTPError):
            self.fetch((429, b""), (200, b"{}"))
        self.assertEqual(len(self.requests), 1)

    def test_html_error_page_is_an_error(self):
        with self.assertRaises(ValueError):
            self.fetch((200, b"<html>Down for maintenance</html>"))

    def test_deadline_covers_a_slow_body(self):
        def reply(handler):
            handler.send_response(200)
            handler.end_headers()
            self.drip(handler, b"{}" + b" " * 18)
        self.assert_times_out(lambda: self.fetch(reply))

    def test_deadline_covers_a_late_end_of_response(self):
        def reply(handler):
            handler.send_response(200)
            handler.end_headers()
            self.stop.wait(self.TIMEOUT * 0.8)
            handler.wfile.write(b"{}")
            self.stop.wait(self.TIMEOUT * 0.8)  # Each wait is short enough; together they are not.
        self.assert_times_out(lambda: self.fetch(reply))

    def test_deadline_covers_slow_headers(self):
        self.assert_times_out(lambda: self.fetch(
            lambda handler: self.drip(handler, b"HTTP/1.0 200 OK\r\n\r\n{}")))

    def test_deadline_is_shared_with_the_retry(self):
        def slow_400(handler):
            self.stop.wait(self.TIMEOUT * 0.6)
            handler.send_response(400)
            handler.end_headers()
        self.assert_times_out(lambda: self.fetch(slow_400, lambda handler: self.stop.wait(self.STALL)))
        self.assertEqual(len(self.requests), 2)

    def test_deadline_covers_a_stalled_tls_handshake(self):
        silent = socket.create_server(("127.0.0.1", 0))
        self.addCleanup(silent.close)
        url = f"https://127.0.0.1:{silent.getsockname()[1]}/"
        self.assert_times_out(lambda: food_lookup._fetch_json(url, {}))

    def addresses(self, *behaviours):
        """Make the server's name resolve to several addresses. A behaviour is the seconds
        until that address refuses, None for one that never answers, or "ok"."""
        port = int(self.url.rstrip("/").rsplit(":", 1)[1])
        hosts = {f"192.0.2.{n}": behaviour for n, behaviour in enumerate(behaviours, 1)}
        found = [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (host, port)) for host in hosts]
        real_connect = socket.socket.connect
        timeouts = []

        def connect(sock, address):
            behaviour = hosts[address[0]]
            timeouts.append(sock.gettimeout())
            if behaviour == "ok":
                return real_connect(sock, ("127.0.0.1", port))
            if behaviour is None or behaviour >= sock.gettimeout():
                self.stop.wait(sock.gettimeout())
                raise TimeoutError("timed out")
            self.stop.wait(behaviour)
            raise ConnectionRefusedError("refused")

        for target, name, value in ((socket, "getaddrinfo", lambda *args, **kwargs: found),
                                    (socket.socket, "connect", connect)):
            patcher = patch.object(target, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        return timeouts

    def test_next_address_is_used_when_the_first_refuses(self):
        self.addresses(0, "ok")
        self.assertEqual(self.fetch((200, b'{"a": 1}')), {"a": 1})

    def test_all_addresses_share_one_deadline(self):
        timeouts = self.addresses(self.TIMEOUT * 0.6, None, None)
        self.assert_times_out(lambda: self.fetch())
        self.assertLessEqual(timeouts[1], self.TIMEOUT * 0.45)

    def test_no_address_is_tried_after_the_deadline(self):
        self.addresses(None, None, None, "ok")
        self.assert_times_out(lambda: self.fetch((200, b"{}")))
        self.assertEqual(self.requests, [])

    def test_stalled_source_is_reported_within_the_deadline(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.replies.append(lambda handler: self.stop.wait(self.STALL))
        sources = tuple((name, lambda query: (self.url, {"query": query}), parse)
                        for name, _, parse in food_lookup.SOURCES)
        with patch.object(database, "DATABASE_NAME", Path(temp.name) / "food.sqlite"), \
                patch.object(food_lookup, "SOURCES", sources), self.assertLogs("food_lookup", "WARNING"):
            started = time.monotonic()
            result = food_lookup.search_foods("banana")
        self.assertLess(time.monotonic() - started, self.TIMEOUT + 0.5)
        self.assertEqual(result, {"results": [], "sources_failed": ["usda"], "cached": False})


class FoodSearchRouteTest(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.fetch = FakeFetch()
        fetch_patch = patch.object(food_lookup, "_fetch_json", self.fetch)
        fetch_patch.start()
        self.addCleanup(fetch_patch.stop)

    def search(self, text, client=None):
        return (client or self.client).get("/api/food-search", query_string={"q": text})

    def test_search_returns_results(self):
        response = self.search("apple")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(set(response.json), {"success", "results", "sources_failed", "cached"})
        self.assertIs(response.json["success"], True)
        self.assertEqual([item["name"] for item in response.json["results"]], ["Bananas, raw"])

    def test_search_validates_length(self):
        missing = self.client.get("/api/food-search")
        for response in (missing, self.search("a"), self.search("  a  "), self.search("a" * 81)):
            self.assertEqual(response.status_code, 400)
            self.assertEqual(response.json, {
                "success": False, "message": "Search text must be 2 to 80 characters",
            })
        self.assertEqual(self.fetch.calls, [])
        for text in ("ab", " " + "a" * 80 + " "):
            self.assertEqual(self.search(text).status_code, 200)

    def test_search_requires_login(self):
        self.assertEqual(self.search("apple", self.api.app.test_client()).status_code, 401)
        self.assertEqual(self.fetch.calls, [])

    def test_search_rate_limit(self):
        for _ in range(20):
            self.assertEqual(self.search("apple").status_code, 200)
        blocked = self.search("apple")
        self.assertEqual(blocked.status_code, 429)
        self.assertEqual(blocked.json, {
            "success": False, "message": "Too many food searches. Try again in a few minutes.",
        })
        self.assertTrue(1 <= int(blocked.headers["Retry-After"]) <= 300)
        # Another user has their own allowance, and the first user's comes back.
        other, _ = self.login("other@example.com")
        self.assertEqual(self.search("apple", other).status_code, 200)
        with patch("time.time", return_value=time.time() + 301):
            self.assertEqual(self.search("apple").status_code, 200)


class RecentFoodsRouteTest(ApiTestCase):
    def log(self, name, day, clock="12:00", calories=500, **extra):
        response = self.client.post("/api/foods", json={
            "user_id": self.user_id, "food_name": name, "calories": calories, "meal_type": "lunch",
            "logged_date": day, "logged_time": clock, **extra,
        })
        self.assertIn(response.status_code, (200, 201), response.json)

    def recent(self, **query):
        return self.client.get(f"/api/foods/recent/{self.user_id}", query_string=query)

    def names(self, **query):
        return [food["food_name"] for food in self.recent(**query).json["foods"]]

    def test_recent_foods_distinct_newest_first(self):
        self.log("chicken rice ", "2026-10-05", calories=650, protein_g=30, carbs_g=80, fat_g=20)
        self.log("Chicken rice", "2026-10-02", calories=500)
        self.log("Chicken rice", "2026-10-03", calories=600)
        self.log("Laksa", "2026-10-04", calories=700)
        self.log("Toast", "2026-10-05", clock="08:00", calories=200)
        response = self.recent()
        self.assertEqual(response.status_code, 200)
        self.assertIs(response.json["success"], True)
        self.assertEqual(response.json["foods"][0], {
            "food_name": "chicken rice", "calories": 650, "protein_g": 30, "carbs_g": 80,
            "fat_g": 20, "last_logged_date": "2026-10-05",
        })
        self.assertEqual(self.names(), ["chicken rice", "Toast", "Laksa"])

    def test_recent_foods_filter(self):
        self.log("Chicken rice", "2026-10-02")
        self.log("100% juice", "2026-10-03")
        self.assertEqual(self.names(q=" CHICK "), ["Chicken rice"])
        self.assertEqual(self.names(q="%"), ["100% juice"])
        self.assertEqual(self.names(q="pizza"), [])
        self.assertEqual(self.recent(q="a" * 80).status_code, 200)
        too_long = self.recent(q="a" * 81)
        self.assertEqual(too_long.status_code, 400)
        self.assertEqual(too_long.json, {"success": False, "message": "Search text is too long"})

    def test_recent_foods_max_20(self):
        for number in range(22):
            self.log(f"Food {number}", "2026-10-02", clock=f"10:{number:02}")
        self.assertEqual(self.names(), [f"Food {number}" for number in range(21, 1, -1)])

    def test_recent_foods_include_earlier_journeys(self):
        self.log("Old journey food", "2026-10-02")
        self.save_plan(PLAN_INPUT, mode="new", start_date="2026-10-10")
        self.assertEqual(self.names(), ["Old journey food"])

    def test_recent_foods_are_private(self):
        self.log("Chicken rice", "2026-10-02")
        other, other_id = self.login("other@example.com")
        self.assertEqual(other.get(f"/api/foods/recent/{self.user_id}").status_code, 403)
        self.assertEqual(other.get(f"/api/foods/recent/{other_id}").json["foods"], [])


if __name__ == "__main__":
    unittest.main()
