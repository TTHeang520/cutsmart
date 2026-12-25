"""Food search in two free databases: Open Food Facts and USDA FoodData Central.

Every value is an estimate per 100 g. No Flask here; the routes are in routes_food.py.
"""
import http.client
import io
import json
import math
import os
import socket
import time
import urllib.error
import urllib.request
from urllib.parse import quote, urlencode

from database import get_db_connection

RESULTS_PER_SOURCE = 10
SOURCE_TIMEOUT_SECONDS = 5
CACHE_SECONDS = 7 * 24 * 60 * 60
USER_AGENT = "CutSmart/1.1 (+https://github.com/TTHeang520/cutsmart)"
MAX_NAME_LENGTH = 100  # same limit as food_name in the food log


def _number(value):
    """Return a finite, non-negative float (2 decimals), or None. The databases send numbers and strings."""
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        return None
    try:
        number = float(value)
    except (ValueError, OverflowError):
        return None
    return round(number, 2) if math.isfinite(number) and number >= 0 else None


def _text(value):
    return value.strip()[:MAX_NAME_LENGTH].strip() if isinstance(value, str) else ""


def _item(name, brand, calories, protein, carbs, fat, source, source_ref):
    """Build one search result, or None when the name or the calories are unusable."""
    name, calories = _text(name), _number(calories)
    if not name or calories is None:
        return None
    return {
        "name": name,
        "brand": _text(brand) or None,
        "serving_label": "100 g",
        "calories": calories,
        "protein_g": _number(protein),
        "carbs_g": _number(carbs),
        "fat_g": _number(fat),
        "source": source,
        "source_ref": "" if source_ref is None else str(source_ref),
    }


def _records(payload, key):
    """An unexpected payload is a failed source, not "no foods found"."""
    records = payload.get(key) if isinstance(payload, dict) else None
    if not isinstance(records, list):
        raise ValueError(f"Unexpected response: no '{key}' list")
    return [record for record in records if isinstance(record, dict)]


def parse_open_food_facts(payload):
    items = []
    for product in _records(payload, "products"):
        nutriments = product.get("nutriments")
        if not isinstance(nutriments, dict):
            continue
        items.append(_item(
            product.get("product_name"), product.get("brands"),
            nutriments.get("energy-kcal_100g"), nutriments.get("proteins_100g"),
            nutriments.get("carbohydrates_100g"), nutriments.get("fat_100g"),
            "open_food_facts", product.get("code"),
        ))
    return [item for item in items if item]


def parse_usda(payload):
    items = []
    for food in _records(payload, "foods"):
        records = food.get("foodNutrients")
        if not isinstance(records, list):
            continue
        # Nutrient numbers: 208 kcal, 203 protein, 205 carbs, 204 fat.
        nutrients = {
            str(nutrient.get("nutrientNumber")): nutrient.get("value")
            for nutrient in records if isinstance(nutrient, dict)
        }
        items.append(_item(
            food.get("description"), food.get("brandName") or food.get("brandOwner"),
            nutrients.get("208"), nutrients.get("203"),
            nutrients.get("205"), nutrients.get("204"),
            "usda", food.get("fdcId"),
        ))
    return [item for item in items if item]


def _open_food_facts_url(query):
    return "https://world.openfoodfacts.org/cgi/search.pl?" + urlencode({
        "search_terms": query, "search_simple": 1, "json": 1,
        "page_size": RESULTS_PER_SOURCE, "fields": "code,product_name,brands,nutriments",
    }, quote_via=quote)


def _usda_url(query):
    return "https://api.nal.usda.gov/fdc/v1/foods/search?" + urlencode({
        "query": query, "pageSize": RESULTS_PER_SOURCE,
        "dataType": "Foundation,SR Legacy,Survey (FNDDS)",
        "api_key": os.environ.get("USDA_API_KEY") or "DEMO_KEY",
    }, quote_via=quote)


# In the order the results are shown.
SOURCES = (
    ("open_food_facts", _open_food_facts_url, parse_open_food_facts),
    ("usda", _usda_url, parse_usda),
)


def _time_left(deadline):
    left = deadline - time.monotonic()
    if left <= 0:
        raise TimeoutError("The food database took too long to answer")
    return left


def _connect(address, deadline):
    """Like socket.create_connection, but all addresses of a server share one deadline."""
    host, port = address
    failure = OSError(f"No address found for {host}")
    for family, kind, protocol, _, target in socket.getaddrinfo(host, port, type=socket.SOCK_STREAM):
        left = _time_left(deadline)
        sock = None
        try:
            sock = socket.socket(family, kind, protocol)
            sock.settimeout(left)
            sock.connect(target)
            return sock
        except OSError as error:
            failure = error
            if sock is not None:
                sock.close()
    raise failure


class _DeadlineReader(io.RawIOBase):
    """Reads a socket, letting every wait use only the time left before the deadline."""

    def __init__(self, sock, deadline):
        self._sock = sock
        self._raw = sock.makefile("rb", buffering=0)
        self._deadline = deadline

    def readable(self):
        return True

    def readinto(self, buffer):
        self._sock.settimeout(_time_left(self._deadline))
        return self._raw.readinto(buffer)

    def close(self):
        self._raw.close()
        super().close()


class _DeadlineConnection(http.client.HTTPConnection):
    deadline = None

    def connect(self):
        self._create_connection = lambda address, *_: _connect(address, self.deadline)
        super().connect()
        # For HTTPS this runs before the TLS handshake, which then uses the time left.
        self.sock.settimeout(_time_left(self.deadline))

    def response_class(self, sock, *args, **kwargs):
        response = http.client.HTTPResponse(sock, *args, **kwargs)
        response.fp.close()
        response.fp = io.BufferedReader(_DeadlineReader(sock, self.deadline))
        return response


class _DeadlineHTTPSConnection(http.client.HTTPSConnection, _DeadlineConnection):
    pass


class _DeadlineHandler(urllib.request.HTTPSHandler, urllib.request.HTTPHandler):
    """urlopen's own timeout restarts at every wait, so a slow source could take far
    longer. This gives one source a single deadline for connecting, headers and body.
    (Looking up the server's name is left to the operating system's own limit.)"""

    def __init__(self, deadline):
        super().__init__()
        self._deadline = deadline

    def _open(self, connection_class, request):
        def connect(host, **kwargs):
            connection = connection_class(host, **kwargs)
            connection.deadline = self._deadline
            return connection
        return self.do_open(connect, request)

    def http_open(self, request):
        return self._open(_DeadlineConnection, request)

    def https_open(self, request):
        return self._open(_DeadlineHTTPSConnection, request)


def _fetch_json(url, headers):
    """GET one JSON document. The USDA gateway sometimes answers a valid request
    with 400, so gateway errors get one more try before the same deadline."""
    deadline = time.monotonic() + SOURCE_TIMEOUT_SECONDS
    opener = urllib.request.build_opener(_DeadlineHandler(deadline))
    request = urllib.request.Request(url, headers=headers)
    try:
        response = opener.open(request)
    except urllib.error.HTTPError as error:
        if error.code != 400 and error.code < 500:
            raise
        error.close()
        response = opener.open(request)
    with response:
        return json.loads(response.read())


def ensure_cache_table(connection):
    connection.execute("""CREATE TABLE IF NOT EXISTS food_search_cache (
        query_key TEXT PRIMARY KEY,
        results_json TEXT NOT NULL,
        fetched_at INTEGER NOT NULL
    )""")


def _read_cache(query_key):
    connection = get_db_connection()
    try:
        ensure_cache_table(connection)
        row = connection.execute(
            "SELECT results_json FROM food_search_cache WHERE query_key = ? AND fetched_at > ?",
            (query_key, int(time.time()) - CACHE_SECONDS),
        ).fetchone()
    finally:
        connection.close()
    return None if row is None else json.loads(row["results_json"])


def _write_cache(query_key, results):
    now = int(time.time())
    connection = get_db_connection()
    try:
        ensure_cache_table(connection)
        connection.execute("DELETE FROM food_search_cache WHERE fetched_at <= ?", (now - CACHE_SECONDS,))
        connection.execute("INSERT OR REPLACE INTO food_search_cache VALUES (?, ?, ?)",
                           (query_key, json.dumps(results), now))
        connection.commit()
    finally:
        connection.close()


def search_foods(query, fetch=None):
    """Search both databases. A failed source is listed in sources_failed, never raised.

    Only complete results are cached, so a source that was down is tried again next time.
    """
    query = query.strip()
    query_key = query.lower()
    cached = _read_cache(query_key)
    if cached is not None:
        return {"results": cached, "sources_failed": [], "cached": True}

    fetch = fetch or _fetch_json

    def ask(source):
        _, build_url, parse = source
        try:
            return parse(fetch(build_url(query), {"User-Agent": USER_AGENT}))[:RESULTS_PER_SOURCE]
        except Exception:  # Timeouts, HTTP errors, HTML pages, changed formats: all "source failed".
            return None

    # One after the other: PythonAnywhere does not support threads in web apps.
    answers = [ask(source) for source in SOURCES]

    results = [item for answer in answers for item in answer or []]
    failed = [source[0] for source, answer in zip(SOURCES, answers) if answer is None]
    if not failed:
        _write_cache(query_key, results)
    return {"results": results, "sources_failed": failed, "cached": False}
