# Protocol.Universe

A newspaper that rebuilds itself every hour from the last 24 hours of world news:
world, business, markets, people, sport, nature and disasters, technology and science.

## How it works

1. GitHub Actions runs scripts/update_news.py every hour (.github/workflows/update.yml).
2. The script reads the feeds in config/sources.txt, market prices (Yahoo Finance),
   earthquakes (USGS), disaster alerts (GDACS) and volcanoes (NASA EONET).
3. It saves the edition to this repository, then publishes the site to GitHub Pages.
4. The page checks for a newer edition every 10 minutes while it is open.

No API keys, no database and no server to run.

## Where things are

| Path | What it holds |
| --- | --- |
| config/sources.txt | The feed list. Edit this to add or remove a source |
| data/latest.json | The current edition: stories, rankings, prices, hazards |
| data/archive/YYYY-MM-DD.json | Every headline collected for that day (UTC), kept for good |
| data/archive/index.json | The list of archived days |
| index.html, styles.css, script.js, assets/ | The website |
| scripts/update_news.py | The collector (Python standard library only) |
| tests/ | Checks that run before every update |

## Publish the site

Settings, Pages, Build and deployment, Source: choose **GitHub Actions**.
Then open Actions, Update the paper, Run workflow.

## Run it yourself

    python3 scripts/update_news.py
    python3 -m unittest discover tests
    python3 -m http.server 4173

## Good to know

- Headlines, extracts and photos belong to their publishers. The site shows a short
  extract, names the source and links to the original. Check each publisher's feed
  terms before adding advertising or charging for access.
- The front page ranks a story by how many separate outlets report it and how recent it is.
- The Controversies label comes from words in the headline. It is not a judgement.
- The market feed is unofficial and can be delayed or stop. If it fails, the last price stays.
- If more than half of the feeds fail, the run fails and GitHub emails the owner.
- GitHub can start scheduled runs late when it is busy.
