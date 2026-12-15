#!/usr/bin/env python3
"""Protocol.Universe collector.

Reads every feed in config/sources.txt plus market and hazard data, then writes
  data/latest.json             the last 24 hours, used by the website
  data/archive/YYYY-MM-DD.json every story published that day (UTC)
  data/archive/index.json      the list of archived days

Standard library only. Run:  python3 scripts/update_news.py
"""
import concurrent.futures as cf
import datetime as dt
import gzip
import hashlib
import html
import json
import math
import re
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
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
STOP = set("""a an and are as at after be been by but can could for from has have
he her his how in into is it its more new not of off on or our out over say says
said she that the their them they this to up us was we were what when where who
why will with would you your amid about against before first last live latest
news update updates watch video year years day days week man woman people world
top best one two three""".split())
# Common news words that do not prove two headlines share an event.
GENERIC = set("""sign deal trade talk court police minister president prime
government govt report leader kill killed dead death dies injured attack war win
wins cup final match team star film movie show share stock market price rise fall
high low set plan call case over major big open start end back get make take month
four five six seven eight nine ten hundred crore lakh million billion""".split())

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
    return text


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
        url = clean_url(field.get("link") or field.get("guid"))
        stamp = when(field.get("pubdate") or field.get("published")
                     or field.get("date") or field.get("updated"))
        if not title or not url or not stamp:
            continue
        if stamp > now + 3600:
            continue
        summary = clean(field.get("description") or field.get("summary"), 220)
        tags = []
        if feed["category"] in ("world", "nature", "science") \
                and DISASTER.search(title):
            tags.append("disaster")
        if feed["category"] == "people" and DISPUTE.search(title):
            tags.append("controversy")
        stories.append({
            "id": hashlib.sha1(url.encode()).hexdigest()[:12],
            "title": title, "url": url, "source": feed["source"],
            "category": feed["category"], "region": feed["region"],
            "published": min(stamp, now),
            "summary": "" if summary == title else summary,
            "image": find_image(entry), "tags": tags})
    return stories


def load_sources():
    feeds = []
    for line in (ROOT / "config/sources.txt").read_text("utf-8").splitlines():
        if line.strip() and not line.lstrip().startswith("#"):
            category, region, source, url = (p.strip() for p in line.split("|", 3))
            feeds.append(dict(category=category, region=region,
                              source=source, url=url))
    return feeds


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


def words(title):
    tokens = re.findall(r"[a-z0-9]+", title.lower().replace("'s", ""))
    return {t[:-1] if len(t) > 4 and t.endswith("s") else t
            for t in tokens if t not in STOP and len(t) > 2}


def rank(stories, now):
    """Group headlines about one event; more separate outlets ranks higher."""
    bags = [words(s["title"]) for s in stories]
    seen_in = Counter(t for bag in bags for t in bag)
    weight = {t: math.log(1 + len(stories) / n) for t, n in seen_in.items()}
    index, groups = defaultdict(set), []
    for i in sorted(range(len(stories)), key=lambda n: stories[n]["published"]):
        shared = Counter()
        for token in bags[i]:
            for g in index[token]:
                shared[g] += 1
        mine = sum(weight[t] for t in bags[i]) or 1
        best, best_score = None, 0
        for g, count in shared.items():
            if count < 3:
                continue
            other = bags[groups[g][0]]
            both = sum(weight[t] for t in bags[i] & other)
            score = both / math.sqrt(mine * (sum(weight[t] for t in other) or 1))
            if len(bags[i] & other - GENERIC) >= 2 and score > best_score:
                best, best_score = g, score
        if best is not None and best_score >= 0.4:
            groups[best].append(i)
        else:
            groups.append([i])
            for token in bags[i]:
                index[token].add(len(groups) - 1)
    top = []
    for group in groups:
        outlets = {stories[i]["source"] for i in group}
        if len(outlets) < 2:
            continue
        newest = max(stories[i]["published"] for i in group)
        lead = max(group, key=lambda i: (bool(stories[i]["image"]),
                                         stories[i]["published"]))
        score = len(outlets) ** 1.5 * math.exp(-(now - newest) / 3600 / 14)
        top.append({"id": stories[lead]["id"], "outlets": len(outlets),
                    "score": round(score, 3),
                    "related": [stories[i]["id"] for i in group if i != lead]})
    return sorted(top, key=lambda t: -t["score"])[:40]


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


def main():
    now = int(time.time())
    previous = read_json(DATA / "latest.json", {})
    feeds = load_sources()
    stories = {s["id"]: s for s in previous.get("items", [])}
    problems = []
    with cf.ThreadPoolExecutor(16) as pool:
        markets = pool.map(fetch_market, MARKETS)
        hazard_jobs = [(f.__name__, pool.submit(f, now))
                       for f in (fetch_quakes, fetch_gdacs, fetch_volcanoes)]
        for feed, found, error in pool.map(lambda f: fetch_feed(f, now), feeds):
            print("%4d  %s (%s)%s" % (len(found), feed["source"],
                  feed["category"], "  FAILED " + error if error else ""))
            if error:
                problems.append({"source": feed["source"],
                                 "category": feed["category"], "error": error})
            fresh = set()
            for story in found:
                if story["id"] in fresh:
                    continue
                fresh.add(story["id"])
                old = stories.get(story["id"])
                if old:
                    story["category"] = old["category"]
                    story["region"] = old["region"]
                    story["published"] = old["published"]
                    story["tags"] = sorted(set(old["tags"]) | set(story["tags"]))
                stories[story["id"]] = story
        last = {m["symbol"]: m for m in previous.get("markets", [])}
        quotes = [m or last.get(e[0]) for m, e in zip(markets, MARKETS)]
        quotes = [m for m in quotes if m]
        hazards = []
        for name, job in hazard_jobs:
            try:
                hazards += job.result()
            except Exception as err:
                print("  hazard", name, type(err).__name__, err)
                problems.append({"source": name, "category": "hazards",
                                 "error": str(err)[:120]})

    recent = [s for s in stories.values() if now - s["published"] <= WINDOW]
    unique = {}
    for story in sorted(recent, key=lambda s: s["published"]):
        unique.setdefault((story["source"], story["title"].lower()), story)
    recent = sorted(unique.values(), key=lambda s: (-s["published"], s["id"]))
    order = {"red": 0, "orange": 1, "yellow": 2}
    hazards.sort(key=lambda h: (order.get(h["level"], 3), -h["time"]))

    latest = {
        "generated": now, "window_hours": 24,
        "feeds_total": len(feeds),
        "feeds_ok": len(feeds) - sum(p["category"] != "hazards" for p in problems),
        "problems": problems, "markets": quotes, "hazards": hazards,
        "top": rank(recent, now), "items": recent}
    write_json(DATA / "latest.json", latest)

    days = defaultdict(list)
    for story in recent:
        day = dt.datetime.fromtimestamp(story["published"], dt.timezone.utc)
        days[day.strftime("%Y-%m-%d")].append(story)
    today = dt.datetime.fromtimestamp(now, dt.timezone.utc).strftime("%Y-%m-%d")
    days.setdefault(today, [])
    for day, found in days.items():
        path = ARCHIVE / (day + ".json")
        kept = read_json(path, {"date": day, "markets": [], "hazards": [],
                                "items": []})
        merged = {s["id"]: s for s in kept["items"]}
        for story in found:
            merged[story["id"]] = {k: v for k, v in story.items() if k != "image"}
        kept["items"] = sorted(merged.values(),
                               key=lambda s: (s["published"], s["id"]))
        if day == today:
            kept["markets"] = [{k: v for k, v in m.items() if k != "history"}
                               for m in quotes]
            events = {h["url"]: h for h in kept["hazards"] + hazards}
            kept["hazards"] = sorted(events.values(),
                                     key=lambda h: (h["time"], h["url"] or ""))
        write_json(path, kept)

    counts = {d["date"]: d["stories"] for d in
              read_json(ARCHIVE / "index.json", {"days": []})["days"]}
    for day in days:
        counts[day] = len(read_json(ARCHIVE / (day + ".json"), {})["items"])
    write_json(ARCHIVE / "index.json", {"days": [
        {"date": d, "stories": counts[d]} for d in sorted(counts, reverse=True)]})

    print("\n%d stories, %d top stories, %d markets, %d hazards, %d/%d feeds ok" % (
        len(recent), len(latest["top"]), len(quotes), len(hazards),
        latest["feeds_ok"], len(feeds)))
    if latest["feeds_ok"] < len(feeds) * 0.5:
        sys.exit("More than half of the feeds failed. See the list above.")


if __name__ == "__main__":
    main()
