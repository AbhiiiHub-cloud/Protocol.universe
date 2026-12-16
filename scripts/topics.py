"""Group stories about one event, even when every outlet words it differently."""
import math
import re
from collections import Counter, defaultdict

# Different spellings of one thing. script.js has a short version for search.
PHRASES = [
    (r"\bu\.s\.a?\.?|\bunited states\b|\bwashington\b|\bwhite house\b", " us "),
    (r"\bU\.?S\.?A?\b", " us "),
    (r"\bu\.k\.|\bunited kingdom\b|\bgreat britain\b|\bdowning street\b", " uk "),
    (r"\be\.u\.|\beuropean union\b|\bbrussels\b", " eu "),
    (r"\bfree trade agreement\b|\bfta\b", " trade deal "),
    (r"(?:us|rs|s|a|c)?[$₹€£]\s?(\d)", r" \1"),
    (r"\b(\d+(?:\.\d+)?)[\s-]*(?:billion|bn|b)\b", r" \1bn "),
    (r"\b(\d+(?:\.\d+)?)[\s-]*(?:trillion|tn)\b", r" \1tn "),
    (r"\b(\d+(?:\.\d+)?)[\s-]*(?:million|mn|m)\b", r" \1mn "),
    (r"\bprime minister\b", " pm "),
    (r"\bartificial intelligence\b", " ai "),
    (r"\bsupreme court\b", " supremecourt "),
    (r"\bhong kong\b", " hongkong "),
    (r"\bsouth korea(n)?\b|\bs\. korea\b", " southkorea "),
    (r"\bnorth korea(n)?\b|\bn\. korea\b", " northkorea "),
    (r"\bsouth africa(n)?\b", " southafrica "),
    (r"\bnew zealand(er)?\b", " newzealand "),
    (r"\bsaudi( arabia)?\b", " saudi "),
]
PHRASES = [(re.compile(p, 0 if p == r"\bU\.?S\.?A?\b" else re.I), r) for p, r in PHRASES]
WORDS = {
    "american": "us", "america": "us", "britain": "uk", "british": "uk", "indian": "india",
    "chinese": "china", "beijing": "china", "russian": "russia", "moscow": "russia",
    "kremlin": "russia", "ukrainian": "ukraine", "kyiv": "ukraine", "european": "eu",
    "europe": "eu", "pakistani": "pakistan", "israeli": "israel", "iranian": "iran",
    "japanese": "japan", "german": "germany", "french": "france", "canadian": "canada",
    "australian": "australia", "brazilian": "brazil", "nigerian": "nigeria",
    "kenyan": "kenya", "pact": "deal", "agreement": "deal", "accord": "deal",
    "treaty": "deal", "inks": "sign", "signs": "sign", "signed": "sign",
    "signing": "sign", "seals": "sign", "dies": "death", "died": "death",
    "dead": "death", "killed": "death", "kills": "death", "shares": "stock",
    "share": "stock", "stocks": "stock", "layoffs": "job", "layoff": "job",
    "jobs": "job", "hiring": "job", "quake": "earthquake", "narendra": "modi",
    "dollars": "dollar", "tariffs": "tariff",
}
STOP = set("""a an and are as at after be been by but can could for from has have he her
his how in into is it its more new not of off on or our out over say says said she that the
their them they this to up was we were what when where who why will with would you your amid
about against before first last live latest news update updates watch video year years day
days week man woman people today tomorrow explained here key all no than may now just per via
one two three also some set get gets make makes take takes back down top big amp vs
highlights full check details know i my me do does did so if rs pm president minister
government year-old""".split())
PLACES = set("""us uk eu india china russia ukraine pakistan israel iran japan germany france
canada australia brazil nigeria kenya southkorea northkorea southafrica newzealand saudi
hongkong taiwan singapore malaysia philippines bangladesh uae qatar turkey egypt vietnam
indonesia mexico argentina gaza lebanon syria iraq afghanistan srilanka nepal myanmar
thailand ireland italy spain poland belgium venezuela morocco sudan ethiopia ghana
switzerland oman""".split())
LEADERS = {"modi": "india", "trump": "us", "putin": "russia", "zelensky": "ukraine",
           "zelenskyy": "ukraine", "xi": "china", "carney": "canada", "macron": "france",
           "netanyahu": "israel", "takaichi": "japan", "jaishankar": "india",
           "goyal": "india", "greer": "us", "lutnick": "us", "rubio": "us",
           "merz": "germany", "leyen": "eu", "albanese": "australia", "lula": "brazil",
           "burnham": "uk"}
THEMES = [(name, re.compile(rule)) for name, rule in [
    ("war", r"prisoner|ceasefire|truce|missile|drone|troops|airstrike|invasion|\bwar\b|"
            r"peace|shelling"),
    ("trade", r"\btrade\b|tariff|\bdeal\b|\bexport|\bimport|"
              r"\d(bn|tn)\b.*(buy|purchase|spend)|(buy|purchase|spend).*\d(bn|tn)\b"),
    ("visa", r"visa|immigra|deport|h-?1b"),
    ("quake", r"earthquake"),
]]
# Words that often appear together without meaning the same event.
WEAK = set("""deal trade sign death job stock court police case report leader attack win wins
cup final match team star film movie show market price rise fall high low plan call war
record open start end month four five six seven eight nine ten hundred crore lakh time world
state city bank company launch talks talk meet meeting visit summit chief head party election
vote hit""".split())
SOFT = re.compile(r"^(how|why|what|who|when|where|is|are|can|will|should|opinion|watch|live|"
                  r"explained|analysis|in pics|photos|quiz|recap)\b|\?$|\blive\b|highlights|"
                  r"^['\"‘“]", re.I)
HEATED = re.compile(r"slams?|barb|attacks?\b|hits? (out|back)|mortgag|jibe|row\b|questions?\b|"
                    r"targets?\b|blasts\b|calls?\b|congress\b|bjp|opposition|expert|winners|"
                    r"to (buy|watch)|[:|]|[‘'\"][^’'\"]{12,}[’'\"]", re.I)
PLAIN = re.compile(r"\b(announces?|signs?|strikes?|agrees?|approves?|launch(es)?|begins?|"
                   r"rises?|falls?|dies|killed|wins?|beats?|arrest(s|ed)|cuts?|raises?|"
                   r"orders?|bans?|resigns?|elected)\b", re.I)


def normal(text):
    for pattern, put in PHRASES:
        text = pattern.sub(put, text)
    return text.lower()


def tokens(text):
    found = []
    text = normal(text).replace("’s", "").replace("'s", "")
    for word in re.findall(r"[a-z0-9][a-z0-9.]*", text):
        word = WORDS.get(word.strip("."), word.strip("."))
        if word in STOP or (len(word) < 2 and not word.isdigit()):
            continue
        if len(word) > 4 and word.endswith("s") and not word.endswith("ss"):
            word = word[:-1]
        found.append(WORDS.get(word, word))
    return found


def places(bag):
    return {LEADERS.get(t, t) for t in bag if t in PLACES or t in LEADERS}


def signature(title, bag):
    """Two countries plus a subject, such as (trade, india, us)."""
    where = places(bag)
    if len(where) != 2:
        return None
    text = " ".join(tokens(title))
    for name, rule in THEMES:
        if rule.search(text):
            return (name,) + tuple(sorted(where))
    return None


def group(stories):
    """Return (story numbers, closeness to the centre) for every event."""
    bags = [dict.fromkeys(tokens(s["title"]), 1.0) for s in stories]
    heads = [set(bag) for bag in bags]
    for bag, story in zip(bags, stories):
        for word in tokens(story.get("summary", ""))[:24]:
            bag.setdefault(word, 0.35)
    seen = Counter(t for bag in bags for t in bag)
    rare = {t: math.log(1 + len(stories) / n) for t, n in seen.items()}
    vectors = []
    for bag in bags:
        vec = {t: w * rare[t] for t, w in bag.items()}
        size = math.sqrt(sum(v * v for v in vec.values())) or 1
        vectors.append({t: v / size for t, v in vec.items()})
    signs = [signature(s["title"], h) for s, h in zip(stories, heads)]
    groups, index, by_sign = [], defaultdict(set), {}
    for i in sorted(range(len(stories)), key=lambda n: stories[n]["published"]):
        best, score = None, 0.0
        if signs[i] in by_sign:
            best = by_sign[signs[i]]
        else:
            near = Counter(g for word in heads[i] for g in index[word])
            here = places(heads[i])
            for g, count in near.items():
                if count < 2:
                    continue
                total = groups[g]
                strong = [t for t in heads[i] & total["heads"].keys()
                          if t not in WEAK and t not in PLACES]
                if len(strong) < 2:
                    continue
                if len(here) >= 2 and len(total["places"]) >= 2 and here != total["places"]:
                    continue
                size = math.sqrt(sum(v * v for v in total["sum"].values()))
                value = sum(v * total["sum"].get(t, 0) for t, v in vectors[i].items()) / size
                if value > score:
                    best, score = g, value
            if score < 0.30:
                best = None
        if best is None:
            groups.append({"items": [], "sum": Counter(), "heads": Counter(),
                           "places": places(heads[i])})
            best = len(groups) - 1
        total = groups[best]
        total["items"].append(i)
        total["sum"].update(vectors[i])
        total["heads"].update(heads[i])
        for word in heads[i]:
            index[word].add(best)
        if signs[i]:
            by_sign.setdefault(signs[i], best)
    merge(groups)
    result = []
    for total in groups:
        size = math.sqrt(sum(v * v for v in total["sum"].values())) or 1
        result.append((total["items"], {
            i: sum(v * total["sum"].get(t, 0) for t, v in vectors[i].items()) / size
            for i in total["items"]}))
    return result


def merge(groups):
    """Join two groups that turn out to describe the same event."""
    big = sorted((g for g in groups if len(g["items"]) > 2), key=lambda g: -len(g["items"]))
    size = {id(g): math.sqrt(sum(v * v for v in g["sum"].values())) for g in big}
    for n, one in enumerate(big):
        for two in big[n + 1:]:
            if not one["items"] or not two["items"]:
                continue
            near = sum(v * one["sum"].get(t, 0) for t, v in two["sum"].items())
            if near < 0.42 * size[id(one)] * size[id(two)]:
                continue
            common = [t for t, c in two["heads"].items() if t not in WEAK | PLACES
                      and c * 4 >= len(two["items"]) and one["heads"][t] * 4 >= len(one["items"])]
            if len(common) < 2:
                continue
            one["items"] += two["items"]
            one["sum"].update(two["sum"])
            one["heads"].update(two["heads"])
            size[id(one)] = math.sqrt(sum(v * v for v in one["sum"].values()))
            two["items"] = []
    groups[:] = [g for g in groups if g["items"]]


def clarity(story, closeness, now):
    """High for a clear, straight headline about the centre of the event."""
    title = story["title"]
    value = closeness + (0.2 if story.get("image") else 0)
    value -= 0.35 if SOFT.search(title) else 0
    value -= 0.3 if HEATED.search(title) else 0
    value += 0.25 if PLAIN.search(title) else 0
    value -= 0.2 if not 25 <= len(title) <= 120 else 0
    return value - min(0.3, (now - story["published"]) / 86400 * 0.15)
