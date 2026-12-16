#!/usr/bin/env python3
"""Protocol.Universe collector.

Reads config/sources.txt, config/channels.txt and config/countries.json, then writes
  data/archive/YYYY-MM-DD.json  every story and clip of that day (UTC), kept in Git
  data/archive/index.json       the list of archived days
  data/live/                    the files the website reads, rebuilt on every run

Standard library only. Run:  python3 scripts/update_news.py
"""
import concurrent.futures as cf
import datetime as dt
import math
import re
import shutil
import sys
import time
from collections import Counter, defaultdict

import feeds as f
import topics

LIVE = f.DATA / "live"
HOUR = 3600
RECENT = 48 * HOUR       # stories that can appear in topics and lists
KEEP_GOV = 21 * 24 * HOUR
BEATS = {
    "trade": r"trade deal|trade pact|tariff|export|import|\bfta\b|free trade|customs",
    "jobs": r"\bjobs?\b|hiring|layoff|lay off|salar(y|ies)|wage|workforce|employee|"
            r"employment|unemploy|recruit|\bh-?1b\b|pay rise|workplace|return to office|appraisal",
    "economy": r"\bgdp\b|inflation|interest rate|rate (cut|hike)|repo|central bank|\brbi\b|"
               r"\bfed\b|recession|fiscal|economy|economic growth|deficit|rupee|monetary",
    "money": r"\btax|income tax|\bitr\b|\bgst\b|\bepfo?\b|pension|mortgage|home loan|"
             r"fixed deposit|mutual fund|insurance|savings|\bupi\b|credit card|\bsip\b",
    "startups": r"start-?ups?|funding round|raises \$|venture|unicorn|seed round|series [a-e]\b",
    "energy": r"\boil\b|crude|\bgas\b|opec|solar|power plant|electricity|renewable|coal|lng",
    "companies": r"profit|revenue|earnings|results|acquir|merger|stake|\bceo\b|\bipo\b|"
                 r"shares|\bltd\b|\binc\b|quarter|order win|launches",
}
BEATS = {name: re.compile(rule, re.I) for name, rule in BEATS.items()}
WEIGHT = {"business": 1.25, "markets": 1.0, "jobs": 1.2, "national": 1.0, "world": 1.0,
          "science": 0.9, "nature": 0.9, "sport": 0.4, "people": 0.35}
PRIORITY = ["gov", "hindi", "jobs", "markets", "business", "science", "nature",
            "sport", "people", "national", "world"]
# Daily market housekeeping that buries the announcements people need.
ROUTINE = re.compile(r"auction|cut-off|money market operations|variable rate|t-bill|treasury bill|"
                     r"account balances|underwriting|tender|logo design|quiz|transparency data|"
                     r"statistics: database|redemption price|notice of demand|release order|"
                     r"drawn against|attachment|recovery certificate", re.I)
OLD_REGION = {"India": "IN"}


def upgrade(story):
    """Read stories saved by the first version of the site."""
    if "section" not in story:
        story["section"] = story.pop("category")
        story["country"] = OLD_REGION.get(story.pop("region", ""), "XX")
        if story["section"] == "world" and story["country"] != "XX":
            story["section"] = "national"
    return story


def day_of(stamp):
    return dt.datetime.fromtimestamp(stamp, dt.timezone.utc).strftime("%Y-%m-%d")


def collect(now):
    """Fetch everything at once and merge it with the last three archived days."""
    stories, videos, problems = {}, {}, []
    for back in range(4):
        saved = f.read_json(f.ARCHIVE / (day_of(now - back * 24 * HOUR) + ".json"), {})
        stories.update((s["id"], upgrade(s)) for s in saved.get("items", []))
        videos.update((v["id"], v) for v in saved.get("videos", []))
    sources, channels = f.load_sources(), f.load_channels()
    symbols = [m[0] for m in f.MARKETS]
    extra = [(s, s, "Other") for c in f.load_countries() for s in c["symbols"]]
    wanted = {m[0]: m for m in extra + f.MARKETS}
    with cf.ThreadPoolExecutor(24) as pool:
        prices = pool.map(f.fetch_market, wanted.values())
        hazards = [(job.__name__, pool.submit(job, now))
                   for job in (f.fetch_quakes, f.fetch_gdacs, f.fetch_volcanoes)]
        clips = [pool.submit(f.fetch_channel, c, now) for c in channels]
        for feed, found, error in pool.map(lambda s: f.fetch_feed(s, now), sources):
            if error:
                problems.append({"source": feed["source"], "country": feed["country"],
                                 "section": feed["section"], "error": error})
            for story in found:
                old = stories.get(story["id"])
                if old:
                    story["published"] = old["published"]
                    if PRIORITY.index(old["section"]) < PRIORITY.index(story["section"]):
                        story["section"], story["country"] = old["section"], old["country"]
                stories[story["id"]] = story
        for job in clips:
            feed, found, error = job.result()
            if error:
                problems.append({"source": feed["source"] + " video", "country": feed["country"],
                                 "section": "clips", "error": error})
            for video in found:
                videos[video["id"]] = video
        alerts = []
        for name, job in hazards:
            try:
                alerts += job.result()
            except Exception as err:
                problems.append({"source": name, "country": "XX", "section": "hazards",
                                 "error": str(err)[:120]})
        last = {m["symbol"]: m for m in f.read_json(f.DATA / "prices.json", {}).get("markets", [])}
        quotes = [q or last.get(s) for q, s in zip(prices, wanted)]
    quotes = [q for q in quotes if q]
    for p in problems:
        print("  problem", p["country"], p["section"], p["source"], p["error"])
    names = {"^NSEBANK": "Bank Nifty", "^TNX": "US 10-year yield", "^FTMC": "FTSE 250",
             "DFMGI.AE": "Dubai DFM", "^GSPTSE": "TSX", "^AXJO": "ASX 200", "^STI": "Straits Times",
             "^FCHI": "CAC 40", "^ISEQ": "ISEQ", "^KS11": "KOSPI", "^KLSE": "KLCI",
             "PSEI.PS": "PSEi", "^TASI.SR": "Tadawul", "^J203.JO": "JSE All Share",
             "^BVSP": "Bovespa", "^NZ50": "NZX 50", "CL=F": "WTI crude"}
    for q in quotes:
        if q["name"] == q["symbol"]:
            q["name"] = names.get(q["symbol"]) or re.sub(
                r"^(\w{3})(\w{3})?=X$", lambda m: m[1] + "/" + m[2] if m[2] else "USD/" + m[1],
                q["symbol"])
    counts = {"feeds": len(sources), "channels": len(channels)}
    return stories, videos, problems, quotes, symbols, alerts, counts


def slim(story):
    """Drop empty fields before a story goes to the website."""
    return {k: v for k, v in story.items() if v not in (None, "", [], False)}


def spread(stories, count, per_source):
    """Newest first, without letting one outlet fill the list."""
    tally, picked = Counter(), []
    for story in stories:
        if tally[story["source"]] < per_source:
            tally[story["source"]] += 1
            picked.append(story)
            if len(picked) == count:
                break
    return picked


def best_at_home(pool, clear):
    """For each country, the clearest report from one of its own outlets."""
    best = {}
    for i, value in clear.items():
        code = pool[i]["country"]
        if code not in best or value > clear[best[code]]:
            best[code] = i
    top = max(clear.values())
    return {c: slim(pool[i]) for c, i in best.items() if clear[i] > top - 0.25}


def for_country(topic, code):
    """The same event, led by a local outlet when it has a clear report."""
    first = topic["best"].get(code) or topic["best"].get("XX")
    stories = topic["stories"]
    if first:
        stories = [first] + [s for s in stories if s["id"] != first["id"]]
    made = {k: v for k, v in topic.items() if k not in ("near", "best")}
    return dict(made, stories=stories[:16], local=topic["near"].get(code, 0) > 0.4)


def find_topics(stories, videos, countries, now):
    """Events ranked by how many separate outlets report them."""
    pool = stories + [dict(v, video=True) for v in videos]
    key_to_code = {c["key"]: c["code"] for c in countries}
    found = []
    for numbers, centre in topics.group(pool):
        texts = [i for i in numbers if not pool[i].get("video")]
        outlets = {pool[i]["source"] for i in numbers}
        if not texts or len(outlets) < 2:
            continue
        clear = {i: topics.clarity(pool[i], centre[i], now) for i in texts}
        head = max(texts, key=clear.get)
        stamps = sorted((pool[i]["published"] for i in numbers), reverse=True)
        fresh = stamps[min(2, len(stamps) - 1)]   # one late straggler does not count
        section = Counter(pool[i]["section"] for i in texts).most_common(1)[0][0]
        score = (len(outlets) ** 1.3 * (1 + math.log(len(numbers)) / 4)
                 * math.exp(-(now - fresh) / HOUR / 16) * WEIGHT.get(section, 1))
        share = Counter(pool[i]["country"] for i in numbers)
        near = {c: n / len(numbers) for c, n in share.items() if c != "XX"}
        for i in numbers:
            for place in topics.places(set(topics.tokens(pool[i]["title"]))):
                code = key_to_code.get(place)
                if code:
                    near[code] = near.get(code, 0) + 1 / len(numbers)
        order, seen = [], set()
        for i in sorted(texts, key=lambda i: (i != head, -clear[i])):
            if pool[i]["source"] not in seen or len(texts) < 6:
                seen.add(pool[i]["source"])
                order.append(slim(pool[i]))
        rest = [slim(pool[i]) for i in sorted(texts, key=lambda i: -pool[i]["published"])
                if pool[i]["id"] not in {s["id"] for s in order}]
        found.append({
            "score": round(score, 2), "section": section, "outlets": len(outlets),
            "reports": len(numbers), "stories": (order + rest)[:16],
            "best": best_at_home(pool, clear),
            "videos": [slim(v) for v in spread(sorted(
                (pool[i] for i in numbers if pool[i].get("video")),
                key=lambda v: (bool(v.get("short")), -v.get("views", 0))), 8, 2)],
            "near": {c: round(min(1, v), 2) for c, v in near.items()}})
    return sorted(found, key=lambda t: -t["score"])


def edition(country, all_topics, stories, gov, hindi, videos):
    """One country's paper. Code XX is the international edition."""
    code = country["code"]
    home = code == "XX"
    mine = [s for s in stories if s["country"] == code]

    def local(topic):
        # Business at home first, then home news, then the biggest world news.
        return topic["score"] * (1 if home else 0.1 + 3 * topic["near"].get(code, 0))

    top = sorted(all_topics, key=local, reverse=True)[:24]
    used = {s["id"] for t in top for s in t["stories"]}

    def lane(*sections, count=60, per_source=12, skip=True):
        return [slim(s) for s in spread(
            [s for s in mine if s["section"] in sections and not (skip and s["id"] in used)],
            count, per_source)]

    return {
        "code": code, "name": country["name"], "symbols": country.get("symbols", []),
        "top": [for_country(t, code) for t in top],
        "national": lane("world" if home else "national", count=80),
        "business": lane("business", "jobs", "markets", count=120, per_source=18, skip=False),
        "sport": lane("sport", count=20), "people": lane("people", count=20),
        "science": lane("science", count=20),
        "gov": [slim(s) for s in spread([s for s in gov if home or s["country"] == code], 60, 20)],
        "hindi": [slim(s) for s in hindi[:40]] if code == "IN" else [],
        "clips": [slim(v) for v in spread([v for v in videos if v["country"] == code
                                           and not v.get("lang")
                                           and v["section"] != "gov"], 90, 10)
                  + spread([v for v in videos if v["country"] == code
                            and v["section"] == "gov"], 16, 8)],
    }


def save_archive(stories, videos, quotes, now):
    days = defaultdict(lambda: ([], []))
    for story in stories.values():
        if now - story["published"] < 3 * 24 * HOUR:
            days[day_of(story["published"])][0].append(story)
    for video in videos.values():
        if now - video["published"] < 3 * 24 * HOUR:
            days[day_of(video["published"])][1].append(video)
    by_age = lambda s: (s["published"], s["id"])
    for day, (items, clips) in days.items():
        path = f.ARCHIVE / (day + ".json")
        kept = f.read_json(path, {"date": day, "markets": [], "hazards": []})
        merged = {s["id"]: s for s in kept.get("items", [])}
        merged.update((s["id"], slim(s)) for s in items)
        shown = {v["id"]: v for v in kept.get("videos", [])}
        shown.update((v["id"], slim(v)) for v in clips)
        if day == day_of(now):
            kept["markets"] = [{k: v for k, v in q.items() if k != "history"} for q in quotes]
        kept["items"] = sorted(merged.values(), key=by_age)
        kept["videos"] = sorted(shown.values(), key=by_age)
        f.write_json(path, kept)
    # After four days a story keeps its headline, source and link; this saves space.
    old = f.ARCHIVE / (day_of(now - 4 * 24 * HOUR) + ".json")
    saved = f.read_json(old, None)
    if saved and not saved.get("trimmed"):
        for story in saved["items"]:
            story.pop("image", None)
            story.pop("summary", None)
        for video in saved.get("videos", []):
            video.pop("summary", None)
        f.write_json(old, dict(trimmed=True, **saved))
    index = []
    for path in sorted(f.ARCHIVE.glob("20*.json"), reverse=True):
        saved = f.read_json(path, {})
        index.append({"date": path.stem, "stories": len(saved.get("items", [])),
                      "clips": len(saved.get("videos", []))})
    f.write_json(f.ARCHIVE / "index.json", {"days": index})
    return index


def main():
    now = int(time.time())
    stories, videos, problems, quotes, board, alerts, counts = collect(now)
    for story in stories.values():
        text = story["title"] + " " + (story.get("summary") or "")
        if story["section"] in ("business", "markets", "jobs", "national", "world"):
            story["beats"] = [b for b, rule in BEATS.items() if rule.search(text)][:3]
        if story["section"] == "jobs" and "jobs" not in story["beats"]:
            story["beats"].insert(0, "jobs")
    days = save_archive(stories, videos, quotes, now)
    f.write_json(f.DATA / "prices.json", {"markets": quotes})

    newest = sorted(stories.values(), key=lambda s: (-s["published"], s["id"]))
    unique, seen = [], set()
    for story in newest:
        mark = (story["source"], story["title"].lower())
        if mark not in seen:
            seen.add(mark)
            unique.append(story)
    gov = [s for s in unique if s["section"] == "gov" and now - s["published"] < KEEP_GOV
           and not ROUTINE.search(s["title"])]
    hindi = [s for s in unique if s["section"] == "hindi" and now - s["published"] < RECENT]
    news = [s for s in unique if s["section"] not in ("gov", "hindi")
            and now - s["published"] < RECENT]
    clips = sorted((v for v in videos.values() if now - v["published"] < 3 * 24 * HOUR),
                   key=lambda v: -v["published"])
    english = [v for v in clips if not v.get("lang") and v["section"] != "hindi"
               and now - v["published"] < RECENT]
    countries = f.load_countries()
    events = find_topics(news, english, countries, now)

    shutil.rmtree(LIVE, ignore_errors=True)
    everywhere = [{"code": "XX", "name": "International", "symbols": board[:10]}] + countries
    summary = []
    for country in everywhere:
        made = edition(country, events, news, gov, hindi, clips)
        f.write_json(LIVE / ("edition-%s.json" % country["code"]), made)
        own = [t for t in events if t["near"].get(country["code"], 0) > 0.45] or events
        first = for_country(own[0], country["code"])["stories"][0] if own else None
        mine = [s for s in news + gov if s["country"] == country["code"]]
        summary.append(dict(
            {k: v for k, v in country.items() if k != "symbols"}, lead=first,
            stories=len(mine), clips=sum(v["country"] == country["code"] for v in clips),
            sources=sorted({s["source"] for s in mine})))
    for name, sections in {
            "world": ("world", "national"), "business": ("business", "jobs", "markets"),
            "science": ("science",), "people": ("people",), "sport": ("sport",)}.items():
        f.write_json(LIVE / ("section-%s.json" % name), {
            "top": [for_country(t, "XX") for t in events if t["section"] in sections][:16],
            "items": [slim(s) for s in spread(
                [s for s in news if s["section"] in sections], 260, 24)]})
    f.write_json(LIVE / "section-nature.json", {
        "top": [for_country(t, "XX") for t in events if t["section"] == "nature"
                or any("disaster" in s.get("tags", []) for s in t["stories"][:1])][:16],
        "items": [slim(s) for s in news if s["section"] == "nature"
                  or "disaster" in s.get("tags", [])][:200]})
    # Tie every clip to the written story it belongs to.
    about = {v["id"]: t for t in reversed(events) for v in t["videos"]}
    for clip in clips:
        topic = about.get(clip["id"])
        if topic:
            first = for_country(topic, clip["country"])["stories"][0]
            clip["about"] = {k: first.get(k) for k in ("id", "title", "summary", "source", "url")}
            clip["about"]["outlets"] = topic["outlets"]
    streams = f.load_live()
    for country in everywhere:
        code = country["code"]
        mine = [v for v in clips if v["country"] == code]
        pick = spread([v for v in mine if not v.get("lang")], 420, 24)
        pick += spread([v for v in mine if v.get("lang")], 420, 12)
        f.write_json(LIVE / ("clips-%s.json" % code), {
            "clips": [slim(v) for v in pick],
            "live": [slim(v) for v in streams if v["country"] == code]})
    f.write_json(LIVE / "clips.json", {
        "clips": [slim(v) for v in spread([v for v in clips if not v.get("lang")], 600, 8)],
        "live": [slim(v) for v in streams if v["here"]]})
    f.write_json(LIVE / "search.json", {"rows": [
        [s["title"], s["source"], s["url"], s["published"], s["country"], s["section"],
         f.clean(s.get("summary") or "", 130)] for s in unique] + [
        [v["title"], v["source"], v["id"], v["published"], v["country"], "clip", ""]
        for v in clips]})
    f.write_json(LIVE / "meta.json", {
        "generated": now, "stories": len(news) + len(gov), "clip_count": len(clips),
        "counts": counts, "board": board, "days": days[:400], "countries": summary,
        "problems": problems, "markets": quotes, "hazards": sorted(
            alerts, key=lambda h: ({"red": 0, "orange": 1}.get(h["level"], 2), -h["time"]))})

    bad = sum(p["section"] not in ("clips", "hazards") for p in problems)
    print("\n%d stories, %d gov, %d clips, %d events, %d prices, %d/%d feeds ok" % (
        len(news), len(gov), len(clips), len(events), len(quotes),
        counts["feeds"] - bad, counts["feeds"]))
    for topic in events[:12]:
        print("  %2d outlets %3d reports  %s" % (
            topic["outlets"], topic["reports"], topic["stories"][0]["title"][:100]))
    if bad > counts["feeds"] / 2:
        sys.exit("More than half of the feeds failed. See the list above.")


if __name__ == "__main__":
    main()
