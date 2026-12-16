"""Run:  python3 -m unittest discover tests"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import feeds
import topics
import update_news as un

NOW = feeds.when("Tue, 15 Dec 2026 12:00:00 GMT")
FEED = {"source": "Test", "section": "world", "country": "XX", "url": ""}
RSS = b"""<rss xmlns:media="http://search.yahoo.com/mrss/"><channel><item>
<title>Flood hits city &amp;amp; port | Test News</title><media:title>Wrong title</media:title>
<link>https://example.com/a?utm_source=x&amp;id=7</link>
<description>&lt;p&gt;Rain &lt;b&gt;fell&lt;/b&gt;.&lt;/p&gt;</description>
<pubDate>Tue, 15 Dec 2026 10:00:00 GMT</pubDate>
<media:thumbnail url="https://example.com/s.jpg" width="100"/>
<media:content url="https://example.com/l.jpg" width="900"/></item>
<item><title>Bad link</title><link>javascript:alert(1)</link>
<pubDate>Tue, 15 Dec 2026 10:00:00 GMT</pubDate></item>
<item><title>City win the cup final</title><link>https://example.com/sport/cup</link>
<pubDate>Tue, 15 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>"""


def story(n, title, source=None):
    return {"id": str(n), "title": title, "source": source or "Outlet %d" % n,
            "published": NOW - n, "image": None, "summary": ""}


def events(*titles):
    made = topics.group([story(n, t) for n, t in enumerate(titles)])
    return sorted(sorted(items) for items, _ in made)


class Collector(unittest.TestCase):
    def test_rss(self):
        found = feeds.parse_feed(RSS, FEED, NOW)
        self.assertEqual(len(found), 2)  # unsafe link dropped
        self.assertEqual(found[0]["title"], "Flood hits city & port")
        self.assertEqual(found[0]["url"], "https://example.com/a?id=7")
        self.assertEqual(found[0]["summary"], "Rain fell.")
        self.assertEqual(found[0]["image"], "https://example.com/l.jpg")
        self.assertEqual(found[0]["tags"], ["disaster"])
        self.assertEqual(found[1]["section"], "sport")  # from its address

    def test_dates(self):
        self.assertEqual(feeds.when("Tue, 15 Dec 2026 17:30:00 IST"), NOW)
        self.assertEqual(feeds.when("15 Dec, 2026 +0530"), NOW - 63000)
        self.assertIsNone(feeds.when("soon"))

    def test_identity_numbers_are_removed(self):
        self.assertEqual(feeds.clean("Notice to A Person (ABCDE1234F) today"),
                         "Notice to A Person today")

    def test_one_deal_in_many_wordings(self):
        """The India-US deal was missed on 15 December 2026 because of this."""
        self.assertEqual(events(
            "India, United States announce trade deal",
            "Trump hails one of the biggest trade deals as US, India sign US$500b pact",
            "India-U.S. interim agreement: tariffs not set",
            "Modi, Trump seal trade pact at G20 summit"), [[0, 1, 2, 3]])

    def test_different_deals_stay_apart(self):
        self.assertEqual(events(
            "India, United States announce trade deal",
            "India, EU to sign trade deal in Brussels",
            "Trump and Vietnam leader sign trade deal"), [[0], [1], [2]])

    def test_settings(self):
        codes = {c["code"] for c in feeds.load_countries()} | {"XX"}
        for feed in feeds.load_sources():
            self.assertIn(feed["country"], codes)
            self.assertIn(feed["section"], un.PRIORITY)
            self.assertTrue(feed["url"].startswith("https://"), feed["url"])
        for feed in feeds.load_channels():
            self.assertIn(feed["country"], codes)
            self.assertRegex(feed["channel"], r"^UC[\w-]{22}$")
        seen = [c["channel"] for c in feeds.load_channels()]
        self.assertEqual(len(seen), len(set(seen)), "a channel is listed twice")
        for channel in feeds.load_live():
            self.assertIn(channel["country"], codes)
            self.assertRegex(channel["channel"], r"^UC[\w-]{22}$")


if __name__ == "__main__":
    unittest.main()
