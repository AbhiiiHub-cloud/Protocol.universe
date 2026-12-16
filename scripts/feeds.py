"""Download and parse feeds, video channels, market prices and hazard alerts."""
import gzip
import hashlib
import html
import json
import re
import time
import datetime as dt
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
ARCHIVE = DATA / "archive"
WINDOW = 24 * 3600
UA = ("Mozilla/5.0 (compatible; ProtocolUniverse/1.0; "
      "+https://github.com/AbhiiiHub-cloud/Protocol.universe)")

DISASTER = re.compile(
    r"\b(earthquakes?|aftershocks?|tsunamis?|flood(s|ing|ed)?|cyclones?|"
    r"hurricanes?|typhoons?|tornado(es)?|wildfires?|bushfires?|volcan(o|oes|ic)|"
    r"landslides?|mudslides?|avalanches?|droughts?|heatwaves?|blizzards?|"
    r"cloudbursts?|monsoon|storms?)\b", re.I)
DISPUTE = re.compile(
    r"\b(controvers\w+|backlash|lawsuits?|sue[sd]?|suing|accus\w+|alleg\w+|"
    r"apolog\w+|scandals?|feuds?|slams?|criticis\w+|criticiz\w+|outrage|"
    r"defends?|denies|denied|row|boycott\w*)\b", re.I)
JUNK = re.compile(r"horoscope|crossword|superquiz|wordle|sudoku|lottery (result|winn)|"
                  r"good word|target time|quordle|rashifal", re.I)
# Where a general feed files a story, taken from the story's own address.
PATHS = [("sport", r"/(sports?|cricket|football|ipl[\w-]*|tennis|golf|nba|nfl|rugby)/"),
         ("people", r"/(entertainment|movies?|lifestyle|culture|music|tv|celebrit\w*|"
                    r"showbiz|bollywood|web-series|life-style|trending|viral)/"),
         ("markets", r"/(markets?|stocks?|ipo)/"),
         ("business", r"/(business|economy|companies|industry|money|personal-finance)/"),
         ("science", r"/(tech|technology|gadgets|science|ai)/")]


def place(section, url):
    if section in ("national", "world"):
        path = urllib.parse.urlsplit(url).path.lower()
        for name, rule in PATHS:
            if re.search(rule, path):
                return name
    return section


MARKETS = [
    ("^NSEI", "Nifty 50", "Indices"), ("^BSESN", "Sensex", "Indices"),
    ("^GSPC", "S&P 500", "Indices"), ("^IXIC", "Nasdaq", "Indices"),
    ("^DJI", "Dow Jones", "Indices"), ("^FTSE", "FTSE 100", "Indices"),
    ("^GDAXI", "DAX", "Indices"), ("^N225", "Nikkei 225", "Indices"),
    ("^HSI", "Hang Seng", "Indices"), ("000001.SS", "Shanghai", "Indices"),
    ("GC=F", "Gold", "Commodities"), ("SI=F", "Silver", "Commodities"),
    ("BZ=F", "Brent crude", "Commodities"),
    ("INR=X", "USD/INR", "Currencies"), ("EURUSD=X", "EUR/USD", "Currencies"),
    ("GBPUSD=X", "GBP/USD", "Currencies"), ("JPY=X", "USD/JPY", "Currencies"),
    ("BTC-USD", "Bitcoin", "Crypto"), ("ETH-USD", "Ethereum", "Crypto"),
]


# Personal identity numbers that some official notices print: Indian PAN and Aadhaar.
PRIVATE = re.compile(r"\s?\(?\b(?:[A-Z]{5}\d{4}[A-Z]|\d{4} \d{4} \d{4})\b\)?")


def get(url, tries=2):
    """Download a URL and return its bytes."""
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers={
                "User-Agent": UA, "Accept": "*/*", "Accept-Encoding": "gzip"})
            with urllib.request.urlopen(req, timeout=20) as res:
                body = res.read(8_000_000)
            return gzip.decompress(body) if body[:2] == b"\x1f\x8b" else body
        except Exception:
            if attempt == tries - 1:
                raise
            time.sleep(2)


def clean(text, limit=None):
    """Strip markup and, if asked, shorten at a word boundary."""
    text = html.unescape(html.unescape(text or ""))
    text = re.sub(r"<[^>]*>", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    text = re.sub(r"\s+(’s\b|[.,;:!?](?=\s|$))", r"\1", text)
    if limit and len(text) > limit:
        text = text[:limit].rsplit(" ", 1)[0].rstrip(",.;:- ") + "…"
    return PRIVATE.sub("", text)


def clean_url(url):
    """Accept only web links and drop tracking parameters."""
    parts = urllib.parse.urlsplit((url or "").strip())
    if parts.scheme not in ("http", "https") or not parts.netloc:
        return None
    keep = [(k, v) for k, v in urllib.parse.parse_qsl(parts.query)
            if not re.match(r"(utm_|at_|ns_|cmp|traffic_source)", k, re.I)]
    return urllib.parse.urlunsplit(
        parts._replace(query=urllib.parse.urlencode(keep), fragment=""))


def when(text):
    """Parse an RSS or Atom date into Unix seconds, or None."""
    text = (text or "").strip()
    if not text:
        return None
    text = re.sub(r"^(\d{1,2} \w{3}), (\d{4}) ([+-]\d{4})$", r"\1 \2 00:00:00 \3", text)
    ist = text.endswith("IST")
    value = None
    try:
        value = dt.datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        try:
            value = parsedate_to_datetime(text)
        except (TypeError, ValueError, IndexError):
            return None
    if value.tzinfo is None or ist:
        zone = dt.timezone(dt.timedelta(hours=5.5)) if ist else dt.timezone.utc
        value = value.replace(tzinfo=zone)
    return int(value.timestamp())


def split_tag(node):
    """Return (namespace, local name) in lower case."""
    if not isinstance(node.tag, str):
        return "", ""
    if "}" in node.tag:
        space, name = node.tag[1:].split("}", 1)
        return space.lower(), name.lower()
    return "", node.tag.lower()


def find_image(entry):
    best, width = None, -1
    for node in entry.iter():
        space, name = split_tag(node)
        kind = node.get("type", "") + node.get("medium", "")
        url = node.get("url")
        is_media = "mrss" in space and name in ("content", "thumbnail")
        if not url or not (is_media or name == "enclosure"):
            continue
        if "video" in kind or "audio" in kind:
            continue
        size = int(re.sub(r"\D", "", node.get("width") or "") or 0)
        if size > width:
            best, width = url, size
    if not best or not best.startswith("https://"):
        return None
    return re.sub(r"/standard/\d+/", "/standard/800/", best)


def parse_feed(raw, feed, now):
    """Turn RSS, RDF or Atom bytes into story records."""
    stories = []
    for entry in ET.fromstring(raw.strip()).iter():
        if split_tag(entry)[1] not in ("item", "entry"):
            continue
        field = {}
        for node in entry:
            space, name = split_tag(node)
            if "mrss" in space or "itunes" in space:
                continue
            if name == "link" and node.get("href"):
                if node.get("rel", "alternate") == "alternate":
                    field.setdefault("link", node.get("href"))
            elif node.text and node.text.strip():
                field.setdefault(name, node.text)
        title = clean(field.get("title"), 220)
        title = re.sub(r"\s+[|]\s+[^|]{2,24}$", "", title)  # outlet name at the end
        url = clean_url(field.get("link") or field.get("guid"))
        stamp = when(field.get("pubdate") or field.get("published")
                     or field.get("date") or field.get("updated"))
        if not title or not url or not stamp:
            continue
        if stamp > now + 3600:
            continue
        summary = clean(field.get("description") or field.get("summary"), 220)
        section = place(feed["section"], url)
        if not section or JUNK.search(title):
            continue
        tags = []
        if section in ("national", "world", "nature") and DISASTER.search(title):
            tags.append("disaster")
        if section == "people" and DISPUTE.search(title):
            tags.append("controversy")
        stories.append({
            "id": hashlib.sha1(url.encode()).hexdigest()[:12],
            "title": title, "url": url, "source": feed["source"],
            "country": feed["country"], "section": section,
            "published": min(stamp, now),
            "summary": "" if summary == title else summary,
            "image": find_image(entry), "tags": tags})
    return stories


def rows(name):
    """Read a config list: four columns split by a bar, # for notes."""
    for line in (ROOT / "config" / name).read_text("utf-8").splitlines():
        if line.strip() and not line.lstrip().startswith("#"):
            yield [part.strip() for part in line.split(" | ", 3)]


def load_sources():
    return [dict(country=c, section=s, source=n, url=u)
            for c, s, n, u in rows("sources.txt")]


def load_channels():
    return [dict(country=c, section=s, source=n, channel=i[:24], lang=i[24:].strip(" |"))
            for c, s, n, i in rows("channels.txt")]


def load_live():
    """Live TV. Channels marked here allow other sites to show their stream."""
    return [dict(country=c, here=h == "here", source=n, channel=i[:24],
                 lang=i[24:].strip(" |")) for c, h, n, i in rows("live.txt")]


def load_countries():
    return json.loads((ROOT / "config/countries.json").read_text("utf-8"))


def describe(text, title):
    """The first useful lines of a video description, without links or adverts."""
    good = []
    for line in (text or "").splitlines():
        line = re.sub(r"#\w+", "", clean(line)).strip(" -|")
        if re.search(r"https?:|www\.|subscribe|follow us|download|whatsapp|telegram|"
                     r"^about |watch live|click here|instagram|facebook|©", line, re.I):
            if good:
                break
            continue
        stuffed = line.count("|") > 1 or line.count(",") * 18 > len(line)
        if len(line) > 40 and not stuffed and line.lower() != title.lower():
            good.append(line)
        if len(" ".join(good)) > 260:
            break
    return clean(" ".join(good), 260)


def fetch_channel(feed, now):
    """Newest videos of one official channel; Shorts are marked short."""
    space = {"a": "http://www.w3.org/2005/Atom",
             "y": "http://www.youtube.com/xml/schemas/2015",
             "m": "http://search.yahoo.com/mrss/"}
    found = []
    try:
        root = ET.fromstring(get("https://www.youtube.com/feeds/videos.xml?channel_id="
                                 + feed["channel"], 3))
        for entry in root.findall("a:entry", space):
            title = clean(entry.findtext("a:title", "", space))
            title = re.sub(r"\s+[•|｜]\s.*$", "", title) if len(title) > 40 and not feed["lang"] else title
            title = re.sub(r"[\U0001F300-\U0001FAFF\u2600-\u27BF\uFE0F]", "", title)
            title = re.sub(r"\s+", " ", re.sub(r"#\w+", "", title)).strip(" |-")
            video = entry.findtext("y:videoId", "", space)
            stamp = when(entry.findtext("a:published", "", space))
            if not stamp or len(title) < 12 or not re.fullmatch(r"[\w-]{11}", video):
                continue
            link = entry.find("a:link", space)
            views = entry.find(".//m:statistics", space)
            found.append({
                "id": video, "title": clean(title, 140), "source": feed["source"],
                "country": feed["country"], "section": feed["section"],
                "published": min(stamp, now), "lang": feed["lang"],
                "summary": describe(entry.findtext(".//m:description", "", space), title),
                "views": int(views.get("views") or 0) if views is not None else 0,
                "short": link is not None and "/shorts/" in link.get("href", "")})
        return feed, found, None if found else "no videos"
    except Exception as err:
        return feed, [], "%s: %s" % (type(err).__name__, str(err)[:120])


def fetch_feed(feed, now):
    try:
        stories = parse_feed(get(feed["url"]), feed, now)
        return feed, stories, None if stories else "no dated stories in feed"
    except Exception as err:
        return feed, [], "%s: %s" % (type(err).__name__, str(err)[:120])


def fetch_market(entry):
    symbol, name, group = entry
    try:
        chart = json.loads(get(
            "https://query1.finance.yahoo.com/v8/finance/chart/"
            + urllib.parse.quote(symbol) + "?range=1mo&interval=1d"))
        result = chart["chart"]["result"][0]
        meta = result["meta"]
        day = lambda sec: (sec + meta.get("gmtoffset", 0)) // 86400
        bars = [(t, c) for t, c in zip(
            result["timestamp"], result["indicators"]["quote"][0]["close"]) if c]
        closes = [c for _, c in bars]
        price = meta["regularMarketPrice"]
        # Compare with the last close from an earlier trading day.
        before = [c for t, c in bars
                  if day(t) < day(meta["regularMarketTime"])][-1]
        return {"symbol": symbol, "name": name, "group": group,
                "price": round(price, 4), "change": round(price - before, 4),
                "percent": round((price / before - 1) * 100, 2),
                "currency": result["meta"].get("currency"),
                "time": result["meta"].get("regularMarketTime"),
                "history": [round(c, 4) for c in closes]}
    except Exception as err:
        print("  market", symbol, type(err).__name__, err)
        return None


def fetch_quakes(now):
    data = json.loads(get("https://earthquake.usgs.gov/earthquakes/feed/"
                          "v1.0/summary/4.5_week.geojson"))
    return [{"kind": "Earthquake", "title": f["properties"]["place"],
             "level": f["properties"].get("alert") or "",
             "magnitude": round(f["properties"]["mag"], 1),
             "time": f["properties"]["time"] // 1000,
             "lon": f["geometry"]["coordinates"][0],
             "lat": f["geometry"]["coordinates"][1],
             "url": f["properties"]["url"], "source": "USGS"}
            for f in data["features"]
            if now - f["properties"]["time"] / 1000 <= 2 * WINDOW]


def fetch_gdacs(now):
    kinds = {"TC": "Cyclone", "FL": "Flood", "VO": "Volcano",
             "DR": "Drought", "WF": "Wildfire", "TS": "Tsunami",
             "EQ": "Earthquake alert"}
    found = []
    for item in ET.fromstring(get("https://www.gdacs.org/xml/rss.xml")).iter("item"):
        field = {}
        for node in item.iter():  # the item comes before nested files
            if node.text and node.text.strip():
                field.setdefault(split_tag(node)[1], node.text.strip())
        kind = kinds.get(field.get("eventtype"))
        if not kind or field.get("iscurrent", "true").lower() != "true":
            continue
        if not field.get("lat") or not field.get("long"):
            continue
        level = field.get("alertlevel", "").lower()
        if field["eventtype"] == "EQ" and level == "green":
            continue  # USGS already lists these
        title = re.sub(r"^(green|orange|red) \w+( alert)? (for|in) ", "",
                       clean(field.get("title"), 160), flags=re.I)
        title = title.replace("on going", "ongoing").replace(",,", ",")
        found.append({"kind": kind, "title": title[:1].upper() + title[1:],
                      "level": level,
                      "time": when(field.get("pubdate")) or now,
                      "lon": float(field["long"]), "lat": float(field["lat"]),
                      "url": clean_url(field.get("link")), "source": "GDACS"})
    return found


def fetch_volcanoes(now):
    data = json.loads(get("https://eonet.gsfc.nasa.gov/api/v3/events"
                          "?category=volcanoes&status=open&days=14"))
    found = []
    for event in data["events"]:
        spot = event["geometry"][-1]
        if spot["type"] == "Point":
            found.append({"kind": "Volcano", "title": event["title"], "level": "",
                          "time": when(spot["date"]) or now,
                          "lon": spot["coordinates"][0],
                          "lat": spot["coordinates"][1],
                          "url": clean_url(event["sources"][0]["url"]),
                          "source": "NASA EONET"})
    return found


def read_json(path, default):
    try:
        return json.loads(path.read_text("utf-8"))
    except (OSError, ValueError):
        return default


def write_json(path, data):
    """One record per line, so Git stores only what changed."""
    path.parent.mkdir(parents=True, exist_ok=True)
    pack = lambda v: json.dumps(v, ensure_ascii=False, separators=(",", ":"))
    parts = []
    for key, value in data.items():
        if isinstance(value, list) and value:
            rows = ",\n".join(pack(v) for v in value)
            parts.append(pack(key) + ":[\n" + rows + "\n]")
        else:
            parts.append(pack(key) + ":" + pack(value))
    path.write_text("{\n" + ",\n".join(parts) + "\n}\n", "utf-8")
