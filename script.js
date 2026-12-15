"use strict";
// Protocol.Universe front end. Reads data/latest.json and lays out the paper.

const SECTIONS = {
  world: "World", business: "Business", markets: "Markets", people: "People",
  sport: "Sport", nature: "Nature and disasters", science: "Technology and science"
};
const SHORT = { nature: "Nature", science: "Science" };
const REGIONS = ["India", "Asia", "Middle East", "Europe", "Africa", "Americas", "Oceania"];
const main = document.getElementById("main");
const $ = id => document.getElementById(id);
let paper = null;
let byId = new Map();
let worldPath = "";

// ---------- small helpers ----------
function el(tag, props, ...kids) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key === "class") node.className = value;
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...kids.flat(3).filter(k => k !== null && k !== undefined && k !== false));
  return node;
}
function svg(tag, props, ...kids) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const key in props) node.setAttribute(key, props[key]);
  node.append(...kids);
  return node;
}
const store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private window */ }
  }
};
function safe(url) { return /^https?:\/\//.test(url || "") ? url : "#/"; }
function clock(sec) {
  return new Date(sec * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}
function fullDate(sec) {
  return new Date(sec * 1000).toLocaleString([], { dateStyle: "full", timeStyle: "short" });
}
function ago(sec) {
  const min = Math.max(0, Math.round((Date.now() / 1000 - sec) / 60));
  if (min < 60) return min < 2 ? "just now" : min + " min ago";
  if (min < 60 * 36) return Math.round(min / 60) + " hr ago";
  return new Date(sec * 1000).toLocaleDateString([], { day: "numeric", month: "short" });
}
function dayName(iso) {
  return new Date(iso + "T12:00:00Z").toLocaleDateString([], {
    weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}
async function load(path) {
  const res = await fetch(path + "?t=" + Math.floor(Date.now() / 60000));
  if (!res.ok) throw new Error(path + " returned " + res.status);
  return res.json();
}

// ---------- choosing stories ----------
function inSection(item, key) {
  if (key === "nature") return item.category === "nature" || item.tags.includes("disaster");
  return item.category === key;
}
function take(list, count, used, perSource) {
  const picked = [], tally = {};
  for (const item of list) {
    if (picked.length === count) break;
    if (used.has(item.id) || (tally[item.source] || 0) >= (perSource || 2)) continue;
    tally[item.source] = (tally[item.source] || 0) + 1;
    used.add(item.id);
    picked.push(item);
  }
  return picked;
}
// Most-covered stories first, then the newest.
function ranked(key) {
  const covered = paper.top.map(t => byId.get(t.id)).filter(i => i && inSection(i, key));
  const seen = new Set(covered.map(i => i.id));
  return covered.concat(paper.items.filter(i => inSection(i, key) && !seen.has(i.id)));
}

// ---------- clippings ----------
function clips() { return store.get("clippings", []); }
function clipButton(item) {
  const has = () => clips().some(c => c.id === item.id);
  const button = el("button", { type: "button", class: "clip", onclick() {
    const rest = clips().filter(c => c.id !== item.id);
    store.set("clippings", has() ? rest : [item, ...rest].slice(0, 300));
    paint();
    countClips();
  } });
  function paint() {
    button.textContent = has() ? "Clipped" : "Clip";
    button.setAttribute("aria-pressed", has());
    button.setAttribute("aria-label", (has() ? "Remove from clippings: " : "Save to clippings: ") + item.title);
  }
  paint();
  return button;
}
function countClips() {
  const n = clips().length;
  $("saved-count").textContent = n ? "(" + n + ")" : "";
}

// ---------- pieces of the page ----------
function photo(item, eager) {
  if (!item.image) return null;
  const img = el("img", { src: item.image, alt: "", loading: eager ? "eager" : "lazy",
    referrerpolicy: "no-referrer" });
  const link = el("a", { class: "photo", href: safe(item.url), target: "_blank",
    rel: "noopener", tabindex: "-1", "aria-hidden": "true" }, img);
  img.addEventListener("error", () => link.remove());
  return link;
}
function byline(item, outlets) {
  return el("p", { class: "byline" },
    el("b", {}, item.source), " ",
    el("time", { datetime: new Date(item.published * 1000).toISOString(),
      title: fullDate(item.published) }, ago(item.published)),
    outlets ? el("span", { class: "outlets" }, outlets + " outlets on this") : null,
    clipButton(item));
}
function story(item, opts) {
  const o = opts || {};
  return el("article", { class: "story " + (o.size || "") },
    o.image ? photo(item) : null,
    el(o.heading || "h3", {}, el("a", { href: safe(item.url), target: "_blank", rel: "noopener" }, item.title)),
    o.summary && item.summary ? el("p", { class: "summary" }, item.summary) : null,
    byline(item, o.outlets));
}
function sheetHead(key, count) {
  return el("div", { class: "sheet-head" },
    el("h2", {}, el("a", { href: "#/section/" + key }, SECTIONS[key])),
    el("a", { href: "#/section/" + key }, "Read all " + count + " stories"));
}
function sheet(key, ...content) {
  return el("section", { class: "sheet stock-" + key }, el("div", { class: "inner" }, ...content));
}

function number(value) {
  const digits = Math.abs(value) < 10 ? 4 : 2;
  return value.toLocaleString([], { minimumFractionDigits: 2, maximumFractionDigits: digits });
}
function move(m) {
  const way = m.percent > 0 ? "up" : m.percent < 0 ? "down" : "flat";
  const mark = { up: "▲ ", down: "▼ ", flat: "" }[way];
  return el("span", { class: way }, mark + Math.abs(m.percent).toFixed(2) + "%");
}
function spark(values) {
  const low = Math.min(...values), span = Math.max(...values) - low || 1;
  const points = values.map((v, i) =>
    (i / (values.length - 1) * 100).toFixed(1) + "," + (24 - (v - low) / span * 22).toFixed(1));
  return svg("svg", { viewBox: "0 0 100 26", preserveAspectRatio: "none", class: "spark", "aria-hidden": "true" },
    svg("polyline", { points: points.join(" ") }));
}
function marketTable(group, rows) {
  return el("table", { class: "prices" },
    el("caption", {}, group),
    el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "Name"),
      el("th", { scope: "col" }, "Past month"), el("th", { scope: "col" }, "Last"),
      el("th", { scope: "col" }, "Day"))),
    el("tbody", {}, rows.map(m => el("tr", { title: m.time ? "Priced " + fullDate(m.time) : null },
      el("th", { scope: "row" }, m.name), el("td", {}, spark(m.history)),
      el("td", {}, number(m.price)), el("td", {}, move(m))))));
}
function marketBoard() {
  const groups = {};
  paper.markets.forEach(m => (groups[m.group] = groups[m.group] || []).push(m));
  if (!paper.markets.length) return el("p", { class: "note" }, "Prices did not arrive for this edition.");
  const rest = Object.keys(groups).filter(g => g !== "Indices");
  return el("div", { class: "board" },
    marketTable("Stock indices", groups.Indices || []),
    el("div", {}, rest.map(g => marketTable(g, groups[g]))));
}

function hazardName(h) {
  return h.kind === "Earthquake" ? "Magnitude " + h.magnitude + ", " + h.title : h.title;
}
function hazardMap() {
  const map = svg("svg", { viewBox: "0 5 360 147", class: "map", role: "img",
    "aria-label": "World map of earthquakes and disaster alerts" },
    svg("path", { d: worldPath, class: "land" }));
  [...paper.hazards].reverse().forEach(h => {
    const quake = h.kind === "Earthquake";
    const strong = h.level === "red" || h.level === "orange";
    const size = quake ? Math.max(1.6, (h.magnitude - 3.2) * 1.5) : strong ? 2.8 : 0.9;
    const mark = svg("a", { href: safe(h.url), target: "_blank", rel: "noopener" },
      svg("circle", { cx: h.lon + 180, cy: 90 - h.lat, r: size,
        class: quake ? "quake" : strong ? "alert" : "minor" }));
    mark.firstChild.append(svg("title", {}));
    mark.querySelector("title").textContent = hazardName(h) + " (" + h.source + ")";
    map.append(mark);
  });
  return el("figure", { class: "mapbox" }, map, el("figcaption", {},
    el("span", { class: "key quake" }), "Earthquake, 4.5 and above, last 48 hours ",
    el("span", { class: "key alert" }), "Orange or red disaster alert ",
    el("span", { class: "key minor" }), "Minor fire, storm or volcano alert"));
}
// Most severe first: magnitude for quakes, alert colour for everything else.
function severity(h) {
  if (h.magnitude) return h.magnitude;
  const level = { red: 8, orange: 6.2 }[h.level] || 4.7;
  return h.kind === "Drought" ? level - 1 : level;
}
function hazardList(limit) {
  const list = paper.hazards.filter(h => h.kind !== "Wildfire" || severity(h) > 5)
    .sort((a, b) => severity(b) - severity(a)).slice(0, limit);
  if (!list.length) return el("p", {}, "No major alerts right now.");
  return el("ul", { class: "hazards" }, list.map(h => el("li", {},
    el("a", { href: safe(h.url), target: "_blank", rel: "noopener" }, hazardName(h)),
    el("span", {}, h.source + (Date.now() / 1000 - h.time > 172800 ? ", since " : ", ") + ago(h.time)))));
}

// ---------- pages ----------
function frontPage() {
  const used = new Set();
  const tops = paper.top.filter(t => byId.has(t.id));
  const splash = tops[0] || { id: paper.items[0].id, outlets: 0, related: [] };
  const lead = byId.get(splash.id);
  used.add(lead.id);
  splash.related.forEach(id => used.add(id));
  const others = [];
  const named = new Set([lead.source]);
  splash.related.map(id => byId.get(id)).forEach(i => {
    if (i && !named.has(i.source)) { named.add(i.source); others.push(i); }
  });
  const width = lead.title.length < 50 ? "short" : lead.title.length < 80 ? "mid" : "long";
  const hot = tops.slice(1, 9);
  const seconds = hot.filter(t => byId.get(t.id).image).slice(0, 2);
  hot.forEach(t => { used.add(t.id); t.related.forEach(id => used.add(id)); });

  const splashBox = el("section", { class: "splash " + width, "aria-label": "Lead story" },
    el("h1", {}, el("a", { href: safe(lead.url), target: "_blank", rel: "noopener" }, lead.title)),
    el("div", { class: "fold" },
      el("div", { class: "lead" }, photo(lead, true),
        el("p", { class: "summary" }, lead.summary),
        byline(lead, splash.outlets),
        others.length ? el("div", { class: "also" }, el("h2", {}, "How others report it"),
          el("ul", {}, others.slice(0, 5).map(i => el("li", {}, el("b", {}, i.source), " ",
            el("a", { href: safe(i.url), target: "_blank", rel: "noopener" }, i.title))))) : null),
      el("div", { class: "seconds" }, seconds.map(t =>
        story(byId.get(t.id), { image: true, summary: true, outlets: t.outlets, size: "medium" }))),
      el("div", { class: "hot" }, el("h2", {}, "Hot topics"),
        el("p", {}, "Ranked by how many outlets are covering them"),
        el("ol", {}, hot.filter(t => !seconds.includes(t)).map(t => el("li", {},
          story(byId.get(t.id), { outlets: t.outlets, size: "small" })))))));

  const pages = [el("div", { class: "inner" }, splashBox)];
  for (const key of Object.keys(SECTIONS)) {
    const list = ranked(key);
    if (!list.length) continue;
    const head = sheetHead(key, list.length);
    if (key === "world") {
      const regions = REGIONS.map(region => [region,
        take(list.filter(i => i.region === region), 3, used)]).filter(r => r[1].length);
      pages.push(sheet(key, head, el("div", { class: "regions" }, regions.map(([region, items]) =>
        el("div", {}, el("h3", { class: "region" }, region),
          items.map((item, n) => story(item, { image: n === 0, heading: "h4", size: n ? "small" : "" })))))));
      continue;
    }
    const withPhoto = list.filter(i => i.image);
    const big = take(withPhoto.length ? withPhoto : list, 1, used)[0];
    if (!big) continue;
    const mid = take(list.filter(i => i.image), 2, used, 1);
    const small = take(list, key === "markets" || key === "nature" ? 4 : 6, used);
    const spread = el("div", { class: "spread" },
      story(big, { image: true, summary: true, size: "large" }),
      el("div", {}, mid.map(i => story(i, { image: true }))),
      el("div", {}, small.map(i => story(i, { size: "small" }))));
    const extra = key === "markets" ? marketBoard()
      : key === "nature" ? el("div", { class: "earth" }, hazardMap(), hazardList(8))
      : key === "people" ? disputes(used) : null;
    pages.push(sheet(key, head, key === "markets" || key === "nature" ? [extra, spread] : [spread, extra]));
  }
  main.replaceChildren(...pages);
  document.title = "Protocol.Universe, the last 24 hours of world news";
}
function disputes(used) {
  const list = take(paper.items.filter(i => i.tags.includes("controversy")), 4, used);
  if (!list.length) return null;
  return el("div", { class: "disputes" }, el("h3", {}, "Controversies"),
    el("div", {}, list.map(i => story(i, { heading: "h4", size: "small" }))));
}

function listing(box, items, emptyText) {
  let shown = 0;
  const grid = el("div", { class: "listing" });
  const more = el("button", { type: "button", class: "more", onclick: grow }, "Show more stories");
  function grow() {
    items.slice(shown, shown + 36).forEach(i => grid.append(story(i, { image: true, summary: true })));
    shown += 36;
    more.hidden = shown >= items.length;
  }
  grow();
  box.replaceChildren(items.length ? grid : el("p", { class: "note" }, emptyText), more);
}
function sectionPage(key) {
  const all = ranked(key);
  const box = el("div");
  const present = REGIONS.filter(r => all.some(i => i.region === r));
  let region = "", only = false;
  const draw = () => listing(box, all.filter(i => (!region || i.region === region) &&
    (!only || i.tags.includes("controversy"))),
    "No stories match. Choose another region to see more.");
  const controls = el("div", { class: "controls" },
    el("label", {}, "Region ", el("select", { onchange(e) { region = e.target.value; draw(); } },
      el("option", { value: "" }, "Everywhere"), present.map(r => el("option", { value: r }, r)))),
    key === "people" ? el("label", {}, el("input", { type: "checkbox",
      onchange(e) { only = e.target.checked; draw(); } }), " Controversies only") : null);
  draw();
  main.replaceChildren(sheet(key, el("div", { class: "sheet-head" }, el("h1", {}, SECTIONS[key]),
    el("span", {}, all.length + " stories in the last 24 hours")),
    key === "markets" ? marketBoard() : null,
    key === "nature" ? el("div", { class: "earth" }, hazardMap(), hazardList(12)) : null,
    controls, box));
  document.title = SECTIONS[key] + " | Protocol.Universe";
}
function plainPage(title, note, items, emptyText, extra) {
  const box = el("div");
  listing(box, items, emptyText);
  main.replaceChildren(el("section", { class: "sheet" }, el("div", { class: "inner" },
    el("div", { class: "sheet-head" }, el("h1", {}, title), el("span", {}, note)), extra, box)));
  document.title = title + " | Protocol.Universe";
}
function matches(items, query) {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter(i => {
    const text = (i.title + " " + i.summary + " " + i.source + " " + i.region).toLowerCase();
    return terms.every(t => text.includes(t));
  });
}
async function archivePage(day) {
  const index = await load("data/archive/index.json");
  const links = el("ul", { class: "issues" }, index.days.map(d => el("li", {},
    el("a", { href: "#/archive/" + d.date, "aria-current": d.date === day ? "page" : null },
      dayName(d.date)), " ", el("span", {}, d.stories + " stories"))));
  if (!index.days.some(d => d.date === day)) {
    main.replaceChildren(el("section", { class: "sheet" }, el("div", { class: "inner" },
      el("div", { class: "sheet-head" }, el("h1", {}, "Back issues"),
        el("span", {}, "Every headline we have collected, by day")), links)));
    return;
  }
  const issue = await load("data/archive/" + day + ".json");
  const items = issue.items.slice().reverse();
  const find = el("input", { type: "search", placeholder: "Search this day", "aria-label": "Search this day" });
  const back = el("a", { href: "#/archive" }, "All back issues");
  plainPage(dayName(day), items.length + " stories, dated in UTC", items, "No stories were stored that day.",
    el("div", { class: "controls" }, back, find));
  const box = main.querySelector(".inner").lastElementChild;
  find.addEventListener("input", () =>
    listing(box, matches(items, find.value), "Nothing that day matches. Try fewer words."));
}

// ---------- masthead and routing ----------
function masthead() {
  $("today").textContent = new Date().toLocaleDateString([], {
    weekday: "long", day: "numeric", month: "long", year: "numeric" });
  $("updated").textContent = "Edition of " + clock(paper.generated) + ", " + paper.items.length + " stories";
  const pick = ["^NSEI", "^GSPC", "BTC-USD"].map(s => paper.markets.find(m => m.symbol === s)).filter(Boolean);
  $("ear-left").replaceChildren(...pick.map(m =>
    el("a", { href: "#/section/markets" }, el("b", {}, m.name), " ", move(m))));
  const quake = paper.hazards.filter(h => h.magnitude).sort((a, b) => b.magnitude - a.magnitude)[0];
  $("ear-right").replaceChildren(quake
    ? el("a", { href: "#/section/nature" }, el("b", {}, "Strongest quake in 48 hours"), " ", hazardName(quake))
    : el("span", {}, "No earthquakes above 4.5 in 48 hours"));
  const down = paper.problems.map(p => p.source);
  $("health").textContent = paper.feeds_ok + " of " + paper.feeds_total + " feeds reported for this edition" +
    (down.length ? ". Missing: " + [...new Set(down)].join(", ") + "." : ".");
  if (Date.now() / 1000 - paper.generated > 4 * 3600)
    $("updated").textContent = "Last updated " + fullDate(paper.generated);
}
function route() {
  if (!paper) return;
  const [, page, value] = location.hash.split("/");
  const arg = decodeURIComponent(value || "");
  document.querySelectorAll("#nav a").forEach(a =>
    a.toggleAttribute("aria-current", a.getAttribute("href") === (location.hash || "#/")));
  if (page === "section" && SECTIONS[arg]) sectionPage(arg);
  else if (page === "archive") archivePage(arg).catch(failed);
  else if (page === "saved") plainPage("Clippings", "Kept in this browser only", clips(),
    "No clippings yet. Choose Clip under any story to keep it here.");
  else if (page === "search" && arg) {
    const found = matches(paper.items, arg);
    plainPage("Results for " + arg, found.length + " stories", found,
      "Nothing in the last 24 hours matches. Try fewer words, or look in Back issues.");
  } else frontPage();
}
function failed(err) {
  console.error(err);
  main.replaceChildren(el("p", { class: "note" },
    "The news file did not load. Check your connection, then reload the page."));
}
function use(data) {
  paper = data;
  byId = new Map(data.items.map(i => [i.id, i]));
  masthead();
  route();
}

$("nav").append(el("a", { href: "#/" }, "Front page"),
  ...Object.keys(SECTIONS).map(k => el("a", { href: "#/section/" + k }, SHORT[k] || SECTIONS[k])));
$("search").addEventListener("submit", e => {
  e.preventDefault();
  const q = new FormData(e.target).get("q").trim();
  location.hash = q ? "#/search/" + encodeURIComponent(q) : "#/";
});
function setTheme(night) {
  document.documentElement.dataset.theme = night ? "night" : "day";
  $("theme").textContent = night ? "Day edition" : "Night edition";
}
setTheme(store.get("night", false));
$("theme").addEventListener("click", () => {
  const night = document.documentElement.dataset.theme !== "night";
  setTheme(night);
  store.set("night", night);
});
addEventListener("hashchange", () => { route(); scrollTo(0, 0); });
countClips();

let waiting = null;
$("fresh").addEventListener("click", () => {
  $("fresh").hidden = true;
  use(waiting);
  scrollTo(0, 0);
});
setInterval(async () => {
  try {
    const data = await load("data/latest.json");
    if (paper && data.generated > paper.generated) { waiting = data; $("fresh").hidden = false; }
  } catch { /* offline: keep the current edition */ }
}, 10 * 60 * 1000);

Promise.all([load("data/latest.json"),
  fetch("assets/world-path.txt").then(r => r.ok ? r.text() : "").catch(() => "")])
  .then(([data, path]) => { worldPath = path; use(data); }).catch(failed);
