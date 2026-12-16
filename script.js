"use strict";
// Protocol.Universe front end. Reads the files that scripts/update_news.py writes to data/live.

const BEATS = { trade: "Trade", jobs: "Jobs and pay", economy: "Economy", companies: "Companies",
  money: "Tax and savings", startups: "Startups", energy: "Energy" };
const NAV = [["", "Home"], ["business", "Business"], ["markets", "Markets"], ["gov", "Gov"],
  ["clips", "Clips"], ["world", "World"], ["science", "Technology"], ["sport", "Sport"],
  ["people", "People"], ["nature", "Climate and disasters"], ["countries", "Countries"]];
const TITLES = { world: "World", science: "Technology and science", sport: "Sport",
  people: "People and entertainment", nature: "Climate and disasters" };
const $ = id => document.getElementById(id);
const main = $("main");
let meta = null, visit = 0;
const cache = new Map();

// ---------- helpers ----------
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
const safe = url => /^https?:\/\//.test(url || "") ? url : "#/";
const fullDate = sec => new Date(sec * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
function ago(sec) {
  const min = Math.max(0, Math.round((Date.now() / 1000 - sec) / 60));
  if (min < 60) return min < 2 ? "just now" : min + " min ago";
  if (min < 60 * 24) return Math.round(min / 60) + " hr ago";
  return new Date(sec * 1000).toLocaleDateString([], { day: "numeric", month: "short" });
}
// The time on the wall in a country, from its first listed time zone.
function clockIn(c) {
  if (!c.zones) return "";
  const zone = c.zones[0];
  return new Date().toLocaleTimeString([], { timeZone: zone, weekday: "short", hour: "numeric", minute: "2-digit" }) +
    " in " + zone.split("/").pop().replace(/_/g, " ");
}
const dayName = iso => new Date(iso + "T12:00:00Z").toLocaleDateString([], {
  weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
async function load(path) {
  if (cache.has(path)) return cache.get(path);
  const job = fetch(path + "?t=" + (meta ? meta.generated : Math.floor(Date.now() / 60000)))
    .then(res => { if (!res.ok) throw new Error(path + " returned " + res.status); return res.json(); });
  cache.set(path, job);
  job.catch(() => cache.delete(path));
  return job;
}
const live = name => load("data/live/" + name + ".json");
const country = code => meta.countries.find(c => c.code === code) || meta.countries[0];
const home = () => country(store.get("edition", null) || guess()).code;
function guess() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const found = meta.countries.find(c => (c.zones || []).includes(zone));
  return found ? found.code : "XX";
}
function show(title, ...content) {
  main.replaceChildren(...content.flat(3).filter(Boolean));
  document.title = title ? title + " | Protocol.Universe"
    : "Protocol.Universe: what moved your world in the past 24 hours";
}

// ---------- stories ----------
const saved = () => store.get("clippings", []);
function saveButton(item) {
  const has = () => saved().some(c => c.id === item.id);
  const button = el("button", { type: "button", class: "save", onclick() {
    const rest = saved().filter(c => c.id !== item.id);
    store.set("clippings", has() ? rest : [item, ...rest].slice(0, 300));
    paint();
  } });
  function paint() {
    button.textContent = has() ? "Saved" : "Save";
    button.setAttribute("aria-pressed", has());
    button.setAttribute("aria-label", (has() ? "Remove from saved: " : "Save: ") + item.title);
  }
  paint();
  return button;
}
function photo(item, eager) {
  if (!item.image) return null;
  const img = el("img", { src: item.image, alt: "", loading: eager ? "eager" : "lazy", referrerpolicy: "no-referrer" });
  const link = el("a", { class: "photo", href: safe(item.url), target: "_blank", rel: "noopener",
    tabindex: "-1", "aria-hidden": "true" }, img);
  img.addEventListener("error", () => link.remove());
  return link;
}
function headline(item, tag) {
  return el(tag || "h3", {}, el("a", { href: safe(item.url), target: "_blank", rel: "noopener" }, item.title));
}
function byline(item, topic, code) {
  return el("p", { class: "byline" }, el("b", {}, item.source),
    el("time", { datetime: new Date(item.published * 1000).toISOString(), title: fullDate(item.published) }, ago(item.published)),
    topic && topic.outlets > 1 ? el("a", { class: "cover", href: "#/topic/" + (code || "XX") + "/" + topic.stories[0].id },
      "Full coverage, " + topic.outlets + " outlets") : null,
    saveButton(item));
}
function story(item, o = {}) {
  return el("article", { class: "story " + (o.size || "") }, o.image === false ? null : photo(item, o.eager),
    el("div", {}, headline(item, o.tag), o.summary && item.summary ? el("p", { class: "summary" }, item.summary) : null,
      byline(item, o.topic, o.code)));
}
const topicCard = (topic, code, o) => story(topic.stories[0], { topic, code, ...o });
function head(title, link, text, tag) {
  return el("div", { class: "head" }, el(tag || "h2", {}, link ? el("a", { href: link }, title) : title),
    text ? (link ? el("a", { class: "all", href: link }, text) : el("p", {}, text)) : null);
}
const block = (name, ...kids) => el("section", { class: "block " + name }, ...kids);
function listing(items, emptyText, o = {}) {
  const box = el("div"), grid = el("div", { class: "grid" });
  let shown = 0;
  const more = el("button", { type: "button", class: "more", onclick: grow }, "Show more stories");
  function grow() {
    items.slice(shown, shown + 24).forEach(i => grid.append(story(i, { summary: true, ...o })));
    shown += 24;
    more.hidden = shown >= items.length;
  }
  grow();
  box.append(items.length ? grid : el("p", { class: "note" }, emptyText), more);
  return box;
}
function chips(options, chosen, pick) {
  const row = el("div", { class: "chips", role: "group" });
  options.forEach(([value, text]) => row.append(el("button", { type: "button", "aria-pressed": String(value === chosen),
    onclick(e) {
      row.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b === e.currentTarget)));
      pick(value);
    } }, text)));
  return row;
}
function countrySelect(value, pick, any) {
  return el("select", { onchange: e => pick(e.target.value), "aria-label": "Country" },
    any ? el("option", { value: "" }, any) : null,
    meta.countries.map(c => el("option", { value: c.code, selected: c.code === value }, c.name)));
}

// ---------- prices ----------
const number = v => v.toLocaleString([], { minimumFractionDigits: 2, maximumFractionDigits: Math.abs(v) < 10 ? 4 : 2 });
function move(m) {
  const way = m.percent > 0 ? "up" : m.percent < 0 ? "down" : "flat";
  return el("span", { class: way }, ({ up: "▲ ", down: "▼ ", flat: "" })[way] + Math.abs(m.percent).toFixed(2) + "%");
}
function spark(values) {
  const low = Math.min(...values), span = Math.max(...values) - low || 1;
  return svg("svg", { viewBox: "0 0 100 26", preserveAspectRatio: "none", class: "spark", "aria-hidden": "true" },
    svg("polyline", { points: values.map((v, i) => (i / (values.length - 1) * 100).toFixed(1) + "," +
      (24 - (v - low) / span * 22).toFixed(1)).join(" ") }));
}
const quotes = list => list.map(s => meta.markets.find(m => m.symbol === s)).filter(Boolean);
function priceTable(title, rows) {
  return el("table", { class: "prices" }, el("caption", {}, title),
    el("thead", {}, el("tr", {}, ["Name", "Past month", "Last", "Day"].map(t => el("th", { scope: "col" }, t)))),
    el("tbody", {}, rows.map(m => el("tr", { title: m.time ? "Priced " + fullDate(m.time) : null },
      el("th", { scope: "row" }, m.name), el("td", {}, spark(m.history)), el("td", {}, number(m.price)), el("td", {}, move(m))))));
}
function strip() {
  const own = country(home()).code === "XX" ? [] : (stripSymbols[home()] || []);
  const list = quotes([...new Set([...own, ...meta.board])]).slice(0, 16);
  $("strip").replaceChildren(...list.map(m => el("a", { href: "#/markets" }, el("b", {}, m.name), " " + number(m.price) + " ", move(m))));
}
const stripSymbols = {};

// ---------- clips ----------
const LANGS = { hi: "Hindi", ta: "Tamil", te: "Telugu", kn: "Kannada", ml: "Malayalam", mr: "Marathi", bn: "Bengali",
  gu: "Gujarati", pa: "Punjabi", ar: "Arabic", de: "German", fr: "French", ja: "Japanese", ko: "Korean", ms: "Malay",
  tl: "Filipino", pt: "Portuguese" };
const DEPTH = /explain|analysis|interview|in full|full (speech|episode|interview|debate)|debate|documentary|podcast|deep dive|what it means|why |how /i;
const compact = n => new Intl.NumberFormat([], { notation: "compact" }).format(n);
function thumb(clip) {
  const base = "https://i.ytimg.com/vi/" + clip.id + "/";
  const img = el("img", { src: base + (clip.short ? "oar2.jpg" : "hq720.jpg"), alt: "", loading: "lazy" });
  const fall = () => { if (!img.src.endsWith("hqdefault.jpg")) img.src = base + "hqdefault.jpg"; };
  img.addEventListener("error", fall);
  img.addEventListener("load", () => { if (img.naturalWidth <= 120) fall(); });
  return img;
}
const clipFacts = clip => clip.source + (clip.lang ? " (" + (LANGS[clip.lang] || clip.lang) + ")" : "") + ", " + ago(clip.published) +
  (clip.views > 999 ? ", " + compact(clip.views) + " views" : "");
const clipText = clip => clip.summary || (clip.about && clip.about.summary) || "";
function clipCard(clip, list, text) {
  return el("button", { type: "button", class: "clip" + (clip.short ? " tall" : ""), onclick: () => play(list, list.indexOf(clip)) },
    el("span", { class: "frame" }, thumb(clip), el("i", {})), el("b", { lang: clip.lang || null }, clip.title),
    text && clipText(clip) ? el("span", { class: "why", lang: clip.lang || null }, clipText(clip)) : null,
    el("span", { class: "facts" }, clipFacts(clip)));
}
function clipRail(title, link, clips, text) {
  if (!clips.length) return null;
  return block("clips", head(title, link, text || "All clips"),
    el("div", { class: "rail", tabindex: "0", role: "region", "aria-label": title }, clips.map(c => clipCard(c, clips))));
}
// Puts one clip in a box, with its story beside it and the next clips below.
function showClip(box, list, at, start) {
  const clip = list[at], go = n => showClip(box, list, n, true);
  const source = clip.channel ? "live_stream?channel=" + clip.channel + "&" : clip.id + "?";
  const screen = start ? el("iframe", { title: clip.title, src: "https://www.youtube-nocookie.com/embed/" + source + "autoplay=1&playsinline=1&rel=0&enablejsapi=1&origin=" + encodeURIComponent(location.origin),
    onload: e => e.target.contentWindow.postMessage(JSON.stringify({ event: "listening", id: 1 }), "*"),
    allow: "autoplay; encrypted-media; picture-in-picture; fullscreen", allowfullscreen: true, referrerpolicy: "strict-origin-when-cross-origin" })
    : el("button", { type: "button", class: "frame", "aria-label": "Play: " + clip.title, onclick: () => go(at) }, thumb(clip), el("i", {}));
  const about = clip.about, next = list.slice(at + 1, at + 6);
  box.className = "watchbox" + (clip.short ? " tall" : "");
  box.go = step => { if (list[at + step]) go(at + step); };
  box.replaceChildren(el("div", { class: "screen" }, screen), el("div", { class: "info" },
    el("h2", { lang: clip.lang || null }, clip.title),
    el("p", { class: "facts" }, clip.channel ? "Live now, if the channel is on air" : clipFacts(clip)),
    clipText(clip) ? el("p", { class: "why", lang: clip.lang || null }, clipText(clip)) : null,
    about ? el("p", { class: "read" }, "Read the story: ", el("a", { href: safe(about.url), target: "_blank", rel: "noopener" }, about.title),
      " " + about.source + (about.outlets > 2 ? ". Also covered by " + (about.outlets - 1) + " other outlets" : "")) : null,
    el("p", { class: "go" }, el("button", { type: "button", disabled: at === 0, onclick: () => go(at - 1) }, "Previous"),
      el("button", { type: "button", disabled: at === list.length - 1, onclick: () => go(at + 1) }, "Next clip"),
      el("a", { href: clip.channel ? "https://www.youtube.com/channel/" + clip.channel + "/live" : "https://www.youtube.com/watch?v=" + clip.id,
        target: "_blank", rel: "noopener" }, "Open on YouTube")),
    next.length ? el("ol", { class: "next", "aria-label": "Up next" }, next.map((c, n) => el("li", {}, el("button", { type: "button", onclick: () => go(at + 1 + n) },
      c.channel ? null : el("span", { class: "frame" }, thumb({ ...c, short: false })), el("b", { lang: c.lang || null }, c.title),
      el("span", { class: "facts" }, c.source))))) : null));
}
// Some broadcasters block playback on other sites. Then offer YouTube instead of a dead screen.
addEventListener("message", e => {
  if (!/^https:\/\/www\.youtube(-nocookie)?\.com$/.test(e.origin)) return;
  let data = {};
  try { data = JSON.parse(e.data); } catch { return; }
  if (data.event !== "onError") return;
  const frame = [...document.querySelectorAll(".screen iframe")].find(f => f.contentWindow === e.source);
  if (!frame) return;
  const link = frame.closest(".watchbox").querySelector(".go a").href;
  frame.replaceWith(el("div", { class: "blocked" }, el("p", {}, "This broadcaster only plays this video on YouTube."),
    el("a", { href: link, target: "_blank", rel: "noopener" }, "Watch on YouTube")));
});
function play(list, index) {
  showClip($("player").querySelector(".watchbox"), list, index, true);
  if (!$("player").open) $("player").showModal();
}
$("player").addEventListener("click", e => { if (e.target === $("player") || e.target.className === "shut") $("player").close(); });
$("player").addEventListener("keydown", e => {
  const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
  if (step) { e.preventDefault(); $("player").querySelector(".watchbox").go(step); }
});
$("player").addEventListener("close", () => $("player").querySelector(".watchbox").replaceChildren());

// Much-watched and recent first, with no channel filling the page.
function hottest(clips, perSource) {
  const tally = {}, heat = v => (v.views || 50) / Math.pow((Date.now() / 1000 - v.published) / 3600 + 3, 1.3);
  return [...clips].sort((a, b) => heat(b) - heat(a)).filter(v => (tally[v.source] = (tally[v.source] || 0) + 1) <= (perSource || 4));
}
function storyClips(ed) {
  return ed.top.flatMap(t => t.videos.filter(v => !v.short).slice(0, 2).map(v => ({ ...v, about: { ...t.stories[0], outlets: t.outlets } })));
}
function mainClips(ed, clips) {
  const seen = new Set();
  return [...storyClips(ed).slice(0, 10), ...hottest(clips.filter(v => !v.short && !v.lang))].filter(v => !seen.has(v.id) && seen.add(v.id));
}
function liveCard(channel, list) {
  const name = [el("em", {}, "Live"), el("b", {}, channel.source),
    el("span", {}, country(channel.country).name + (channel.lang ? ", " + LANGS[channel.lang] : "") + (channel.here ? "" : ". Opens YouTube"))];
  return channel.here ? el("button", { type: "button", class: "tv", onclick: () => play(list, list.findIndex(c => c.channel === channel.channel)) }, name)
    : el("a", { class: "tv", href: "https://www.youtube.com/channel/" + channel.channel + "/live", target: "_blank", rel: "noopener" }, name);
}
function liveWall(channels) {
  const list = channels.filter(c => c.here).map(c => ({ ...c, title: c.source + " live" }));
  return el("div", { class: "tvs" }, [...channels].sort((a, b) => Boolean(b.here) - Boolean(a.here)).map(c => liveCard(c, list)));
}

// ---------- hazards ----------
const severity = h => h.magnitude || (({ red: 8, orange: 6.2 })[h.level] || 4.7) - (h.kind === "Drought" ? 1 : 0);
const hazardName = h => h.kind === "Earthquake" ? "Magnitude " + h.magnitude + ", " + h.title : h.title;
async function hazards() {
  const path = await fetch("assets/world-path.txt").then(r => r.ok ? r.text() : "").catch(() => "");
  const map = svg("svg", { viewBox: "0 5 360 147", class: "map", role: "img", "aria-label": "World map of earthquakes and disaster alerts" },
    svg("path", { d: path, class: "land" }));
  [...meta.hazards].reverse().forEach(h => {
    const quake = h.kind === "Earthquake", strong = h.level === "red" || h.level === "orange";
    const tip = svg("title", {});
    tip.textContent = hazardName(h) + " (" + h.source + ")";
    map.append(svg("a", { href: safe(h.url), target: "_blank", rel: "noopener" },
      svg("circle", { cx: h.lon + 180, cy: 90 - h.lat, class: quake ? "quake" : strong ? "alert" : "minor",
        r: quake ? Math.max(1.6, (h.magnitude - 3.2) * 1.5) : strong ? 2.8 : 0.9 }, tip)));
  });
  const list = meta.hazards.filter(h => h.kind !== "Wildfire" || severity(h) > 5).sort((a, b) => severity(b) - severity(a)).slice(0, 10);
  return block("earth", head("Earthquakes and disaster alerts", null, "Last 48 hours. Sources: USGS, GDACS, NASA"),
    el("div", { class: "two" }, el("figure", {}, map, el("figcaption", {},
      el("i", { class: "quake" }), "Earthquake, 4.5 and above", el("i", { class: "alert" }), "Orange or red alert",
      el("i", { class: "minor" }), "Minor alert")),
    el("ul", { class: "lines" }, list.map(h => el("li", {}, el("a", { href: safe(h.url), target: "_blank", rel: "noopener" }, hazardName(h)),
      el("span", {}, h.source + ", " + ago(h.time)))))));
}

// ---------- home and country pages ----------
function businessBlock(ed, items, title, link) {
  const box = el("div", { class: "cols" });
  const has = Object.keys(BEATS).filter(b => items.filter(i => (i.beats || []).includes(b)).length > 2);
  const draw = beat => {
    const list = items.filter(i => !beat || (i.beats || []).includes(beat));
    const first = list.findIndex(i => i.image);
    const lead = list.splice(Math.max(0, first), 1);
    box.replaceChildren(...lead.map(i => story(i, { size: "wide", summary: true })),
      el("div", { class: "stack" }, list.slice(0, 5).map(i => story(i, { image: false, size: "small" }))),
      el("div", { class: "stack" }, list.slice(5, 10).map(i => story(i, { image: false, size: "small" }))));
  };
  draw("");
  return block("business", head(title, link, "All business news"),
    chips([["", "All"], ...has.map(b => [b, BEATS[b]])], "", draw), box);
}
function govBlock(ed, link) {
  const clips = ed.clips.filter(c => c.section === "gov").slice(0, 4);
  const tally = {}, official = ed.gov.filter(i => (tally[i.source] = (tally[i.source] || 0) + 1) < 4);
  const press = ed.national.filter(i => POLICY.test(i.title)).slice(0, 7);
  if (!official.length && !clips.length) return null;
  return block("gov", head("Gov: straight from the source", link, "All official releases"),
    el("div", { class: "three" }, el("div", {}, el("h3", {}, "Official releases"), el("ul", { class: "lines" }, official.slice(0, 7).map(govLine))),
      el("div", {}, el("h3", {}, "Policy in the press"), el("ul", { class: "lines" }, press.map(govLine))),
      clips.length ? el("div", {}, el("h3", {}, "Official video"), el("div", { class: "pair" }, clips.map(c => clipCard(c, clips)))) : null));
}
const govLine = item => el("li", {}, el("a", { href: safe(item.url), target: "_blank", rel: "noopener" }, item.title),
  el("span", {}, el("b", {}, item.source), " " + ago(item.published)));

async function editionPage(code, isHome) {
  const turn = visit, ed = await live("edition-" + code);
  if (turn !== visit) return;
  const c = country(code), world = code === "XX";
  const ranked = ed.top.filter(t => t.stories.length);
  const near = world ? ranked : ranked.filter(t => t.local);
  const far = ranked.filter(t => !near.includes(t));
  const lead = near.find(t => t.stories[0].image) || near[0] || far[0];
  const rest = near.filter(t => t !== lead);
  const fill = ed.national.filter(i => i.image);
  const side = rest.splice(0, 5);
  const grid = rest.splice(0, 8);
  const parts = [];
  const first = lead.stories[0];
  const others = lead.stories.filter(s => s.source !== first.source);
  const clip = lead.videos[0];
  parts.push(isHome ? el("h1", { class: "hide" }, "Top stories, " + c.name)
    : el("div", { class: "title" }, el("h1", {}, c.name), el("p", {}, c.stories + " stories from " + c.sources.length + " outlets in the last two days" + (world ? "" : ". It is " + clockIn(c) + ".")),
      code === home() ? null : el("button", { type: "button", class: "more", onclick: () => choose(code) }, "Make this my edition")));
  parts.push(el("section", { class: "hero", "aria-label": "Top stories" },
    el("div", { class: "lead" }, photo(first, true), headline(first, "h2"),
      first.summary ? el("p", { class: "summary" }, first.summary) : null, byline(first, lead, code),
      others.length ? el("ul", { class: "others" }, others.slice(0, 5).map(s => el("li", {}, el("b", {}, s.source),
        el("a", { href: safe(s.url), target: "_blank", rel: "noopener" }, s.title)))) : null,
      clip ? el("button", { type: "button", class: "watch", onclick: () => play(lead.videos.map(v => ({ ...v, about: { ...first, outlets: lead.outlets } })), 0) }, "Watch: " + clip.title) : null),
    el("div", { class: "side" }, side.map(t => topicCard(t, code, { size: "row" })),
      side.length < 5 ? fill.splice(0, 5 - side.length).map(i => story(i, { size: "row" })) : null)));
  while (grid.length < 8 && fill.length) grid.push({ stories: [fill.shift()], outlets: 1 });
  parts.push(el("div", { class: "grid four" }, grid.map(t => topicCard(t, code))));
  const videos = mainClips(ed, ed.clips), shorts = hottest(ed.clips.filter(v => v.short && !v.lang), 3).slice(0, 14);
  if (videos.length) {
    const stage = el("div");
    showClip(stage, videos, 0, false);
    parts.push(block("clips", head("Watch", "#/clips/" + code, "All clips and live TV"), stage));
  }
  parts.push(clipRail("Shorts", "#/clips/" + code + "/shorts", shorts, "All shorts"));
  if (ed.business.length > 4) parts.push(businessBlock(ed, ed.business, world ? "Business" : "Business in " + c.name, "#/business/" + code));
  const prices = quotes(ed.symbols);
  if (prices.length && !world) parts.push(block("local", priceTable("Markets: " + c.name, prices)));
  parts.push(govBlock(ed, "#/gov/" + code));
  if (far.length) parts.push(block("abroad", head("Big stories worldwide", "#/world", "All world news"),
    el("div", { class: "grid four" }, far.slice(0, 8).map(t => topicCard(t, code)))));
  const latest = ed.national.filter(i => !fill.length || !grid.some(t => t.stories[0].id === i.id)).slice(0, 15);
  if (latest.length) parts.push(block("latest", head(world ? "Latest" : "Latest from " + c.name),
    el("div", { class: "three" }, latest.map(i => story(i, { image: false, size: "small" })))));
  if (ed.hindi.length) parts.push(block("hindi", head("हिन्दी में", null, "From Aaj Tak"),
    el("div", { class: "three", lang: "hi" }, ed.hindi.slice(0, 9).map(i => story(i, { image: false, size: "small" })))));
  const trio = [["science", "Technology"], ["sport", "Sport"], ["people", "People"]].filter(([k]) => ed[k].length > 2);
  if (trio.length) parts.push(el("div", { class: "three lanes" }, trio.map(([k, name]) => block(k, head(name, "#/" + k, "More"),
    ed[k].slice(0, 4).map((i, n) => story(i, { image: n === 0 ? undefined : false, size: n ? "small" : "" }))))));
  show(isHome ? "" : c.name, parts);
}

// ---------- other pages ----------
async function businessPage(code) {
  const turn = visit, ed = await live("edition-" + code), all = await live("section-business");
  if (turn !== visit) return;
  const world = code === "XX", c = country(code);
  const items = world ? all.items : ed.business;
  const top = (world ? all.top : ed.top.filter(t => t.section === "business" || t.section === "markets")).slice(0, 4);
  let beat = "";
  const box = el("div");
  const draw = () => box.replaceChildren(listing(items.filter(i => !beat || (i.beats || []).includes(beat)),
    "No stories on this topic in the last two days. Choose another topic."));
  draw();
  show("Business: " + c.name, el("div", { class: "title" }, el("h1", {}, "Business"), countrySelect(code, v => location.hash = "#/business/" + v)),
    top.length ? el("div", { class: "grid four first" }, top.map(t => topicCard(t, code))) : null,
    el("div", { class: "aside" }, el("div", {}, chips([["", "All"], ...Object.entries(BEATS)], "", v => { beat = v; draw(); }), box),
      el("aside", {}, priceTable(world ? "Markets" : "Markets: " + c.name, quotes(ed.symbols)),
        clipRail("Business clips", "#/clips/" + code, ed.clips.filter(v => v.section === "business").slice(0, 6)))));
}
async function marketsPage() {
  const turn = visit, all = await live("section-business"), groups = {};
  if (turn !== visit) return;
  meta.markets.forEach(m => (groups[m.group] = groups[m.group] || []).push(m));
  const names = [["Indices", "Stock indices"], ["Commodities", "Commodities"], ["Currencies", "Currencies"], ["Crypto", "Crypto"], ["Other", "More markets"]];
  show("Markets", el("div", { class: "title" }, el("h1", {}, "Markets"), el("p", {}, "Prices as of " + fullDate(meta.generated) + ". They can be delayed.")),
    el("div", { class: "two tables" }, names.filter(([k]) => groups[k]).map(([k, name]) => priceTable(name, groups[k]))),
    head("Market news"), listing(all.items.filter(i => i.section === "markets"), "No market stories yet."));
}
const POLICY = /government|govt|ministry|minister|cabinet|parliament|policy|\bbill\b|\bact\b|scheme|regulat|central bank|supreme court|senate|congress|budget|white house|downing street/i;
async function govPage(code) {
  const turn = visit, ed = await live("edition-" + code);
  if (turn !== visit) return;
  const c = country(code), bodies = [...new Set(ed.gov.map(i => i.source))], box = el("ul", { class: "lines official" });
  const draw = body => box.replaceChildren(...ed.gov.filter(i => !body || i.source === body).slice(0, 40).map(i => {
    const line = govLine(i);
    if (i.summary) line.append(el("p", {}, i.summary));
    return line;
  }));
  draw("");
  const clips = ed.clips.filter(v => v.section === "gov").slice(0, 12);
  const press = [...ed.top.flatMap(t => t.stories.slice(0, 1)), ...ed.national].filter(i => POLICY.test(i.title));
  show("Gov: " + c.name, el("div", { class: "title" }, el("h1", {}, "Gov"), countrySelect(code, v => location.hash = "#/gov/" + v),
    el("p", {}, "Announcements from governments, regulators and central banks, in their own words.")),
    ed.gov.length ? [chips([["", "All bodies"], ...bodies.map(b => [b, b])], "", draw), box]
      : el("p", { class: "empty" }, "The government of " + c.name + " has no public news feed we can read yet. Press coverage of its policies is below."),
    clipRail("Official video", null, clips, clips.length + " clips"),
    press.length ? block("press", head("Policy in the press"), el("div", { class: "grid four" }, press.slice(0, 12).map(i => story(i)))) : null);
}
async function clipsPage(place, tab) {
  const turn = visit, all = place === "ALL", code = all ? "XX" : country(place).code;
  const [own, world, ed] = await Promise.all([live(all ? "clips" : "clips-" + code), live("clips-XX"), live("edition-" + code)]);
  if (turn !== visit) return;
  const name = all ? "all countries" : country(code).name;
  const clips = own.clips.length > 8 ? own.clips : [...own.clips, ...world.clips];
  const english = clips.filter(v => !v.lang), wide = english.filter(v => !v.short);
  const langs = [...new Set(clips.map(v => v.lang).filter(Boolean))];
  const depth = [...wide.filter(v => v.section === "depth"), ...hottest(wide.filter(v => v.section !== "depth" && DEPTH.test(v.title)), 3),
    ...(code === "XX" ? [] : world.clips.filter(v => v.section === "depth" && !v.short))];
  const channels = all ? own.live : [...own.live, ...(code === "XX" ? [] : world.live)];
  const box = el("div", { class: "tabbox" });
  const wall = (list, kind, none) => el("div", { class: "wall " + (kind || "") }, list.length ? list.slice(0, 60).map(v => clipCard(v, list, !v.short))
    : el("p", { class: "note" }, none || "No clips here yet. Choose another tab or country."));
  const tabs = {
    stories: ["Top stories", () => {
      const told = ed.top.filter(t => t.videos.length).slice(0, 9);
      return told.length ? told.map(t => {
        const first = t.stories[0], list = t.videos.map(v => ({ ...v, about: { ...first, outlets: t.outlets } }));
        list.sort((a, b) => Boolean(a.short) - Boolean(b.short));
        return block("told", el("div", {}, headline(first, "h3"), first.summary ? el("p", { class: "summary" }, first.summary) : null, byline(first, t, code)),
          el("div", { class: "wall three-up" }, list.filter(v => !v.short).concat(list.filter(v => v.short)).slice(0, 3).map(v => clipCard(v, list))));
      }) : wall(wide);
    }],
    live: ["Live TV", () => [el("p", { class: "lead-in" }, "Round-the-clock news channels. Some broadcasters only allow their stream on YouTube, so those open there."), liveWall(channels)]],
    full: ["Full videos", () => wall(hottest(wide, 8))],
    depth: ["In depth", () => wall(depth)],
    local: ["Local languages", () => {
      const inner = el("div"), draw = lang => inner.replaceChildren(wall(hottest(clips.filter(v => v.lang === lang && !v.short), 8)),
        clipRail("Shorts", null, clips.filter(v => v.lang === lang && v.short).slice(0, 20), LANGS[lang]) || "");
      draw(langs[0]);
      return [chips(langs.map(l => [l, LANGS[l] || l]), langs[0], draw), inner];
    }],
    business: ["Business", () => wall(hottest(wide.filter(v => v.section === "business"), 8))],
    gov: ["Gov", () => wall(wide.filter(v => v.section === "gov"))],
    shorts: ["Shorts", () => wall(hottest(english.filter(v => v.short), 8), "short")]
  };
  if (!langs.length) delete tabs.local;
  if (!channels.length) delete tabs.live;
  const draw = key => box.replaceChildren(...[tabs[key][1]()].flat());
  const open = tabs[tab] ? tab : "stories";
  draw(open);
  const stage = el("div"), list = mainClips(ed, clips);
  if (list.length) showClip(stage, list, 0, false);
  show("Clips: " + name, el("div", { class: "title" }, el("h1", {}, "Clips"),
    countrySelect(all ? "" : code, v => location.hash = "#/clips/" + (v || "ALL"), "All countries"),
    el("p", {}, "The news on video, from broadcasters\u2019 own channels, with the written story beside it.")), stage,
    chips(Object.entries(tabs).map(([k, v]) => [k, v[0]]), open, draw), box);
}
async function sectionPage(name) {
  const turn = visit, data = await live("section-" + name);
  const extra = name === "nature" ? await hazards() : null;
  if (turn !== visit) return;
  const box = el("div");
  const draw = code => box.replaceChildren(listing(data.items.filter(i => !code || i.country === code), "No stories from there. Choose another country."));
  const disputes = only => box.replaceChildren(listing(data.items.filter(i => !only || (i.tags || []).includes("controversy")), "Nothing right now."));
  draw("");
  show(TITLES[name], el("div", { class: "title" }, el("h1", {}, TITLES[name]), countrySelect("", draw, "All countries")),
    data.top.length ? el("div", { class: "grid four first" }, data.top.slice(0, 8).map(t => topicCard(t, "XX"))) : null, extra,
    head("Latest"), name === "people" ? chips([["", "All"], ["1", "Controversies"]], "", disputes) : null, box);
}
function countriesPage() {
  const regions = [...new Set(meta.countries.slice(1).map(c => c.region))];
  show("Countries", el("div", { class: "title" }, el("h1", {}, "Countries"),
    el("p", {}, "Each edition uses that country's own newspapers, broadcasters and official releases.")),
    regions.map(r => block("region", head(r), el("div", { class: "grid four" }, meta.countries.filter(c => c.region === r).map(c =>
      el("article", { class: "place" }, el("h3", {}, el("a", { href: "#/country/" + c.code }, c.name)),
        c.lead ? headline(c.lead, "h4") : null, el("p", { class: "byline" }, c.lead ? el("b", {}, c.lead.source) : null,
          c.stories + " stories, " + c.clips + " clips"), el("p", { class: "byline" }, clockIn(c))))))));
}
async function topicPage(code, id) {
  const turn = visit, ed = await live("edition-" + country(code).code), extra = await Promise.all(["world", "business", "science", "people", "sport", "nature"].map(n => live("section-" + n)));
  if (turn !== visit) return;
  const topic = [...ed.top, ...extra.flatMap(s => s.top)].find(t => t.stories.some(s => s.id === id));
  if (!topic) return show("Story", el("p", { class: "note" }, "This story has left the current edition. Search for it, or look in the Archive."));
  const first = topic.stories[0], videos = topic.videos.map(v => ({ ...v, about: { ...first, outlets: topic.outlets } }));
  show(first.title, el("div", { class: "title topic" }, el("h1", {}, first.title),
    el("p", {}, topic.reports + " reports from " + topic.outlets + " outlets in the last two days")),
    el("div", { class: "aside" }, el("div", {}, story(first, { size: "wide", summary: true, eager: true }),
      el("div", { class: "stack" }, topic.stories.slice(1).map(i => story(i, { size: "row", summary: true })))),
    el("aside", {}, videos.length ? block("clips", head("Video"), el("div", { class: "pair" }, videos.map(v => clipCard(v, videos)))) : null)));
}
async function archivePage(day) {
  const turn = visit;
  if (!meta.days.some(d => d.date === day)) return show("Archive", el("div", { class: "title" }, el("h1", {}, "Archive"),
    el("p", {}, "Every headline we have collected, by day.")), el("ul", { class: "lines" }, meta.days.map(d => el("li", {},
      el("a", { href: "#/archive/" + d.date }, dayName(d.date)), el("span", {}, d.stories + " stories")))));
  const issue = await load("data/archive/" + day + ".json");
  if (turn !== visit) return;
  const items = issue.items.filter(i => i.section !== "hindi").reverse();
  const box = el("div", {}, listing(items, "No stories were stored that day."));
  show(dayName(day), el("div", { class: "title" }, el("h1", {}, dayName(day)), el("p", {}, items.length + " stories, dated in UTC"),
    el("a", { href: "#/archive" }, "All days")), box);
}
function aboutPage() {
  const broken = meta.problems.filter(p => p.section !== "hazards");
  show("Sources and how it works", el("div", { class: "title" }, el("h1", {}, "Sources and how it works")),
    el("div", { class: "prose" },
      el("h2", {}, "Where the news comes from"),
      el("p", {}, "We read " + meta.counts.feeds + " public news feeds and " + meta.counts.channels + " official video channels. Each country page uses outlets based in that country."),
      el("h2", {}, "How top stories are chosen"),
      el("p", {}, "Software groups reports about the same event, even when outlets word their headlines differently. A story ranks higher when more separate outlets report it and when it is recent. Your own country counts more in your edition. Nobody can pay for a place."),
      el("h2", {}, "How search works"),
      el("p", {}, "Search covers headlines and extracts from the last three days, and older days when you ask for them. It treats different spellings as one, so 500 bn dollars finds $500 billion and U.S. finds America. It forgives small typing mistakes, and puts close, recent and widely reported matches first."),
      el("h2", {}, "What to keep in mind"),
      el("p", {}, "Grouping and ranking are automatic and can be wrong. Read the original report before relying on a detail."),
      el("h2", {}, "This edition"),
      el("p", {}, "Updated " + fullDate(meta.generated) + ". " + (broken.length ? "Not responding this time: " + [...new Set(broken.map(p => p.source))].join(", ") + "." : "Every source responded.")),
      meta.countries.filter(c => c.sources.length).map(c => [el("h3", {}, c.name), el("p", {}, c.sources.join(", "))])));
}
function savedPage() {
  show("Saved", el("div", { class: "title" }, el("h1", {}, "Saved stories"), el("p", {}, "Kept in this browser only.")),
    listing(saved(), "Nothing saved yet. Choose Save under any story to keep it here."));
}

// ---------- search ----------
const SAME = { american: "us", america: "us", usa: "us", britain: "uk", british: "uk", indian: "india", chinese: "china",
  russian: "russia", ukrainian: "ukraine", european: "eu", europe: "eu", pakistani: "pakistan", japanese: "japan", german: "germany",
  french: "france", canadian: "canada", australian: "australia", emirates: "uae", pact: "deal", agreement: "deal", accord: "deal", treaty: "deal",
  signed: "sign", signing: "sign", inks: "sign", killed: "death", dead: "death", dies: "death", died: "death", shares: "stock", share: "stock",
  layoff: "job", layoffs: "job", hiring: "job", quake: "earthquake", narendra: "modi", govt: "government", salaries: "salary", salarie: "salary" };
const SKIP = new Set(("a an and are as at be but by can did do does for from had has have how i in into is it its me my new news latest of on or our " +
  "out show tell that the their them this to today was were what when where which who why will with you your about yesterday dollar rupee please between").split(" "));
function words(text) {
  const plain = text.toLowerCase().replace(/\bu\.\s?s\.?(a\.?)?|\bunited states( of america)?\b/g, " us ").replace(/\bu\.\s?k\.?|\bunited kingdom\b/g, " uk ")
    .replace(/\be\.u\.|\beuropean union\b/g, " eu ").replace(/\bfta\b|\bfree trade agreement\b/g, " trade deal ")
    .replace(/\bunited arab emirates\b/g, " uae ").replace(/(?:us|rs\.?|s|a|c)?\s?[$₹€£]\s?(?=\d)/g, " ").replace(/(\d),(?=\d{3})/g, "$1")
    .replace(/(\d+(?:\.\d+)?)[\s-]*(billion|bn|b)\b/g, "$1bn ").replace(/(\d+(?:\.\d+)?)[\s-]*(trillion|tn)\b/g, "$1tn ")
    .replace(/(\d+(?:\.\d+)?)[\s-]*(million|mn|m)\b/g, "$1mn ").replace(/\bartificial intelligence\b/g, " ai ").replace(/['’]s\b/g, "");
  return (plain.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}.]*/gu) || []).map(w => {
    w = w.replace(/\.+$/, "");
    w = SAME[w] || w;
    if (w.length > 4 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
    return SAME[w] || w;
  }).filter(w => !SKIP.has(w));
}
function oneAway(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, slips = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++slips > 1) return false;
    if (a.length === b.length && a[i] === b[j + 1] && a[i + 1] === b[j]) { i += 2; j += 2; continue; }
    if (a.length >= b.length) i++;
    if (b.length >= a.length) j++;
  }
  return slips + (a.length - i) + (b.length - j) <= 1;
}
const index = { rows: [], count: new Map(), seen: new Set(), days: new Set() };
function addRows(rows) {
  for (const r of rows) {
    if (index.seen.has(r.url)) continue;
    index.seen.add(r.url);
    r.head = new Set(words(r.title + " " + r.source));
    r.body = new Set(words(r.summary || ""));
    new Set([...r.head, ...r.body]).forEach(w => index.count.set(w, (index.count.get(w) || 0) + 1));
    index.rows.push(r);
  }
}
async function readIndex() {
  if (index.rows.length) return;
  const data = await live("search");
  addRows(data.rows.map(r => ({ title: r[0], source: r[1], url: r[5] === "clip" ? "https://www.youtube.com/watch?v=" + r[2] : r[2],
    id: r[2], published: r[3], country: r[4], section: r[5], summary: r[6] })));
}
function find(query) {
  const asked = [...new Set(words(query))], fixed = {};
  const total = index.rows.length;
  const terms = asked.map(w => {
    if (index.count.has(w)) return [w];
    const starts = w.length > 2 ? [...index.count.keys()].filter(k => k.startsWith(w)).slice(0, 12) : [];
    if (starts.length) return starts;
    const near = w.length > 3 ? [...index.count.keys()].filter(k => k[0] === w[0] && oneAway(w, k)).sort((a, b) => index.count.get(b) - index.count.get(a)) : [];
    if (near.length) { fixed[w] = near[0]; return [near[0]]; }
    return [w];
  });
  const rarity = terms.map(t => Math.log(1 + total / (1 + Math.max(...t.map(w => index.count.get(w) || 0)))));
  const sum = rarity.reduce((a, b) => a + b, 0) || 1, now = Date.now() / 1000;
  const score = r => {
    let hit = 0;
    terms.forEach((t, i) => { hit += rarity[i] * (t.some(w => r.head.has(w)) ? 1 : t.some(w => r.body.has(w)) ? 0.55 : 0); });
    return hit / sum;
  };
  let found = index.rows.map(r => ({ r, fit: score(r) })).filter(x => x.fit > 0);
  const best = Math.max(0, ...found.map(x => x.fit));
  found = found.filter(x => x.fit >= Math.max(0.34, best * 0.62));
  found.forEach(x => { x.rank = x.fit * 3 + 0.8 * Math.exp(-(now - x.r.published) / 129600); });
  return { items: found.sort((a, b) => b.rank - a.rank).map(x => x.r), fixed };
}
async function searchPage(query) {
  const turn = visit;
  $("search").q.value = query;
  const ed = await live("edition-" + home());
  if (!query) return show("Search", el("div", { class: "title" }, el("h1", {}, "Search")), head("Trending now"),
    el("ol", { class: "lines trend" }, ed.top.slice(0, 10).map(t => el("li", {}, el("a", { href: "#/topic/" + home() + "/" + t.stories[0].id }, t.stories[0].title),
      el("span", {}, t.outlets + " outlets")))));
  show("Search", el("p", { class: "note" }, "Searching…"));
  await readIndex();
  if (turn !== visit) return;
  let where = "", kind = "";
  const box = el("div"), count = el("p", {}), older = el("button", { type: "button", class: "more" }, "Search older days too");
  const draw = () => {
    const { items, fixed } = find(query);
    const list = items.filter(i => (!where || i.country === where) && (!kind || (kind === "business" ? ["business", "markets", "jobs"].includes(i.section) : i.section === kind)));
    const clips = list.filter(i => i.section === "clip").slice(0, 10).map(i => ({ ...i, id: i.url.slice(-11) }));
    const text = list.filter(i => i.section !== "clip");
    const place = new Map(text.slice(0, 20).map((i, n) => [i.url, 1 / (n + 2)]));
    const worth = t => t.stories.reduce((sum, s) => sum + (place.get(s.url) || 0), 0);
    const topic = [...ed.top].sort((a, b) => worth(b) - worth(a)).find(t => worth(t) > 0.2);
    const swaps = Object.entries(fixed).map(([a, b]) => a + " as " + b).join(", ");
    count.textContent = text.length + (text.length === 1 ? " story" : " stories") + (swaps ? ". Reading " + swaps : "");
    box.replaceChildren(...[topic && !where && !kind ? el("div", { class: "best" }, topicCard(topic, home(), { size: "wide", summary: true })) : null,
      clips.length ? clipRail("Clips", null, clips, clips.length + " found") : null,
      kind === "clip" ? null : listing(text.slice(0, 200), "Nothing matches yet. Try fewer words, or search older days.", { image: false })].filter(Boolean));
  };
  older.addEventListener("click", async () => {
    older.disabled = true;
    older.textContent = "Loading older days…";
    const days = meta.days.map(d => d.date).filter(d => !index.days.has(d)).slice(0, 14);
    const files = await Promise.all(days.map(d => load("data/archive/" + d + ".json").catch(() => ({ items: [] }))));
    files.forEach((file, n) => {
      index.days.add(days[n]);
      addRows(file.items.map(i => ({ ...i, country: i.country || (i.region === "India" ? "IN" : "XX"), section: i.section || i.category })));
    });
    older.disabled = false;
    older.textContent = "Search older days too";
    older.hidden = meta.days.every(d => index.days.has(d.date));
    if (turn === visit) draw();
  });
  draw();
  show(query, el("div", { class: "title results" }, el("h1", {}, "Results for “" + query + "”"), count),
    el("div", { class: "filters" }, chips([["", "Everything"], ["business", "Business"], ["gov", "Gov"], ["clip", "Clips"]], "", v => { kind = v; draw(); }),
      countrySelect("", v => { where = v; draw(); }, "All countries")), box, older,
    el("p", { class: "wider" }, "Not here? ", el("a", { href: "https://news.google.com/search?q=" + encodeURIComponent(query), target: "_blank", rel: "noopener" }, "Search the wider web")));
}

// ---------- start ----------
function choose(code) {
  store.set("edition", code);
  $("edition").value = code;
  paintStrip();
  if (location.hash === "#/" || !location.hash) route(); else location.hash = "#/";
}
async function paintStrip() {
  const code = home(), ed = await live("edition-" + code).catch(() => null);
  if (ed) stripSymbols[code] = ed.symbols;
  strip();
}
function failed(err) {
  console.error(err);
  show("", el("p", { class: "note" }, "The news did not load. Check your connection, then reload the page."));
}
function route() {
  if (!meta) return;
  visit++;
  const [, page = "", one = "", two = ""] = location.hash.split("/").map(decodeURIComponent);
  document.querySelectorAll("#nav a, .dock a").forEach(a =>
    a.getAttribute("href") === "#/" + page ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
  if (page !== "search") $("search").q.value = "";
  document.documentElement.dataset.page = page || "home";
  globe.measure();
  globe.set(meta.countries, one && ["country", "gov", "business", "clips"].includes(page) ? country(one).code : home());
  const code = one ? country(one).code : home();
  const pages = { "": () => editionPage(home(), true), country: () => editionPage(code, false), business: () => businessPage(code),
    markets: marketsPage, gov: () => govPage(code), clips: () => clipsPage(one || home(), two), countries: countriesPage, topic: () => topicPage(one, two),
    search: () => searchPage(one.trim()), archive: () => archivePage(one), saved: savedPage, about: aboutPage };
  const run = pages[page] || (TITLES[page] ? () => sectionPage(page) : pages[""]);
  Promise.resolve().then(run).catch(failed);
}
function begin(data) {
  meta = data;
  cache.clear();
  Object.assign(index, { rows: [], count: new Map(), seen: new Set(), days: new Set() });
  $("edition").replaceChildren(...meta.countries.map(c => el("option", { value: c.code }, c.name)));
  $("edition").value = home();
  $("updated").textContent = "Updated " + fullDate(meta.generated);
  paintStrip();
  route();
}
$("nav").append(...NAV.map(([key, name]) => el("a", { href: "#/" + key }, name)));
$("edition").addEventListener("change", e => choose(e.target.value));
$("search").addEventListener("submit", e => {
  e.preventDefault();
  location.hash = "#/search/" + encodeURIComponent(e.target.q.value.trim());
});
function setTheme(night) {
  document.documentElement.dataset.theme = night ? "night" : "day";
  $("theme").textContent = night ? "Light" : "Dark";
}
setTheme(store.get("night", false));
$("theme").addEventListener("click", () => {
  const night = document.documentElement.dataset.theme !== "night";
  setTheme(night);
  store.set("night", night);
});
addEventListener("hashchange", () => { route(); scrollTo(0, 0); });
let waiting = null;
$("fresh").addEventListener("click", () => { $("fresh").hidden = true; begin(waiting); scrollTo(0, 0); });
const getMeta = () => fetch("data/live/meta.json?t=" + Math.floor(Date.now() / 60000)).then(r => { if (!r.ok) throw new Error("meta " + r.status); return r.json(); });
setInterval(() => getMeta().then(data => {
  if (meta && data.generated > meta.generated) { waiting = data; $("fresh").hidden = false; }
}).catch(() => { /* offline: keep what is on screen */ }), 5 * 60 * 1000);
getMeta().then(begin).catch(failed);
