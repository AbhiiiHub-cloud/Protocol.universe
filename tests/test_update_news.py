"""Run:  python3 -m unittest discover tests"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import update_news as un

NOW = un.when("Tue, 15 Dec 2026 12:00:00 GMT")
FEED = {"source": "Test", "category": "world", "region": "Global", "url": ""}
RSS = b"""<rss xmlns:media="http://search.yahoo.com/mrss/"><channel><item>
<title>Flood hits city &amp;amp; port</title><media:title>Wrong title</media:title>
<link>https://example.com/a?utm_source=x&amp;id=7</link>
<description>&lt;p&gt;Rain &lt;b&gt;fell&lt;/b&gt;.&lt;/p&gt;</description>
<pubDate>Tue, 15 Dec 2026 10:00:00 GMT</pubDate>
<media:thumbnail url="https://example.com/s.jpg" width="100"/>
<media:content url="https://example.com/l.jpg" width="900"/></item>
<item><title>Bad link</title><link>javascript:alert(1)</link>
<pubDate>Tue, 15 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>"""
ATOM = b"""<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Hello</title>
<link rel="alternate" href="https://example.com/b"/>
<updated>2026-12-15T09:00:00Z</updated></entry></feed>"""


def story(n, title, source):
    return {"id": str(n), "title": title, "source": source,
            "published": NOW - n, "image": None}


class Collector(unittest.TestCase):
    def test_rss(self):
        found = un.parse_feed(RSS, FEED, NOW)
        self.assertEqual(len(found), 1)  # unsafe link dropped
        self.assertEqual(found[0]["title"], "Flood hits city & port")
        self.assertEqual(found[0]["url"], "https://example.com/a?id=7")
        self.assertEqual(found[0]["summary"], "Rain fell.")
        self.assertEqual(found[0]["image"], "https://example.com/l.jpg")
        self.assertEqual(found[0]["tags"], ["disaster"])

    def test_atom(self):
        found = un.parse_feed(ATOM, FEED, NOW)
        self.assertEqual(found[0]["published"], NOW - 3 * 3600)

    def test_india_time(self):
        self.assertEqual(un.when("Tue, 15 Dec 2026 17:30:00 IST"), NOW)
        self.assertEqual(un.when("Tue, 15 Dec 2026 17:30:00 +0530"), NOW)
        self.assertIsNone(un.when("soon"))

    def test_grouping_needs_the_same_event(self):
        top = un.rank([
            story(1, "Russia and Ukraine begin largest prisoner exchange", "A"),
            story(2, "Ukraine, Russia start prisoner exchange", "B"),
            story(3, "India, EU to sign trade deal in Brussels", "A"),
            story(4, "Trump and Vietnam leader sign trade deal", "B"),
            story(5, "Cup final goes to penalties after late equaliser", "C")], NOW)
        self.assertEqual([t["outlets"] for t in top], [2])
        self.assertEqual({top[0]["id"], *top[0]["related"]}, {"1", "2"})

    def test_every_source_line_is_valid(self):
        sections = {"world", "business", "markets", "people", "sport",
                    "nature", "science"}
        for feed in un.load_sources():
            self.assertIn(feed["category"], sections)
            self.assertTrue(feed["url"].startswith("https://"), feed["url"])


if __name__ == "__main__":
    unittest.main()
