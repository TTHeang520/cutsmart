"""Food search in USDA FoodData Central (free, needs USDA_API_KEY in production).

Every value is an estimate per 100 g. No Flask here; the routes are in routes_food.py.
Open Food Facts was dropped on 2026-12-26: its name search was noisy, and asking two
databases one after the other doubled the wait. It may return with barcode scanning.
"""
import http.client
import io
import json
import logging
import math
import os
import socket
import time
import urllib.error
import urllib.request
from urllib.parse import quote, urlencode

from database import get_db_connection

RESULTS_PER_SOURCE = 20
SOURCE_TIMEOUT_SECONDS = 5
CACHE_SECONDS = 7 * 24 * 60 * 60
# Part of every cache key. Change it when the results change shape or source, so rows
# saved by an older version are not shown again (they expire after CACHE_SECONDS).
CACHE_VERSION = "v2"
# Nutrient numbers for kcal, in order of preference. Foundation foods have no 208:
# they give 958 (Atwater specific factors, like the older 208) and 957 (general factors).
CALORIE_NUMBERS = ("208", "958", "957")
USER_AGENT = "CutSmart/1.1 (+https://github.com/TTHeang520/cutsmart)"
MAX_NAME_LENGTH = 100  # same limit as food_name in the food log

logger = logging.getLogger(__name__)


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


def parse_usda(payload):
    items = []
    for food in _records(payload, "foods"):
        records = food.get("foodNutrients")
        if not isinstance(records, list):
            continue
        # Nutrient numbers: kcal (CALORIE_NUMBERS), 203 protein, 205 carbs, 204 fat.
        nutrients = {
            str(nutrient.get("nutrientNumber")): nutrient.get("value")
            for nutrient in records if isinstance(nutrient, dict)
        }
        calories = next((nutrients[number] for number in CALORIE_NUMBERS
                         if nutrients.get(number) is not None), None)
        items.append(_item(
            food.get("description"), food.get("brandName") or food.get("brandOwner"),
            calories, nutrients.get("203"),
            nutrients.get("205"), nutrients.get("204"),
            "usda", food.get("fdcId"),
        ))
    return [item for item in items if item]


def _usda_request(query):
    """USDA's gateway often answers GET searches with 400; POST with a JSON body did not
    fail once in testing on PythonAnywhere (2026-12-26). Returns (url, json body)."""
    key = os.environ.get("USDA_API_KEY") or "DEMO_KEY"
    return (
        "https://api.nal.usda.gov/fdc/v1/foods/search?" + urlencode({"api_key": key}, quote_via=quote),
        {"query": query, "pageSize": RESULTS_PER_SOURCE,
         "dataType": ["Foundation", "SR Legacy", "Survey (FNDDS)"]},
    )


# (name, build_request(query) -> (url, json body or None), parse(payload) -> items)
SOURCES = (
    ("usda", _usda_request, parse_usda),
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


def _fetch_json(url, headers, body=None):
    """GET one JSON document, or POST `body` as JSON when given. The USDA gateway
    sometimes answers a valid request with 400, so gateway errors get one more try
    before the same deadline."""
    deadline = time.monotonic() + SOURCE_TIMEOUT_SECONDS
    opener = urllib.request.build_opener(_DeadlineHandler(deadline))
    data = None
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers = {**headers, "Content-Type": "application/json"}
    request = urllib.request.Request(url, data=data, headers=headers)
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
    """Search the food database. A failed source is listed in sources_failed, never raised.

    Only complete results are cached, so a source that was down is tried again next time.
    """
    query = query.strip()
    query_key = f"{CACHE_VERSION}:{query.lower()}"
    cached = _read_cache(query_key)
    if cached is not None:
        return {"results": cached, "sources_failed": [], "cached": True}

    fetch = fetch or _fetch_json

    def ask(source):
        name, build_request, parse = source
        url, body = build_request(query)
        try:
            return parse(fetch(url, {"User-Agent": USER_AGENT}, body))[:RESULTS_PER_SOURCE]
        except Exception as error:  # Timeouts, HTTP errors, HTML pages, changed formats: all "source failed".
            # Goes to the server's error log. Never log the URL: it holds the API key.
            message = str(error)
            key = os.environ.get("USDA_API_KEY")
            if key:
                message = message.replace(key, "***")
            logger.warning("Food search: %s failed (%s: %s)", name, type(error).__name__, message[:200])
            return None

    # One after the other: PythonAnywhere does not support threads in web apps.
    answers = [ask(source) for source in SOURCES]

    results = [item for answer in answers for item in answer or []]
    failed = [source[0] for source, answer in zip(SOURCES, answers) if answer is None]
    if not failed:
        _write_cache(query_key, results)
    return {"results": results, "sources_failed": failed, "cached": False}
