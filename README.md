# Protocol.Universe

What moved your world in the past 24 hours. Business, government and world news by country, at https://abhiiihub-cloud.github.io/Protocol.universe/

23 country editions plus an international one. Each uses that country's own newspapers,
broadcasters, official government releases and YouTube news channels.

## How it works

1. .github/workflows/timer.yml waits 30 minutes, starts an update, then starts itself again.
   Each update (.github/workflows/update.yml) runs scripts/update_news.py.
2. The script reads every feed and channel, market prices and disaster alerts.
3. scripts/topics.py groups reports about the same event, however each outlet words it,
   and ranks events by how many separate outlets report them.
4. The stories and clips are saved in data/archive, and the site is published to GitHub Pages.

No API keys, no database and no server to run.

## Where things are

| Path | What it holds |
| --- | --- |
| config/sources.txt | News and government feeds by country. Edit to add or remove one |
| config/channels.txt | Official YouTube channels by country, with local-language ones |
| config/live.txt | Live TV channels, and whether each allows its stream on other sites |
| config/countries.json | Countries, their time zones, market symbols and place on the globe |
| data/archive/YYYY-MM-DD.json | Every story and clip of that day (UTC), kept for good |
| data/prices.json | Last known market prices |
| data/live/ | Files the website reads. Rebuilt on every run, so not saved in Git |
| scripts/feeds.py | Downloading and reading feeds, channels, prices and alerts |
| scripts/topics.py | Grouping and ranking events |
| scripts/update_news.py | Puts the editions together |
| index.html, styles.css, script.js, assets/ | The website, including search |
| globe.js | The header globe: live day and night, and a point for every country edition |
| tests/ | Checks that run before every update |

## How often it updates

Settings, Environments, news-timer, Wait timer sets the minutes between updates. Every update
also checks that the timer is running and restarts it if not. To pause updates, open Actions,
select News timer and Update the paper, and choose Disable workflow on each.

## Run it yourself

    python3 scripts/update_news.py
    python3 -m unittest discover tests
    python3 -m http.server 4173

## Good to know

- Headlines, extracts and photos belong to their publishers. The site shows a short extract,
  names the source and links to the original. Check each publisher's feed terms before adding
  advertising or charging for access.
- Clips are played by YouTube from each broadcaster's own channel. No video is downloaded.
- The gov section takes official bodies only. India's PIB website blocks automated readers,
  so its news comes from the PIB and PMO video channels.
- The site keeps 48 hours of news so that every time zone sees a full day.
- After four days an archived story keeps its headline, source and link, to save space.
- The market feed is unofficial and can be delayed or stop. If it fails, the last price stays.
- If more than half of the feeds fail, the run fails and the last good edition stays online.
