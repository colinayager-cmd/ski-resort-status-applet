// SnowStoke's public page: NOAA's snowfall at every US ski area, owners, live forecasts, links, ski news and Chamonix.
// Reads data.json (built by tools/build-public.js every hour) and resorts.js. The Weather Service's forecasts and
// the Chamonix valley forecast (Open-Meteo) load live in the visitor's browser.
{
  "use strict";
  const P = window.SkiParsers;
  const D = window.SnowPublic;
  const MAPD = window.SnowUSMap || null;
  const K = { view: "snowstoke-web:view", snowMode: "snowstoke-web:snowmode", news: "snowstoke-web:news" };
  const $ = (id) => document.getElementById(id);
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* storage off */ } },
  };

  /* Element builder: values always go in as text, never markup. */
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k === "style") el.style.cssText = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : String(v));
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid == null || kid === false) continue;
      el.append(kid instanceof Node ? kid : String(kid));
    }
    return el;
  }
  const put = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false));
  const add = (el, ...kids) => el.append(...kids.flat(Infinity).filter((k) => k != null && k !== false));
  const safeUrl = (u) => (typeof u === "string" && /^https?:\/\//.test(u) ? u : null);
  const link = (href, text, cls) => h("a", { href: safeUrl(href), target: "_blank", rel: "noopener", class: cls }, text);
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return null; } };
  const wikiUrl = (t) => "https://en.wikipedia.org/wiki/" + encodeURIComponent(String(t).replace(/ /g, "_"));
  const searchUrl = (q) => "https://duckduckgo.com/?q=" + encodeURIComponent(q);
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- small drawings (fixed shapes, no loaded data) ---------- */
  const NS = "http://www.w3.org/2000/svg";
  function svg(viewBox, parts, label) {
    const s = document.createElementNS(NS, "svg");
    s.setAttribute("viewBox", viewBox);
    if (label) { s.setAttribute("role", "img"); s.setAttribute("aria-label", label); } else s.setAttribute("aria-hidden", "true");
    for (const [tag, attrs] of parts) {
      const e = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
      s.append(e);
    }
    return s;
  }
  const rays = (cx, cy, a, b) => Array.from({ length: 8 }, (_, i) => {
    const t = (i * Math.PI) / 4, c = Math.cos(t), s = Math.sin(t);
    return `M${(cx + a * c).toFixed(1)} ${(cy + a * s).toFixed(1)}L${(cx + b * c).toFixed(1)} ${(cy + b * s).toFixed(1)}`;
  }).join("");
  const SUN = (cx, cy, r) => [["path", { d: rays(cx, cy, r + 3, r + 7), stroke: "var(--sun)", "stroke-width": 2.6, "stroke-linecap": "round", fill: "none" }], ["circle", { cx, cy, r, fill: "var(--sun)" }]];
  const MOON = (dx, dy) => [["path", { d: "M27 8a15 15 0 1 0 13 23a12 12 0 0 1-13-23z", fill: "#f2d675", transform: `translate(${dx} ${dy})` }]];
  const CLOUD = (dx, dy, sc) => [["path", { d: "M14 38h22a8 8 0 0 0 1-15.9A11 11 0 0 0 15.8 20 9 9 0 0 0 14 38z", fill: "var(--cloud)", transform: `translate(${dx} ${dy}) scale(${sc})` }]];
  const FLAKES = [[15, 41], [24, 44], [33, 41]].map(([x, y]) => ["path", { d: `M${x - 3} ${y}h6M${x} ${y - 3}v6M${x - 2.1} ${y - 2.1}l4.2 4.2M${x - 2.1} ${y + 2.1}l4.2-4.2`, stroke: "var(--flake)", "stroke-width": 1.8, "stroke-linecap": "round" }]);
  const DROPS = (xs) => [["path", { d: xs.map((x) => `M${x} 38l-2.5 6`).join(""), stroke: "var(--rain)", "stroke-width": 2.6, "stroke-linecap": "round" }]];
  const WX = {
    clear: (n) => (n ? MOON(-3, 1) : SUN(24, 24, 9)),
    partly: (n) => [...(n ? MOON(-9, -5) : SUN(17, 16, 7)), ...CLOUD(4, 2, 0.95)],
    mostly: (n) => [...(n ? MOON(-11, -8) : SUN(15, 13, 6)), ...CLOUD(0, 0, 1)],
    cloud: () => [...CLOUD(-6, -4, 0.8), ...CLOUD(3, 3, 0.95)],
    rain: () => [...CLOUD(0, -9, 1), ...DROPS([18, 26, 34])],
    snow: () => [...CLOUD(0, -10, 1), ...FLAKES],
    mix: () => [...CLOUD(0, -9, 1), ...DROPS([18, 34]), FLAKES[1]],
    storm: () => [...CLOUD(0, -10, 1), ["path", { d: "M26 30l-7 10h6l-3 8 10-12h-6l3-6z", fill: "var(--sun)" }]],
    fog: () => [["path", { d: "M8 18h30M12 26h28M8 34h30", stroke: "var(--cloud)", "stroke-width": 3.4, "stroke-linecap": "round" }]],
    wind: () => [["path", { d: "M6 18h25a5 5 0 1 0-5-5M6 26h33a5 5 0 1 1-5 5M6 34h18", stroke: "var(--cloud)", "stroke-width": 3.2, "stroke-linecap": "round", fill: "none" }]],
  };
  const wxIcon = (kind, night, label) => svg("0 0 48 48", (WX[kind] || WX.cloud)(!!night), label || null);
  const MOUNTAIN = () => svg("0 0 200 90", [["path", { d: "M0 90 L58 30 L92 62 L128 18 L200 90 Z", fill: "#3d6d98" }], ["path", { d: "M128 18 L146 37 L136 34 L128 41 L119 33 L112 36 Z", fill: "#fff" }], ["path", { d: "M58 30 L72 44 L63 42 L56 47 L49 39 Z", fill: "#fff" }]]);
  const playIcon = () => svg("0 0 24 24", [["path", { d: "M8 5v14l11-7z", fill: "currentColor" }]]);

  /* ---------- formatting ---------- */
  const todayStr = () => new Date().toLocaleDateString("en-CA");
  const has = (v) => typeof v === "number" && Number.isFinite(v);
  function inch(v) {
    if (!has(v)) return "–";
    if (v < 0.05) return "0″";
    if (v < 10) return (Math.round(v * 10) / 10).toString() + "″";
    return Math.round(v) + "″";
  }
  function snowText(s) {
    if (!s || !(s[1] >= 0.05)) return "";
    const f = (v) => (v >= 10 || Number.isInteger(v) ? String(Math.round(v)) : (Math.round(v * 10) / 10).toString());
    if (s[0] < 0.05) return s[1] <= 0.5 ? "<½″" : s[1] <= 1 ? "<1″" : `up to ${f(s[1])}″`;
    return s[0] === s[1] ? `${f(s[0])}″` : `${f(s[0])}–${f(s[1])}″`;
  }
  function dateOnly(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || "");
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  }
  function when(v) {
    if (!v) return "";
    const d = new Date(v);
    if (isNaN(d)) return String(v);
    const t = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    const ds = d.toLocaleDateString("en-CA");
    if (ds === todayStr()) return "today " + t;
    const y = new Date(); y.setDate(y.getDate() - 1);
    if (ds === y.toLocaleDateString("en-CA")) return "yesterday " + t;
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) + ", " + t;
  }
  const longDate = (v) => new Date(v).toLocaleDateString(undefined, { month: "long", day: "numeric" });
  function ago(iso) {
    const t = Date.parse(iso || "");
    if (!Number.isFinite(t)) return "";
    const mins = Math.round((Date.now() - t) / 60000);
    if (mins < 60) return mins <= 1 ? "just now" : `${mins} min ago`;
    const hrs = Math.round(mins / 60);
    if (hrs < 24) return `${hrs} hour${hrs === 1 ? "" : "s"} ago`;
    const y = new Date(); y.setDate(y.getDate() - 1);
    const d = new Date(t);
    return d.toLocaleDateString("en-CA") === y.toLocaleDateString("en-CA") ? "yesterday" : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }
  const listAnd = (xs) => (xs.length < 2 ? xs.join("") : xs.slice(0, -1).join(", ") + " and " + xs[xs.length - 1]);
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + "s"}`;

  /* ---------- the directory ---------- */
  const ALL = D.resorts;
  const BY = new Map(ALL.map((r) => [r.id, r]));
  const SN = D.states;
  const tileName = (r) => r.sn || r.n;
  const placeOf = (r) => [r.c, SN[r.s] || r.s].filter(Boolean).join(", ");
  const otsPage = (r, page) => (r.rg ? `https://www.onthesnow.com/${r.rg}/${r.id}/${page}` : null);
  const openSkiMap = (r) => `https://openskimap.org/?fallback_camera=13/${r.la}/${r.lo}`;
  const camsUrl = (r) => r.cu || otsPage(r, "webcams");
  const reportUrl = (r) => r.rp || otsPage(r, "skireport");
  const trailUrl = (r) => r.tp || (r.tm ? otsPage(r, "trailmap") : null);
  const OWNERS = new Map();
  for (const r of ALL) if (r.own) OWNERS.set(r.own.n, (OWNERS.get(r.own.n) || 0) + 1);
  const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['’.]/g, "").replace(/[^a-z0-9]+/g, " ").replace(/\bmount\b/g, "mt").trim();
  const HAY = new Map(ALL.map((r) => [r.id, " " + norm([r.n, r.sn, ...(r.al || []), r.c, r.s, SN[r.s], r.own?.n].join(" ")) + " "]));
  const matches = (r, toks) => toks.every((t) => HAY.get(r.id).includes(" " + t));

  /* ---------- state ---------- */
  const state = {
    view: "map", from: "map", selected: null, data: null, dataErr: null,
    q: "", fState: "", fOwner: "", sort: { k: "name", dir: 1 }, page: 150,
    snowMode: ["24h", "72h", "season"].includes(store.get(K.snowMode)) ? store.get(K.snowMode) : "24h", snowPin: null, snowStack: [], snowAllOpen: false, snowStatesOpen: false,
    newsFilter: store.get(K.news) === "alps" ? "alps" : "all",
    wx: {}, wxErr: {}, valley: null, valleyErr: null, valleyBusy: false, valleyDay: null,
  };
  const snowData = () => state.data?.snow || null;

  /* ---------- snowfall: NOAA's analysis at each ski area ---------- */
  const SNOW_MODES = [
    { k: "24h", label: "Last 24 hours", what: "in the last 24 hours", bins: [1, 3, 6, 12], i: 0 },
    { k: "72h", label: "Last 3 days", what: "in the last 3 days", bins: [2, 6, 12, 24], i: 2 },
    { k: "season", label: "Season so far", what: "this season", bins: [6, 24, 60, 120], i: 3 },
  ];
  const modeOf = (k) => SNOW_MODES.find((m) => m.k === k) || SNOW_MODES[0];
  const snowOf = (id) => snowData()?.v?.[id] || null;
  const snowVal = (id, k) => { const v = snowOf(id)?.[modeOf(k).i]; return has(v) ? v : null; };
  const SNOW_IDS = ALL.map((r) => r.id);
  const BY_STATE = new Map();
  for (const r of ALL) { if (!BY_STATE.has(r.s)) BY_STATE.set(r.s, []); BY_STATE.get(r.s).push(r.id); }
  const ABBR = Object.fromEntries(Object.entries(SN).map(([a, n]) => [n, a]));
  const sv = (tag, attrs, ...kids) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(k, String(v));
    for (const c of kids.flat(Infinity)) if (c != null) e.append(c);
    return e;
  };
  function binOf(v, m) {
    if (!has(v)) return "nr";
    if (v < 0.05) return "z";
    const i = m.bins.findIndex((b) => v < b);
    return "b" + (i === -1 ? 4 : i);
  }
  const withState = (r) => { const n = tileName(r), st = SN[r.s] || r.s; return n.includes(st) ? n : `${n}, ${st}`; };
  const byVal = (a, b) => b.v - a.v || tileName(BY.get(a.id)).localeCompare(tileName(BY.get(b.id)));
  const noEstimate = (s) => (s === "AK" ? "NOAA’s analysis doesn’t cover Alaska" : "No estimate");
  function stateSnow(s, k) {
    const ids = BY_STATE.get(s) || [];
    const rows = [], none = [];
    for (const id of ids) { const v = snowVal(id, k); if (has(v)) rows.push({ id, v }); else none.push(id); }
    rows.sort(byVal);
    return { s, n: SN[s] || s, ids, rows, none, avg: rows.length ? rows.reduce((a, x) => a + x.v, 0) / rows.length : null };
  }
  // Only states with a ski area (the directory's state list can hold one whose only ski area was removed).
  const statesFor = (k) => Object.keys(SN).filter((s) => BY_STATE.has(s)).map((s) => stateSnow(s, k));
  const stateCls = (x, m) => (!x ? "nsa" : has(x.avg) ? binOf(x.avg, m) : "nr");
  const seasonWhat = () => (snowData()?.season ? `since ${longDate(snowData().season)}` : "this season");
  const whatOf = (m) => (m.k === "season" ? seasonWhat() : m.what);

  function snowScale(m) {
    const b = m.bins;
    const steps = [["z", "None"], ["b0", `Under ${b[0]}″`], ["b1", `${b[0]}–${b[1]}″`], ["b2", `${b[1]}–${b[2]}″`], ["b3", `${b[2]}–${b[3]}″`], ["b4", `${b[3]}″ or more`]];
    const z = !!state.snowPin;
    return h("div", { class: "scale" },
      h("p", { class: "sct", text: z ? `New snow at each ski area, ${m.label.toLowerCase()}` : `Average new snow at each state’s ski areas, ${m.label.toLowerCase()}` }),
      h("div", { class: "scrow" },
        h("ul", { class: "steps", "aria-label": "Color scale" }, steps.map(([c, t]) => h("li", {}, h("span", { class: "sw " + c }), h("span", { text: t })))),
        h("ul", { class: "steps other", "aria-label": "Other shades" },
          h("li", {}, h("span", { class: "sw nr" + (z ? " dot" : "") }), h("span", { text: "No estimate (Alaska)" })),
          z ? null : h("li", {}, h("span", { class: "sw nsa" }), h("span", { text: "No ski areas" })))));
  }
  function renderSnow() {
    const el = $("snow");
    if (!MAPD) { put(el, h("p", { text: "The map didn’t load. Reload the page to try again." })); return; }
    const m = modeOf(state.snowMode);
    const sts = statesFor(m.k);
    const byS = new Map(sts.map((x) => [x.s, x]));
    const rows = sts.flatMap((x) => x.rows);
    const snowyS = sts.filter((x) => has(x.avg) && x.avg >= 0.05).sort((a, b) => b.avg - a.avg || a.n.localeCompare(b.n));
    const top = rows.filter((x) => x.v >= 0.05).sort(byVal)[0];
    if (state.snowPin && !byS.has(state.snowPin)) { state.snowPin = null; state.snowStack = []; }
    const sd = snowData();
    const sum = !sd ? (state.dataErr ? "The snowfall estimate didn’t load. Reload the page to try again." : "Loading the snowfall…")
      : !snowyS.length ? `By NOAA’s estimate, no snow fell at any ski area ${whatOf(m)}.`
        : `Snow fell at ski areas in ${plural(snowyS.length, "state")} ${whatOf(m)}. Most on average: ` +
          listAnd(snowyS.slice(0, 3).map((x) => `${x.n} ${inch(x.avg)}`)) + `. Most at one ski area: ${withState(BY.get(top.id))}, ${inch(top.v)}.`;
    const src = sd ? `NOAA’s National Snowfall Analysis, to ${when(sd.at)}${m.k === "season" && sd.season ? `, since ${longDate(sd.season)}` : ""}. Estimates for each ski area’s location.` : "";
    const map = sv("svg", { viewBox: `0 0 ${MAPD.w} ${MAPD.h}`, role: "img", "aria-label": `Map of the US with each state shaded by the average new snow at its ski areas ${whatOf(m)}. ${sum} The lists and tables below give every value.` },
      sv("defs", {}, sv("filter", { id: "dotHalo", x: "-60%", y: "-60%", width: "220%", height: "220%", primitiveUnits: "objectBoundingBox" }, sv("feDropShadow", { dx: 0, dy: 0, stdDeviation: 0.14, "flood-color": "#000", "flood-opacity": 0.55 })), sv("pattern", { id: "snowHatch", class: "hatch", patternUnits: "userSpaceOnUse", width: 6, height: 6, patternTransform: "rotate(45)" },
        sv("rect", { width: 6, height: 6 }), sv("line", { x1: 1.5, y1: 0, x2: 1.5, y2: 6 }))),
      sv("g", { class: "states" }, MAPD.states.map((st) => {
        const a = ABBR[st.n] || null;
        return sv("path", { d: st.d, class: stateCls(a && byS.get(a), m), "data-n": st.n, "data-s": a });
      })),
      sv("g", { class: "hl" }, sv("path", { class: "pin" }), sv("path", { class: "hov" })),
      sv("g", { class: "grp" }),
      sv("g", { class: "rs" }),
      sv("g", { class: "labels" }));
    const tip = h("div", { class: "tip stip", "aria-hidden": "true", hidden: true });
    const back = h("button", { class: "mback", type: "button", onclick: () => (state.snowStack.length ? popArea() : pinState(null)) }, "← All states");
    const box = h("div", { class: "mapbox" }, map, tip, back);
    box._m = m;
    box._byS = byS;
    box.addEventListener("pointermove", stateHover);
    box.addEventListener("pointerleave", () => stateHoverOff(box));
    box.addEventListener("pointerdown", (e) => { box._ptype = e.pointerType; });
    box.addEventListener("click", (e) => mapClick(box, e));
    const detS = h("details", { class: "snowall", open: state.snowStatesOpen || null }, h("summary", { text: `Every state’s average (${byS.size})` }));
    detS.addEventListener("toggle", () => { state.snowStatesOpen = detS.open; if (detS.open) fillStateTable(detS); });
    const det = h("details", { class: "snowall", open: state.snowAllOpen || null }, h("summary", { text: `Every ski area’s snowfall (${rows.length})` }));
    det.addEventListener("toggle", () => { state.snowAllOpen = det.open; if (det.open) fillSnowTable(det); });
    put(el,
      h("div", { class: "lhead" }, h("h2", { text: `Where it’s snowing: ${m.label.toLowerCase()}` }), h("p", { class: "src", text: src })),
      h("p", { class: "sum", text: sum }),
      h("div", { class: "snowgrid" },
        h("figure", { class: "panel usmap" }, box, snowScale(m), h("p", { class: "src mcap", text: mapCaption(m) }), topoCredit()),
        snowAside(m, sts)),
      detS, det);
    if (detS.open) fillStateTable(detS);
    if (det.open) fillSnowTable(det);
    setPinOutline(box);
    setZoom(box, false);
  }
  const topoCredit = () => window.SnowTopo ? h("p", { class: "src tcred", hidden: true }, "Topographic map: ", link(SnowTopo.CREDIT_URL, SnowTopo.CREDIT), ".") : null;
  const mapCaption = (m) => {
    const x = state.snowPin ? SN[state.snowPin] || state.snowPin : null;
    const crowd = " Where ski areas sit too close together to name, a dashed box gathers them: click it to zoom in on those mountains.";
    if (curArea()) return `Each dot is a ski area, colored by its new snow ${whatOf(m)}. Point at a dot for its numbers or click it to open the resort.${crowd}`;
    if (x) return `Each dot is one of ${x}’s ski areas, colored by its new snow ${whatOf(m)}. Point at a dot for its numbers, click it to open the resort, or click another state to move there.${crowd}`;
    return `Each state’s color is the average new snow at its ski areas ${whatOf(m)}, by NOAA’s estimate. Point at a state to see every ski area’s snowfall, or click it to zoom in. Alaska is shown smaller, bottom left.`;
  };
  function resortItem(x, i, sub) {
    const r = BY.get(x.id);
    return h("li", {}, h("button", { type: "button", onclick: () => select(x.id) },
      h("span", { class: "rk", text: String(i + 1) }), h("span", { class: "nm" }, tileName(r), sub ? h("small", { text: sub }) : null), h("span", { class: "v", text: inch(x.v) })));
  }
  // A ranked list of ski areas whose rows light up their dots on the map.
  function litList(rows, sub) {
    return h("ol", { class: "sres" }, rows.map((r, i) => {
      const li = resortItem(r, i, sub(r));
      const lit = (on) => { const box = document.querySelector("#snow .mapbox"); if (box) markOn(box, on ? r.id : null); };
      li.addEventListener("pointerenter", () => lit(true));
      li.addEventListener("pointerleave", () => lit(false));
      li.addEventListener("focusin", () => lit(true));
      li.addEventListener("focusout", () => lit(false));
      return li;
    }));
  }
  function snowAside(m, sts) {
    const pin = state.snowPin ? sts.find((x) => x.s === state.snowPin) : null;
    const snowyS = sts.filter((x) => has(x.avg) && x.avg >= 0.05).sort((a, b) => b.avg - a.avg || a.n.localeCompare(b.n));
    const snowyR = sts.flatMap((x) => x.rows).filter((x) => x.v >= 0.05).sort(byVal);
    const empty = sts.some((x) => x.rows.length) ? "No snow anywhere for this period." : "Nothing to show yet.";
    return h("aside", { class: "panel toplist", "aria-label": curArea() ? `Ski areas in ${curArea().name}` : pin ? `Ski areas in ${pin.n}` : "Most snow" },
      curArea() ? areaPanel(curArea(), m) : pin ? statePanel(pin, m) : [
        h("h3", { text: "Most snow by state" }),
        snowyS.length ? h("ol", {}, snowyS.slice(0, 8).map((x, i) => h("li", {}, h("button", { type: "button", onclick: () => pinState(x.s) },
          h("span", { class: "rk", text: String(i + 1) }), h("span", { class: "nm" }, x.n, h("small", { text: `average of ${plural(x.rows.length, "ski area")}` })), h("span", { class: "v", text: inch(x.avg) })))))
          : h("p", { class: "src", text: empty }),
        snowyR.length ? [h("h3", { class: "h3b", text: "Most at one ski area" }), h("ol", {}, snowyR.slice(0, 5).map((x, i) => resortItem(x, i, SN[BY.get(x.id).s])))] : null,
      ],
      chamCard());
  }
  function statePanel(x, m) {
    const none = x.none.map((id) => tileName(BY.get(id)));
    return h("div", { class: "spanel" },
      h("div", { class: "sphead" }, h("h3", { text: x.n }), h("button", { class: "lnk", type: "button", onclick: () => pinState(null) }, "All states")),
      h("p", { class: "src", text: has(x.avg) ? `${inch(x.avg)} on average ${whatOf(m)} at ${plural(x.rows.length, "ski area")}.` : `${noEstimate(x.s)} for its ${plural(x.ids.length, "ski area")}.` }),
      h("div", { class: "areasnav", hidden: true }),
      x.rows.length ? litList(x.rows, (r) => BY.get(r.id).c || "") : null,
      none.length && x.rows.length ? h("p", { class: "src", text: `No estimate: ${listAnd(none)}.` }) : null);
  }
  function areaPanel(a, m) {
    const up = state.snowStack.length > 1 ? state.snowStack[state.snowStack.length - 2].name : SN[state.snowPin] || state.snowPin;
    const rows = a.ids.map((id) => ({ id, v: snowVal(id, m.k) })).filter((x) => has(x.v)).sort(byVal);
    const avg = rows.length ? rows.reduce((s, x) => s + x.v, 0) / rows.length : null;
    return h("div", { class: "spanel" },
      h("div", { class: "sphead" }, h("h3", { text: a.name }), h("button", { class: "lnk", type: "button", onclick: popArea }, up)),
      h("p", { class: "src", text: `${plural(a.ids.length, "ski area")}${has(avg) ? `: ${inch(avg)} on average ${whatOf(m)}` : ""}.` }),
      h("div", { class: "areasnav", hidden: true }),
      rows.length ? litList(rows, (r) => { const s = BY.get(r.id); return [s.c, s.s !== state.snowPin ? SN[s.s] : null].filter(Boolean).join(", "); }) : null);
  }
  function chamCard() {
    return h("div", { class: "chamcard" },
      h("h3", { text: "Chamonix, France" }),
      h("p", { text: "Which of the valley’s ski areas has the best snow today and the next two days, from Météo-France’s forecast." }),
      h("a", { class: "btn", href: "#chamonix" }, "Where to ride in the valley"));
  }
  function pinState(s) {
    state.snowPin = s || null;
    state.snowStack = [];
    refreshMapSide();
  }
  function pushArea(g) {
    state.snowStack.push({ name: g.name, ids: g.ids });
    refreshMapSide();
  }
  function popArea() {
    state.snowStack.pop();
    refreshMapSide();
  }
  const curArea = () => state.snowStack[state.snowStack.length - 1] || null;
  // After a state or mountain area is picked: the list beside the map, the scale, the caption, then the glide.
  function refreshMapSide() {
    const box = document.querySelector("#snow .mapbox");
    if (!box) return;
    document.querySelector("#snow .toplist")?.replaceWith(snowAside(box._m, [...box._byS.values()]));
    document.querySelector("#snow .usmap .scale")?.replaceWith(snowScale(box._m));
    const cap = document.querySelector("#snow .usmap .mcap");
    if (cap) cap.textContent = mapCaption(box._m);
    box._tapped = null;
    stateHoverOff(box);
    setPinOutline(box);
    setZoom(box, true);
  }
  const POS = new Map();
  const posOf = (id) => {
    if (!POS.has(id)) { const r = BY.get(id); POS.set(id, MAPD && has(r?.la) && has(r?.lo) ? MAPD.project(r.lo, r.la, r.s) : null); }
    return POS.get(id);
  };
  // The smallest part of the map a zoom shows (about 30 km across), so close neighbors don't zoom in forever.
  const MIN_VIEW = () => MAPD.w / 150;
  function fitBox(x0, y0, x1, y1, pad, min) {
    const W = MAPD.w, H = MAPD.h, ar = W / H;
    let vw = x1 - x0 + 2 * pad, vh = y1 - y0 + 2 * pad;
    if (vw / vh > ar) vh = vw / ar; else vw = vh * ar;
    if (vw < min) { vw = min; vh = vw / ar; }
    return [(x0 + x1) / 2 - vw / 2, (y0 + y1) / 2 - vh / 2, vw, vh];
  }
  // The part of the map to show: all of it, the picked state and its ski areas, or a mountain area.
  function zoomBox(box, s) {
    const p = s && box.querySelector(`.states path[data-s="${s}"]`);
    if (!p) return [0, 0, MAPD.w, MAPD.h];
    const a = curArea();
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const grow = (q) => { if (q) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); } };
    if (a) {
      for (const id of a.ids) grow(posOf(id));
      return fitBox(x0, y0, x1, y1, Math.max(x1 - x0, y1 - y0) * 0.16 + MIN_VIEW() * 0.08, MIN_VIEW());
    }
    const bb = p.getBBox();
    grow([bb.x, bb.y]); grow([bb.x + bb.width, bb.y + bb.height]);
    for (const id of BY_STATE.get(s) || []) grow(posOf(id));
    // A small state still shows its neighbors (at least a ninth of the map's width).
    return fitBox(x0, y0, x1, y1, Math.max(x1 - x0, y1 - y0) * 0.07 + 8, MAPD.w / 9);
  }
  // The topographic map under the zoomed snow map (topo.js), its tiles loaded from USGS by the browser.
  let topoLoad = null;
  function topoFor(box) {
    if (box._topo || !window.SnowTopo || !MAPD.unproject) return box._topo || null;
    const svgEl = box.querySelector("svg"), cv = h("canvas", { class: "topo", "aria-hidden": "true" });
    box.insertBefore(cv, svgEl);
    box._topo = SnowTopo.create({ map: MAPD, svg: svgEl, canvas: cv, load: (topoLoad ??= SnowTopo.loader(SnowTopo.url)), onShow: (on) => {
      box.classList.toggle("topo", on);
      const cr = box.closest(".usmap")?.querySelector(".tcred");
      if (cr) cr.hidden = !on;
    } });
    return box._topo;
  }
  function setZoom(box, animate) {
    const svgEl = box.querySelector("svg"), to = zoomBox(box, state.snowPin);
    const vb = svgEl.viewBox.baseVal, from = [vb.x, vb.y, vb.width, vb.height];
    const a = curArea();
    box.classList.toggle("zoomed", !!state.snowPin);
    topoFor(box)?.hide(!!state.snowPin);
    const back = box.querySelector(".mback");
    back.hidden = !state.snowPin;
    back.textContent = !a ? "← All states" : "← " + (state.snowStack.length > 1 ? state.snowStack[state.snowStack.length - 2].name : SN[state.snowPin] || state.snowPin);
    for (const q of box.querySelectorAll(".states path.on")) q.classList.remove("on");
    if (state.snowPin) box.querySelector(`.states path[data-s="${state.snowPin}"]`)?.classList.add("on");
    for (const sel of [".rs", ".grp", ".labels"]) box.querySelector(sel).replaceChildren();
    box._marks = [];
    box._groups = [];
    cancelAnimationFrame(box._anim || 0);
    box._anim = 0;
    const done = () => { svgEl.setAttribute("viewBox", to.map((v) => v.toFixed(2)).join(" ")); box._anim = 0; drawSnowLabels(); if (state.snowPin) topoFor(box)?.show(state.snowPin); };
    if (!animate || from.every((v, i) => Math.abs(v - to[i]) < 0.01) || reduced()) { requestAnimationFrame(done); return; }
    const t0 = performance.now();
    const step = (t) => {
      const u = Math.min(1, (t - t0) / 420), e = u < 0.5 ? 4 * u * u * u : 1 - ((2 - 2 * u) ** 3) / 2;
      if (u >= 1) { done(); return; }
      svgEl.setAttribute("viewBox", from.map((v, i) => (v + (to[i] - v) * e).toFixed(3)).join(" "));
      box._anim = requestAnimationFrame(step);
    };
    box._anim = requestAnimationFrame(step);
  }
  function ptOf(box, e) {
    const svgEl = box.querySelector("svg"), b = svgEl.getBoundingClientRect();
    if (!b.width) return null;
    const vb = svgEl.viewBox.baseVal, k = vb.width / b.width;
    return { x: vb.x + (e.clientX - b.left) * k, y: vb.y + (e.clientY - b.top) * k, k };
  }
  function markAt(box, pt) {
    let best = null, bd = 14 * pt.k;
    for (const r of box._marks || []) { const d = Math.hypot(r.x - pt.x, r.y - pt.y); if (d < bd) { bd = d; best = r; } }
    return best;
  }
  function markOn(box, id) {
    for (const c of box.querySelectorAll(".rs .on")) c.classList.remove("on");
    const c = id && box.querySelector(`.rs circle[data-id="${CSS.escape(id)}"]`);
    if (c) { c.classList.add("on"); c.parentNode.append(c); }
  }
  function resortTip(r, m, touch) {
    const s = BY.get(r.id);
    return [h("b", { text: tileName(s) }),
      has(r.v) ? h("span", { class: "tv" }, inch(r.v), h("small", { text: ` new snow ${whatOf(m)}` })) : h("span", { class: "tm", text: noEstimate(s.s) }),
      h("span", { class: "tm", text: placeOf(s) }),
      h("span", { class: "tm", text: touch ? "Tap again to open it" : "Click to open it" })];
  }
  function markHover(box, r, e) {
    const tip = box.querySelector(".tip");
    box.style.cursor = "pointer";
    box.querySelector(".hl .hov").removeAttribute("d");
    groupOn(box, null);
    if (box._hover !== "r:" + r.id || tip.hidden) {
      box._hover = "r:" + r.id;
      markOn(box, r.id);
      put(tip, resortTip(r, box._m, box._ptype === "touch"));
      tip.hidden = false;
    }
    placeTip(box, tip, e);
  }
  function setPinOutline(box) {
    const pin = box.querySelector(".hl .pin");
    const src = state.snowPin && box.querySelector(`.states path[data-s="${state.snowPin}"]`);
    if (src) pin.setAttribute("d", src.getAttribute("d")); else pin.removeAttribute("d");
  }
  function stateAt(box, e) {
    let p = e.target?.closest?.(".states path") || null;
    if (!p) {
      const pt = ptOf(box, e);
      if (!pt) return null;
      const { x: px, y: py, k } = pt;
      let bd = 12 * k;
      for (const q of box.querySelectorAll(".states path[data-s]")) {
        const bb = q._bb || (q._bb = q.getBBox());
        if (Math.max(bb.x - px, px - bb.x - bb.width) > bd || Math.max(bb.y - py, py - bb.y - bb.height) > bd) continue;
        if (!q._pts) {
          const L = q.getTotalLength(), n = Math.min(3000, Math.ceil(L / 3));
          q._pts = Array.from({ length: n }, (_, i) => { const pt2 = q.getPointAtLength((i * L) / n); return [pt2.x, pt2.y]; });
        }
        for (const [x, y] of q._pts) { const d = Math.hypot(x - px, y - py); if (d < bd) { bd = d; p = q; } }
      }
    }
    return p ? { el: p, s: p.dataset.s || null, n: p.dataset.n } : null;
  }
  function stateTip(x, name, m, max) {
    if (!x) return [h("b", { text: name }), h("span", { class: "tm", text: "No ski areas" })];
    const out = [h("b", { text: x.n })];
    if (has(x.avg)) {
      out.push(h("span", { class: "tv" }, inch(x.avg), h("small", { text: ` average ${whatOf(m)}` })),
        h("span", { class: "tm", text: `Across ${plural(x.rows.length, "ski area")}` }),
        h("ol", { class: "tl" }, x.rows.slice(0, max).map((r) => h("li", {}, h("span", { class: "tn", text: tileName(BY.get(r.id)) }), h("span", { class: "tvv", text: inch(r.v) })))));
      const more = x.rows.length - max;
      if (more > 0) out.push(h("span", { class: "tm", text: `and ${more} more: click the state to zoom in on them all` }));
    } else out.push(h("span", { class: "tm", text: `${noEstimate(x.s)} (${plural(x.ids.length, "ski area")})` }));
    return out;
  }
  function stateHoverOff(box) {
    box._hover = null;
    box.style.cursor = "";
    box.querySelector(".tip").hidden = true;
    box.querySelector(".hl .hov").removeAttribute("d");
    markOn(box, null);
    groupOn(box, null);
  }
  function stateHover(e) {
    const box = e.currentTarget;
    if (box._anim) return;
    if (state.snowPin) {
      const pt = ptOf(box, e);
      const g = pt && groupAt(box, pt);
      if (g) { groupHover(box, g, e); return; }
      const r = pt && markAt(box, pt);
      if (r) { markHover(box, r, e); return; }
      if (curArea()) { stateHoverOff(box); return; }
    }
    const t = stateAt(box, e);
    if (!t || (state.snowPin && t.s === state.snowPin)) { stateHoverOff(box); return; }
    markOn(box, null);
    groupOn(box, null);
    const tip = box.querySelector(".tip");
    const x = t.s ? box._byS.get(t.s) : null;
    box.style.cursor = x ? "pointer" : "";
    if (box._hover !== t.n || tip.hidden) {
      box.querySelector(".hl .hov").setAttribute("d", t.el.getAttribute("d"));
      put(tip, stateTip(x, t.n, box._m, box.clientWidth < 600 ? 5 : 10));
      tip.hidden = false;
      box._hover = t.n;
    }
    placeTip(box, tip, e);
  }
  function mapClick(box, e) {
    if (e.target.closest?.(".mback") || box._anim) return;
    const zoomable = (x) => !!x?.s && (box._byS.get(x.s)?.ids.length || 0) > 0;
    if (state.snowPin) {
      const pt = ptOf(box, e);
      const g = pt && groupAt(box, pt);
      if (g) { pushArea(g); return; }
      const r = pt && markAt(box, pt);
      if (r) {
        // On a touch screen the first tap shows the ski area's numbers and the second opens it.
        if (box._ptype === "touch" && box._tapped !== r.id) { box._tapped = r.id; markHover(box, r, e); return; }
        select(r.id);
        return;
      }
      box._tapped = null;
      if (curArea()) return;
      const t = stateAt(box, e);
      if (t?.s === state.snowPin) return;
      pinState(zoomable(t) ? t.s : null);
      return;
    }
    const t = stateAt(box, e);
    if (zoomable(t)) pinState(t.s);
  }
  function placeTip(box, tip, e) {
    const b = box.getBoundingClientRect();
    const sx = e.clientX - b.left, sy = e.clientY - b.top, tw = tip.offsetWidth, th = tip.offsetHeight;
    let left = sx + 18;
    if (left + tw > b.width - 4) left = Math.max(4, sx - 18 - tw);
    const top = Math.max(4, Math.min(b.height - th - 4, sy - th / 2));
    tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }
  function innerPoint(p) {
    if (p._ip !== undefined) return p._ip;
    const bb = p.getBBox(), N = 28, sx = bb.width / N, sy = bb.height / N, inside = [], outside = [];
    for (let i = -1; i <= N + 1; i++) for (let j = -1; j <= N + 1; j++) {
      const x = bb.x + i * sx, y = bb.y + j * sy;
      (i >= 0 && j >= 0 && i <= N && j <= N && p.isPointInFill(new DOMPoint(x, y)) ? inside : outside).push([x, y]);
    }
    let best = null;
    for (const [x, y] of inside) {
      let d = Infinity;
      for (const [ox, oy] of outside) { const q = (ox - x) ** 2 + (oy - y) ** 2; if (q < d) d = q; }
      if (!best || d > best.r) best = { x, y, r: d };
    }
    if (best) best.r = Math.sqrt(best.r);
    return (p._ip = best);
  }
  function drawSnowLabels() {
    const box = document.querySelector("#snow .mapbox");
    if (!box || state.view !== "map" || box._anim) return;
    const map = box.querySelector("svg"), wpx = map.getBoundingClientRect().width;
    if (!wpx) return;
    const k = map.viewBox.baseVal.width / wpx, fs = 13.5 * k, lab = map.querySelector(".labels");
    lab.replaceChildren();
    if (state.snowPin) { drawResorts(box, k); return; }
    const top = [...box._byS.values()].filter((x) => has(x.avg) && x.avg >= 0.05).sort((a, b) => b.avg - a.avg).slice(0, wpx < 600 ? 3 : 5);
    for (const x of top) {
      const p = map.querySelector(`.states path[data-s="${x.s}"]`);
      const c = p && innerPoint(p);
      if (!c) continue;
      const text = `${x.s} ${inch(x.avg)}`, w = text.length * fs * 0.5;
      if (p.getBBox().width < w + 6 * k || c.r < fs * 0.75) continue;
      lab.append(sv("text", { x: c.x.toFixed(1), y: (c.y + fs * 0.35).toFixed(1), "text-anchor": "middle", "font-size": fs.toFixed(1), "stroke-width": (3.5 * k).toFixed(2) }, text));
    }
  }

  /* ---------- mountain areas: ski areas too close to name, gathered to zoom into ---------- */
  // Names for the groups: [name, longitude, latitude, reach in km]. A group takes the most specific name whose reach
  // covers at least three quarters of its ski areas (else 60%), never one from the levels above it and never one more
  // than three times the group's size; else "Around" the town of its middle ski area.
  const AREA_NAMES = [
    ["Lake Tahoe", -120.1, 39.1, 45], ["North Lake Tahoe & Truckee", -120.24, 39.27, 22], ["Donner Summit", -120.34, 39.32, 7], ["South Lake Tahoe", -120.0, 38.83, 28],
    ["Sierra Nevada", -119.9, 38.5, 230], ["Central Sierra", -119.35, 37.55, 60], ["Mammoth & June Lake", -119.06, 37.71, 15], ["Southern California", -117.4, 34.3, 75], ["San Gabriel Mountains", -117.78, 34.33, 22], ["Big Bear", -116.93, 34.23, 15],
    ["Mount Hood", -121.7, 45.35, 15], ["Snoqualmie Pass", -121.4, 47.4, 12], ["Cascades", -121.2, 47.6, 150], ["North Idaho", -116.4, 47.6, 110], ["Boise & McCall", -116.1, 44.25, 90], ["Western Montana", -113.3, 46.6, 220], ["McCall", -116.14, 44.85, 25], ["Sun Valley", -114.35, 43.68, 30], ["Bozeman & Big Sky", -111.15, 45.55, 45], ["Jackson Hole", -110.86, 43.62, 30],
    ["Salt Lake & Park City", -111.57, 40.6, 25], ["Cottonwood Canyons", -111.62, 40.6, 6], ["Park City", -111.5, 40.65, 5], ["Ogden Valley", -111.83, 41.31, 15], ["Logan", -111.65, 41.95, 15], ["Northern Utah", -111.7, 41.1, 110],
    ["Summit County", -106.0, 39.57, 22], ["Vail Valley", -106.45, 39.62, 12], ["Central Colorado", -106.15, 39.6, 70], ["Winter Park & the Front Range", -105.68, 39.88, 30], ["Steamboat Springs", -106.81, 40.47, 8],
    ["San Juan Mountains", -107.74, 37.79, 30], ["Aspen", -106.85, 39.2, 15], ["Enchanted Circle", -105.36, 36.55, 25], ["Anchorage", -149.6, 61.2, 50],
    ["Northern Michigan", -84.95, 45.2, 50], ["Detroit area", -83.6, 42.68, 35], ["Western Upper Peninsula", -89.2, 46.4, 110], ["Traverse City area", -85.8, 44.75, 45], ["Grand Rapids area", -85.6, 43.0, 45],
    ["Milwaukee area", -88.23, 43.3, 35], ["Wisconsin Dells", -89.69, 43.52, 25], ["Lake Geneva", -88.33, 42.62, 20], ["Twin Cities", -93.15, 44.85, 70], ["Northern Minnesota", -92.3, 47.3, 140], ["Southern Wisconsin", -89.0, 43.1, 120], ["Northern Wisconsin", -89.6, 45.7, 140], ["Chicago area", -88.2, 41.97, 40],
    ["White Mountains", -71.45, 44.12, 45], ["Mount Washington Valley", -71.17, 44.12, 18], ["Franconia & Lincoln", -71.65, 44.1, 15], ["Lakes Region", -71.35, 43.62, 25], ["Dartmouth & Sunapee", -72.15, 43.55, 30], ["Southern New Hampshire", -71.75, 43.06, 40],
    ["Northern Vermont", -72.8, 44.45, 50], ["Stowe & Smugglers’ Notch", -72.78, 44.55, 6], ["Mad River Valley", -72.91, 44.19, 6], ["Central Vermont", -72.8, 43.9, 45], ["Killington & Okemo", -72.76, 43.55, 22], ["Southern Vermont", -72.85, 43.25, 55], ["Northeast Kingdom", -71.95, 44.56, 15],
    ["Catskills", -74.35, 42.2, 45], ["Lake George", -73.74, 43.42, 25], ["Adirondacks", -74.1, 43.9, 110], ["Lake Placid area", -74.1, 44.3, 40], ["Central New York", -76.07, 42.7, 25], ["Finger Lakes", -77.3, 42.6, 30], ["Western New York", -78.2, 42.45, 90], ["Hudson Valley", -73.95, 41.45, 35],
    ["Western Maine", -70.6, 44.6, 90], ["Bethel", -70.75, 44.46, 15], ["Sugarloaf & Saddleback", -70.42, 45.0, 15], ["Aroostook", -68.15, 46.8, 50],
    ["Berkshires", -73.17, 42.42, 30], ["Boston area", -71.4, 42.45, 35], ["Central Connecticut", -72.95, 41.65, 35],
    ["Poconos", -75.45, 41.05, 55], ["Western Pennsylvania", -79.1, 40.4, 120], ["Laurel Highlands", -79.25, 40.1, 15], ["North Jersey", -74.3, 41.0, 30], ["High Country (Boone)", -81.77, 36.16, 15], ["Canaan Valley", -79.45, 39.05, 15],
  ];
  const km = (lo1, la1, lo2, la2) => { const R = 6371, r = Math.PI / 180, dl = (la2 - la1) * r, dn = (lo2 - lo1) * r, x = Math.sin(dl / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
  // A ski area's town as the directory has it, without a state code, ZIP code or county after it.
  const townOf = (r) => {
    const st = SN[r.s] || r.s, t = String(r.c || "").split(",")[0].replace(/\s*§.*$/, "").replace(new RegExp(`\\s+(${r.s})(\\s+\\d{5}(-\\d{4})?)?$`), "").trim();
    return t && t !== st ? t : "";
  };
  function areaName(ids, above) {
    const rs = ids.map((id) => BY.get(id));
    let diam = 0;
    for (const x of rs) for (const y of rs) diam = Math.max(diam, km(x.lo, x.la, y.lo, y.la));
    const cover = AREA_NAMES.filter(([n, , , reach]) => !above.includes(n) && reach <= Math.max(25, 3 * diam)).map(([n, x, y, reach]) => ({ n, reach, c: rs.filter((r) => km(r.lo, r.la, x, y) <= reach).length / rs.length }));
    for (const min of [0.75, 0.6]) {
      const best = cover.filter((x) => x.c >= min).sort((a, b) => a.reach - b.reach)[0];
      if (best) return best.n;
    }
    const lo = rs.reduce((a, r) => a + r.lo, 0) / rs.length, la = rs.reduce((a, r) => a + r.la, 0) / rs.length;
    const mid = rs.slice().sort((a, b) => km(lo, la, a.lo, a.la) - km(lo, la, b.lo, b.la)).find((r) => townOf(r));
    return mid ? `Around ${townOf(mid)}` : `${rs.length} ski areas`;
  }
  // Groups of three or more ski areas within 26 pixels of one of them, the most crowded first.
  function groupMarks(marks, k) {
    const R = 26 * k;
    const near = new Map(marks.map((a) => [a, marks.filter((b) => b !== a && Math.hypot(a.x - b.x, a.y - b.y) < R)]));
    const order = [...marks].sort((a, b) => near.get(b).length - near.get(a).length || a.id.localeCompare(b.id));
    const used = new Set(), groups = [];
    for (const a of order) {
      if (used.has(a)) continue;
      const mem = [a, ...near.get(a)].filter((x) => !used.has(x));
      if (mem.length < 3) continue;
      for (const x of mem) used.add(x);
      groups.push(mem);
    }
    return groups;
  }
  function groupAt(box, pt) {
    let best = null;
    for (const g of box._groups || []) {
      const pad = 3 * pt.k;
      if (pt.x >= g.x0 - pad && pt.x <= g.x1 + pad && pt.y >= g.y0 - pad && pt.y <= g.y1 + pad && (!best || (g.x1 - g.x0) * (g.y1 - g.y0) < (best.x1 - best.x0) * (best.y1 - best.y0))) best = g;
    }
    return best;
  }
  function groupOn(box, g) {
    for (const r of box.querySelectorAll(".grp rect.on")) r.classList.remove("on");
    if (g) box.querySelector(`.grp rect[data-g="${g.i}"]`)?.classList.add("on");
  }
  function groupTip(g, m, touch) {
    const rows = g.ids.map((id) => ({ id, v: snowVal(id, m.k) })).filter((x) => has(x.v)).sort(byVal);
    const avg = rows.length ? rows.reduce((s, x) => s + x.v, 0) / rows.length : null;
    return [h("b", { text: g.name }),
      has(avg) ? h("span", { class: "tv" }, inch(avg), h("small", { text: ` average ${whatOf(m)}` })) : null,
      h("span", { class: "tm", text: plural(g.ids.length, "ski area") }),
      rows.length ? h("ol", { class: "tl" }, rows.slice(0, 8).map((r) => h("li", {}, h("span", { class: "tn", text: tileName(BY.get(r.id)) }), h("span", { class: "tvv", text: inch(r.v) })))) : null,
      rows.length > 8 ? h("span", { class: "tm", text: `and ${rows.length - 8} more` }) : null,
      h("span", { class: "tm", text: touch ? "Tap to zoom in" : "Click to zoom in" })];
  }
  function groupHover(box, g, e) {
    const tip = box.querySelector(".tip");
    box.style.cursor = "zoom-in";
    box.querySelector(".hl .hov").removeAttribute("d");
    markOn(box, null);
    if (box._hover !== "g:" + g.i || tip.hidden) {
      box._hover = "g:" + g.i;
      groupOn(box, g);
      put(tip, groupTip(g, box._m, box._ptype === "touch"));
      tip.hidden = false;
    }
    placeTip(box, tip, e);
  }
  // The buttons beside the map for the groups drawn on it (the same zoom, from the keyboard).
  function fillAreasNav(groups) {
    const nav = document.querySelector("#snow .spanel .areasnav");
    if (!nav) return;
    nav.hidden = !groups.length;
    put(nav, groups.length ? [h("p", { text: "Zoom in on" }), groups.map((g) => h("button", { type: "button", onclick: () => pushArea(g) }, g.name, h("small", { text: String(g.ids.length) })))] : null);
  }
  // The zoomed-in ski areas as dots in the scale's colors, gathered into groups where they're too close to name.
  function drawResorts(box, k) {
    const m = box._m, a = curArea();
    const g = box.querySelector(".rs"), gg = box.querySelector(".grp"), lab = box.querySelector(".labels"), vb = box.querySelector("svg").viewBox.baseVal;
    g.replaceChildren();
    gg.replaceChildren();
    box._marks = [];
    box._groups = [];
    const x = box._byS.get(state.snowPin);
    if (!x) return;
    const inView = (p) => p[0] >= vb.x && p[0] <= vb.x + vb.width && p[1] >= vb.y && p[1] <= vb.y + vb.height;
    const own = new Set(a ? a.ids : x.ids);
    // In a mountain area, its neighbors in view are drawn too, paler.
    const ids = a ? SNOW_IDS.filter((id) => own.has(id) || (posOf(id) && inView(posOf(id)))) : x.ids;
    const R = 6.5 * k;
    const marks = ids.map((id) => { const p = posOf(id), v = snowVal(id, m.k); return p && { id, x: p[0], y: p[1], v, b: binOf(v, m), out: !own.has(id) }; }).filter(Boolean)
      .sort((p, q) => q.out - p.out || has(p.v) - has(q.v) || (p.v ?? 0) - (q.v ?? 0) || tileName(BY.get(q.id)).localeCompare(tileName(BY.get(p.id))));
    const mine = marks.filter((r) => !r.out);
    const groups = vb.width > MIN_VIEW() * 1.6 ? groupMarks(mine, k) : [];
    const grouped = new Set(groups.flat());
    const loose = marks.filter((r) => !grouped.has(r));
    const fs = (vb.width / k < 560 ? 11.5 : 13) * k, hh = fs * 0.92, gap = 0.5 * k, placed = [];
    const off = (b) => b.x < vb.x + 2 * k || b.x + b.w > vb.x + vb.width - 2 * k || b.y < vb.y + 2 * k || b.y + b.h > vb.y + vb.height - 2 * k;
    const clash = (b, dots) => placed.some((c) => b.x < c.x + c.w + gap && b.x + b.w + gap > c.x && b.y < c.y + c.h + gap && b.y + b.h + gap > c.y)
      || dots.some((d) => d.x + R > b.x && d.x - R < b.x + b.w && d.y + R > b.y && d.y - R < b.y + b.h);
    // The groups: a dashed box around each, its name above (or below, or inside it).
    const taken = state.snowStack.map((x) => x.name);
    box._groups = groups.map((mem, i) => {
      const pad = R + 5 * k;
      const gx = { i, ids: mem.map((r) => r.id), x0: Math.min(...mem.map((r) => r.x)) - pad, y0: Math.min(...mem.map((r) => r.y)) - pad, x1: Math.max(...mem.map((r) => r.x)) + pad, y1: Math.max(...mem.map((r) => r.y)) + pad };
      gx.name = areaName(gx.ids, taken);
      taken.push(gx.name);
      gg.append(sv("rect", { x: gx.x0.toFixed(2), y: gx.y0.toFixed(2), width: (gx.x1 - gx.x0).toFixed(2), height: (gx.y1 - gx.y0).toFixed(2), rx: (9 * k).toFixed(2), "data-g": i }));
      placed.push({ x: gx.x0, y: gx.y0, w: gx.x1 - gx.x0, h: gx.y1 - gx.y0 });
      return gx;
    });
    for (const gx of box._groups) {
      const el = sv("text", { class: "gn", "font-size": fs.toFixed(1), "stroke-width": (3.5 * k).toFixed(2), "text-anchor": "middle" }, `${gx.name} (${gx.ids.length})`);
      lab.append(el);
      const w = el.getComputedTextLength() || el.textContent.length * fs * 0.5, cx = (gx.x0 + gx.x1) / 2;
      const spot = [{ y: gx.y0 - 2 * k - hh }, { y: gx.y1 + 2 * k }, { y: gx.y0 + 3 * k }].map((s) => ({ x: cx - w / 2, y: s.y, w, h: hh }))
        .find((b, j) => !off(b) && (j === 2 || !clash(b, loose)));
      if (!spot) { el.remove(); continue; }
      placed.push(spot);
      el.setAttribute("x", cx.toFixed(1));
      el.setAttribute("y", (spot.y + fs * 0.86).toFixed(1));
    }
    g.append(...marks.map((r) => sv("circle", { class: r.b + (r.out ? " out" : ""), cx: r.x.toFixed(2), cy: r.y.toFixed(2), r: (r.out ? R * 0.8 : R).toFixed(2), "data-id": r.id })));
    box._marks = loose;
    const suffix = ` (${SN[state.snowPin] || state.snowPin})`;
    for (const r of [...loose].reverse()) {
      let nm = tileName(BY.get(r.id));
      if (nm.endsWith(suffix)) nm = nm.slice(0, -suffix.length);
      const el = sv("text", { "font-size": fs.toFixed(1), "stroke-width": (3.5 * k).toFixed(2), class: r.out ? "out" : null }, `${nm}${has(r.v) ? " " + inch(r.v) : ""}`);
      lab.append(el);
      const w = el.getComputedTextLength() || el.textContent.length * fs * 0.5;
      const spot = [
        { x: r.x + R + 3 * k, y: r.y - hh / 2, anchor: "start" },
        { x: r.x - R - 3 * k - w, y: r.y - hh / 2, anchor: "end" },
        { x: r.x - w / 2, y: r.y - R - 1.5 * k - hh, anchor: "middle" },
        { x: r.x - w / 2, y: r.y + R + 1.5 * k, anchor: "middle" }]
        .find((sp) => { const b = { x: sp.x, y: sp.y, w, h: hh }; return !off(b) && !clash(b, loose); });
      if (!spot) { el.remove(); continue; }
      placed.push({ x: spot.x, y: spot.y, w, h: hh });
      el.setAttribute("x", (spot.anchor === "start" ? spot.x : spot.anchor === "end" ? spot.x + w : spot.x + w / 2).toFixed(1));
      el.setAttribute("y", (spot.y + fs * 0.86).toFixed(1));
      el.setAttribute("text-anchor", spot.anchor);
    }
    fillAreasNav(box._groups);
  }
  function fillStateTable(det) {
    const m = modeOf(state.snowMode);
    const per = SNOW_MODES.map((x) => new Map(statesFor(x.k).map((y) => [y.s, y])));
    const cur = per[SNOW_MODES.indexOf(m)];
    const ss = [...cur.keys()].sort((a, b) => {
      const x = cur.get(a), y = cur.get(b);
      return has(y.avg) - has(x.avg) || (y.avg ?? 0) - (x.avg ?? 0) || x.n.localeCompare(y.n);
    });
    det.querySelector(".tablewrap")?.remove();
    det.append(h("div", { class: "scroll tablewrap" }, h("table", { id: "stateTable", class: "stack" },
      h("thead", {}, h("tr", {}, h("th", { text: "State" }), h("th", { class: "num", text: "Ski areas" }),
        SNOW_MODES.map((x) => h("th", { class: "num", "aria-sort": x.k === m.k ? "descending" : null, text: x.label })), h("th", { text: `Most ${whatOf(m)}` }))),
      h("tbody", {}, ss.map((s) => {
        const x = cur.get(s), best = x.rows[0];
        return h("tr", {},
          h("td", {}, h("button", { class: "lnk nm2", type: "button", onclick: () => { pinState(s); document.querySelector("#snow .snowgrid")?.scrollIntoView({ block: "start", behavior: reduced() ? "auto" : "smooth" }); } }, x.n)),
          h("td", { class: "num", text: String(x.ids.length) }),
          per.map((mm) => { const v = mm.get(s).avg; return h("td", { class: "num" + (v >= 0.05 ? " hot2" : ""), text: has(v) ? inch(v) : "" }); }),
          h("td", { text: best && best.v >= 0.05 ? `${tileName(BY.get(best.id))}, ${inch(best.v)}` : "" }));
      })))));
  }
  function fillSnowTable(det) {
    const m = modeOf(state.snowMode);
    const ids = SNOW_IDS.filter((id) => snowOf(id));
    const val = (id) => snowVal(id, m.k);
    ids.sort((a, b) => (has(val(b)) - has(val(a))) || (val(b) ?? 0) - (val(a) ?? 0) || BY.get(a).n.localeCompare(BY.get(b).n));
    det.querySelector(".tablewrap")?.remove();
    det.append(h("div", { class: "scroll tablewrap" }, h("table", { id: "snowTable", class: "stack" },
      h("thead", {}, h("tr", {}, h("th", { text: "Ski area" }), h("th", { text: "State" }), SNOW_MODES.map((x) => h("th", { class: "num", "aria-sort": x.k === m.k ? "descending" : null, text: x.label })))),
      h("tbody", {}, ids.map((id) => {
        const r = BY.get(id);
        return h("tr", {}, h("td", {}, h("a", { class: "lnk nm2", href: "#r/" + encodeURIComponent(id) }, r.n)), h("td", { text: r.s }),
          SNOW_MODES.map((x) => { const v = snowVal(id, x.k); return h("td", { class: "num" + (v >= 0.05 ? " hot2" : ""), text: has(v) ? inch(v) : "" }); }));
      })))));
  }

  /* ---------- all resorts ---------- */
  const COLS = [
    { k: "name", label: "Resort" }, { k: "state", label: "State" }, { k: "owner", label: "Owner" },
    { k: "s24", label: "Last 24 hours", num: true, i: 0 }, { k: "s72", label: "Last 3 days", num: true, i: 2 }, { k: "season", label: "Season", num: true, i: 3 },
  ];
  function ownerOk(r) {
    const f = state.fOwner;
    if (!f) return true;
    if (f === "__none") return !r.own;
    if (f === "__other") return !!r.own && !r.own.g;
    return r.own?.n === f;
  }
  function filtered() {
    const toks = norm(state.q).split(" ").filter(Boolean);
    return ALL.filter((r) => (!state.fState || r.s === state.fState) && ownerOk(r) && (!toks.length || matches(r, toks)));
  }
  function sortVal(r, k) {
    const c = COLS.find((x) => x.k === k);
    if (c?.num) { const v = snowOf(r.id)?.[c.i]; return has(v) ? v : null; }
    if (k === "state") return (SN[r.s] || r.s) + " " + r.n;
    if (k === "owner") return r.own ? r.own.n : "\uffff";
    return r.n.toLowerCase();
  }
  function rank(r, toks) {
    if (!toks.length) return 0;
    const nm = " " + norm([r.n, r.sn, ...(r.al || [])].join(" ")) + " ";
    if (!toks.every((t) => nm.includes(" " + t))) return 2;
    return norm(r.n).startsWith(toks[0]) ? 0 : 1;
  }
  function sorted(list) {
    const { k, dir } = state.sort;
    const num = COLS.find((c) => c.k === k)?.num;
    const vals = new Map(list.map((r) => [r.id, sortVal(r, k)]));
    const toks = k === "name" ? norm(state.q).split(" ").filter(Boolean) : [];
    const ranks = new Map(list.map((r) => [r.id, rank(r, toks)]));
    return list.slice().sort((a, b) => {
      if (ranks.get(a.id) !== ranks.get(b.id)) return ranks.get(a.id) - ranks.get(b.id);
      const x = vals.get(a.id), y = vals.get(b.id);
      if (num) {
        const hx = has(x), hy = has(y);
        if (hx !== hy) return hx ? -1 : 1;
        if (hx && x !== y) return (y - x) * dir;
      } else if (x !== y) return (x < y ? -1 : 1) * dir;
      return a.n.localeCompare(b.n);
    });
  }
  function setSort(k) {
    state.sort = state.sort.k === k ? { k, dir: -state.sort.dir } : { k, dir: 1 };
    renderTable();
  }
  function row(r) {
    const s = snowOf(r.id) || [];
    const cell = (v, hot) => h("td", { class: "num" + (v >= hot ? " hot2" : ""), text: has(v) ? inch(v) : "" });
    return h("tr", {},
      h("td", {}, h("a", { class: "lnk nm2", href: "#r/" + encodeURIComponent(r.id) }, r.n), h("span", { class: "tw" }, [r.c, ...(r.tag || [])].filter(Boolean).join(" · "), h("span", { class: "st3", text: (r.c ? ", " : "") + r.s }))),
      h("td", { text: r.s, title: SN[r.s] || null }),
      h("td", { text: r.own ? r.own.n : "" }),
      cell(s[0], 0.05), cell(s[2], 0.05), cell(s[3], 1e9));
  }
  function renderTable() {
    const all = sorted(filtered());
    const shown = all.slice(0, state.page);
    const sd = snowData();
    const head = h("tr", {}, COLS.map((c) => {
      const on = state.sort.k === c.k;
      return h("th", { class: c.num ? "num" : null, "aria-sort": on ? ((state.sort.dir > 0) === !c.num ? "ascending" : "descending") : null },
        h("button", { type: "button", onclick: () => setSort(c.k) }, c.label));
    }));
    put($("all"),
      h("div", { class: "lhead" },
        h("h2", { text: `${all.length} ski area${all.length === 1 ? "" : "s"}` }),
        h("p", { class: "src", text: sd ? `New snow is NOAA’s estimate at each ski area, to ${when(sd.at)}${sd.season ? `; the season since ${longDate(sd.season)}` : ""}. Open a resort for its forecast, webcams, runs open and trail map.` : "" })),
      all.length ? h("div", { class: "scroll tablewrap" }, h("table", { id: "allTable", class: "stack" }, h("thead", {}, head), h("tbody", {}, shown.map(row))))
        : h("p", { text: "No resorts match. Try another spelling, or clear the filters." }),
      all.length > shown.length ? h("p", { class: "more" }, h("button", { class: "btn", type: "button", onclick: () => { state.page = Infinity; renderTable(); } }, `Show all ${all.length}`)) : null);
  }
  function fillFilters() {
    const states = [...new Set(ALL.map((r) => r.s))].sort((a, b) => (SN[a] || a).localeCompare(SN[b] || b));
    $("fState").append(...states.map((s) => h("option", { value: s, text: `${SN[s] || s} (${ALL.filter((r) => r.s === s).length})` })));
    const groups = Object.keys(D.groups).sort((a, b) => (OWNERS.get(b) || 0) - (OWNERS.get(a) || 0));
    const multi = [...OWNERS.entries()].filter(([n, c]) => c > 1 && !D.groups[n]).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const other = ALL.filter((r) => r.own && !r.own.g).length;
    const none = ALL.filter((r) => !r.own).length;
    add($("fOwner"),
      h("optgroup", { label: "Resort groups" }, groups.map((g) => h("option", { value: g, text: `${g} (${OWNERS.get(g) || 0})` }))),
      multi.length ? h("optgroup", { label: "Other owners of several areas" }, multi.map(([n, c]) => h("option", { value: n, text: `${n} (${c})` }))) : null,
      h("optgroup", { label: "Everyone else" }, h("option", { value: "__other", text: `Other owners on record (${other})` }), h("option", { value: "__none", text: `Owner not on record (${none})` })));
    $("allCount").textContent = String(ALL.length);
  }

  /* ---------- one resort ---------- */
  function renderLive(r) {
    const cams = camsUrl(r), rep = reportUrl(r), trail = trailUrl(r);
    const text = r.rg
      ? "Webcams, runs open and the resort’s own snow report are on its site and on OnTheSnow. SnowStoke links to them rather than copying them."
      : "This is one of the smaller ski areas Wikipedia lists. For its conditions, check its own site or social pages.";
    return h("div", { class: "live" },
      h("figure", { class: "hero" }, h("div", { class: "empty" }, MOUNTAIN(), h("p", { text }))),
      h("div", { class: "camrow" },
        cams ? h("a", { class: "btn", href: safeUrl(cams), target: "_blank", rel: "noopener" }, playIcon(), "Webcams") : null,
        rep ? h("a", { class: "btn alt", href: safeUrl(rep), target: "_blank", rel: "noopener", text: "Snow report & runs open" }) : null,
        h("a", { class: "btn alt", href: safeUrl(trail || openSkiMap(r)), target: "_blank", rel: "noopener", text: trail ? "Trail map" : "Map of the runs" }),
        !r.rg && r.web ? h("a", { class: "btn", href: safeUrl(r.web), target: "_blank", rel: "noopener", text: "Website" }) : null));
  }
  function renderStats(r) {
    const s = snowOf(r.id), sd = snowData();
    const panel = h("div", { class: "panel" });
    add(panel, h("h2", { text: r.n }), h("div", { class: "sub" }, h("span", { text: placeOf(r) }), (r.tag || []).map((t) => h("span", { class: "pill", text: t }))));
    if (!s) {
      add(panel, h("p", { text: r.s === "AK" ? "NOAA’s snowfall analysis covers the lower 48 states, so there’s no estimate for Alaska. The forecast below is live." : sd ? "There’s no snowfall estimate at this ski area’s location." : "The snowfall estimate didn’t load." }));
      return panel;
    }
    add(panel, h("div", { class: "figs" },
      h("div", { class: "fig" }, h("div", { class: "k" }, "New snow, 24 h", h("span", { class: "est", text: "EST." })), h("div", { class: "v" + (s[0] >= 0.05 ? " hot" : ""), text: inch(s[0]) })),
      h("div", { class: "fig" }, h("div", { class: "k" }, "Last 3 days", h("span", { class: "est", text: "EST." })), h("div", { class: "v", text: inch(s[2]) }))));
    add(panel, h("dl", {},
      h("dt", { text: "Last 48 hours" }), h("dd", { text: inch(s[1]) }),
      h("dt", { text: sd.season ? `Since ${longDate(sd.season)}` : "This season" }), h("dd", { text: inch(s[3]) })));
    // Each day's snow: the 24-hour periods ending at the analysis time on each of the last three days.
    const end = new Date(sd.at);
    const days = [[s[2] - s[1], 2], [s[1] - s[0], 1], [s[0], 0]].map(([v, back]) => ({ v: has(v) ? Math.max(0, v) : null, d: new Date(end.getTime() - back * 864e5) }));
    if (days.every((x) => has(x.v))) {
      const max = Math.max(2, ...days.map((x) => x.v));
      add(panel, h("h3", { text: "Snowfall by day" }),
        h("div", { class: "chart", style: "--n:3", role: "img", "aria-label": "NOAA’s estimate by day: " + days.map((x) => `24 hours to ${x.d.toLocaleString(undefined, { weekday: "long", hour: "numeric" })}, ${inch(x.v)}`).join("; ") },
          days.map((x, i) => h("div", { class: "col" + (i === 2 ? " today" : "") },
            h("span", { class: "val", text: x.v >= 0.05 ? inch(x.v) : "" }),
            h("span", { class: "b", style: `height:${Math.max(2, (x.v / max) * 80)}%` }),
            h("span", { class: "d", text: x.d.toLocaleDateString(undefined, { weekday: "short" }) })))));
    }
    const square = r.ax ? "the 4 km square at the nearest town (this ski area’s exact spot isn’t on record)"
      : (sd.nb || []).includes(r.id) ? "the 4 km square next to this ski area (its own is over the water, which the analysis leaves out)" : "the 4 km square at this ski area";
    add(panel, h("p", { class: "src" }, `NOAA’s National Snowfall Analysis for ${square}, to ${when(sd.at)}. Each bar is the 24 hours to that time. It’s an estimate from snow reports, radar and models: the resort’s own report can differ. `,
      reportUrl(r) ? link(reportUrl(r), "Resort’s report") : r.web ? link(r.web, "Resort website") : null));
    return panel;
  }
  function dayCard(x, today) {
    const dt = dateOnly(x.date);
    const isToday = x.date === today;
    const nm = isToday ? "Today" : dt ? dt.toLocaleDateString(undefined, { weekday: "short" }) : x.name;
    const sn = snowText(x.snow);
    const tip = [x.day?.detail, x.night ? `${x.night.name}: ${x.night.detail}` : ""].filter(Boolean).join(" ");
    return h("div", { class: "day" + (isToday ? " today" : ""), title: tip || null },
      h("span", { class: "dn", text: nm }),
      h("span", { class: "dd", text: dt ? dt.toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "" }),
      wxIcon(x.kind, !x.day && !!x.night, x.text || null),
      h("span", { class: "tt" }, has(x.hi) ? `${x.hi}°` : "–", h("small", { text: ` / ${has(x.lo) ? x.lo + "°" : "–"}` })),
      h("span", { class: "tx", text: x.text }),
      h("span", { class: "sn", text: sn ? `${sn} snow` : "" }),
      h("span", { class: "mt", text: [has(x.pop) && x.pop > 0 ? `${x.pop}% chance of precipitation` : "", x.wind ? `Wind ${x.dir ? x.dir + " " : ""}${x.wind}` : ""].filter(Boolean).join(". ") }));
  }
  function renderForecast(r) {
    const w = state.wx[r.id];
    const box = h("section", { class: "panel fcst", "aria-label": "Weather forecast" });
    const src = h("p", { class: "src" });
    if (w) src.append("National Weather Service forecast", w.fc.elevFt ? ` for the area at ${w.fc.elevFt.toLocaleString()} ft` : "", w.fc.updated ? `, issued ${when(w.fc.updated)}` : "", ". ",
      link(`https://forecast.weather.gov/MapClick.php?lat=${r.la}&lon=${r.lo}`, "Full forecast"));
    add(box, h("div", { class: "fhead" }, h("h3", { text: "7-day forecast" }), src));
    if (!w) {
      const err = state.wxErr[r.id];
      add(box, h("p", { class: "src", text: err ? `The Weather Service’s forecast didn’t load (${err}).` : "Loading the Weather Service’s forecast…" }),
        err ? h("button", { class: "btn retry", type: "button", onclick: () => { delete state.wxErr[r.id]; loadWx(r); renderDetail(); } }, "Try again") : null);
      return box;
    }
    for (const a of w.al) add(box, h("div", { class: "alert", role: "note" }, h("b", { text: a.event }), h("p", { text: a.headline || (a.ends ? `Until ${when(a.ends)}` : "") })));
    add(box, h("div", { class: "scroll" }, h("div", { class: "days" }, w.fc.days.slice(0, 7).map((x) => dayCard(x, todayStr())))));
    return box;
  }
  function renderOwner(r) {
    const o = r.own;
    const p = h("section", { class: "panel", "aria-label": "Owner" }, h("h3", { text: "Who owns it" }));
    if (!o) {
      add(p, h("p", { class: "own none", text: "Not on record" }),
        h("p", { class: "src", text: "SnowStoke hasn’t confirmed this area’s owner from the big groups’ resort lists, Wikipedia or recent news." }),
        h("div", { class: "links" }, link(searchUrl(`${r.n} ${SN[r.s] || ""} ski area owner`), "Search the web")));
      return p;
    }
    const g = o.g ? D.groups[o.n] : null;
    const n = OWNERS.get(o.n) || 0;
    add(p, h("p", { class: "own", text: o.n }),
      h("ul", { class: "lines" },
        g?.about ? h("li", { text: g.about }) : null,
        o.y ? h("li", { text: `Owner since ${o.y}` }) : null,
        o.note ? h("li", { text: o.note }) : null,
        n > 1 ? h("li", {}, `Owns ${n} of the ski areas in SnowStoke. `, h("button", { class: "lnk", type: "button", onclick: () => showOwner(o.n) }, "See them all")) : null),
      h("p", { class: "src" }, "Source: ", link(o.src, o.sn || host(o.src) || "source"), o.g ? ", the group’s current resort list." : "."));
    return p;
  }
  function renderMore(r) {
    return h("section", { class: "panel", "aria-label": "More about it" }, h("h3", { text: "More about it" }),
      h("div", { class: "links" },
        r.web ? link(r.web, "Website") : null,
        r.rg ? link(otsPage(r, "skireport"), "OnTheSnow") : null,
        r.w ? link(wikiUrl(r.w), "Wikipedia") : null,
        link(openSkiMap(r), "OpenSkiMap"),
        link(`https://www.openstreetmap.org/?mlat=${r.la}&mlon=${r.lo}#map=13/${r.la}/${r.lo}`, "Map"),
        link(searchUrl(`${r.n} ${SN[r.s] || ""} ski conditions`), "Search for conditions")),
      r.ax ? h("p", { class: "src", text: "This ski area’s location is approximate (the nearest town), so its snowfall and forecast are for the town’s area." }) : null);
  }
  function renderDetail() {
    const r = BY.get(state.selected);
    if (!r) return;
    document.title = `${r.n}: snow and forecast · SnowStoke`;
    const back = { map: "Back to the snow map", resorts: "Back to all resorts", news: "Back to the news", chamonix: "Back to Chamonix" }[state.from] || "Back to the snow map";
    put($("detail"),
      h("p", { class: "back" }, h("a", { class: "lnk", href: "#" + (state.from || "map") }, back)),
      h("div", { class: "detail" }, renderLive(r), renderStats(r)),
      renderForecast(r),
      h("div", { class: "cards" }, renderOwner(r), renderMore(r)));
  }
  function showOwner(name) {
    state.fOwner = name; state.fState = ""; state.q = ""; $("q").value = "";
    location.hash = "#resorts";
  }
  async function getText(u) {
    for (let i = 0; ; i++) {
      const res = await fetch(u, { headers: { Accept: "application/geo+json" } });
      if (res.ok) return res.text();
      if (i >= 1 || res.status < 500) throw new Error(`the Weather Service answered ${res.status}`);
      await new Promise((ok) => setTimeout(ok, 1500));
    }
  }
  const wxBusy = new Set();
  async function loadWx(r) {
    if (state.wx[r.id] || wxBusy.has(r.id)) return;
    wxBusy.add(r.id);
    try {
      const pt = `${r.la.toFixed(4)},${r.lo.toFixed(4)}`;
      const point = P.nwsPoint(await getText(`https://api.weather.gov/points/${pt}`));
      const [fc, al] = await Promise.all([getText(point.forecast).then(P.nwsForecast), getText(`https://api.weather.gov/alerts/active?point=${pt}`).then(P.nwsAlerts).catch(() => [])]);
      state.wx[r.id] = { fc, al };
    } catch (e) {
      state.wxErr[r.id] = e instanceof TypeError ? "no connection to the Weather Service" : e.message;
    }
    wxBusy.delete(r.id);
    if (state.view === "resort" && state.selected === r.id) renderDetail();
  }

  /* ---------- news ---------- */
  function renderNews() {
    const nw = state.data?.news;
    const items = Array.isArray(nw?.items) ? nw.items : [];
    // The sites the build read (an older data.json has no list: then the shared one).
    const src = Array.isArray(nw?.src) && nw.src.length ? nw.src : P.NEWS_FEEDS;
    const f = state.newsFilter;
    const shown = items.filter((x) => (f === "alps" ? x.a : true));
    put($("news"),
      h("div", { class: "lhead" }, h("h2", { text: f === "alps" ? "News from Chamonix and the Alps" : "Ski news" }),
        h("p", { class: "src", text: items.length ? `Headlines from ${src.length} ski news site${src.length === 1 ? "" : "s"}, checked ${when(nw.at)}: the last 10 days, newest first.` : state.dataErr ? "The news didn’t load." : "Loading the news…" })),
      shown.length ? h("ol", { class: "news" }, shown.map((x) => h("li", { class: "story" },
        h("a", { class: "title", href: safeUrl(x.u), target: "_blank", rel: "noopener", text: x.t }),
        h("p", { class: "meta" }, h("span", { text: `${x.src} · ${ago(x.d)}` })))))
        : items.length ? h("p", { class: "empty", text: "No stories from Chamonix or the Alps in the last 10 days." }) : null,
      h("p", { class: "src more" }, "Headlines from each site’s public news feed; every story opens on its own site. From ",
        src.map((s, i) => [i ? (i === src.length - 1 ? " and " : ", ") : "", link(String(s.u).replace(/feed\/?$/, ""), s.n)]), "."));
  }

  /* ---------- Chamonix: where to ride in the valley ---------- */
  const parisToday = () => P.parisNow().date;
  const isoAdd = (s, n) => new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10) + n)).toISOString().slice(0, 10);
  const utcDay = (s, opt) => new Date(s + "T12:00:00Z").toLocaleDateString(undefined, { ...opt, timeZone: "UTC" });
  const dayWord = (s) => (s === parisToday() ? "today" : s === isoAdd(parisToday(), 1) ? "tomorrow" : "on " + utcDay(s, { weekday: "long", month: "short", day: "numeric" }));
  const shortDay = (s) => (s === parisToday() ? "Today" : s === isoAdd(parisToday(), 1) ? "Tomorrow" : utcDay(s, { weekday: "short", month: "short", day: "numeric" }));
  const cmText = (cm) => (has(cm) ? (cm < 0.5 ? "0″" : cm < 0.635 ? "Trace" : P.cmIn(cm)) : "–");
  const minus = (n) => String(n).replace("-", "−");
  const tempText = (c) => (has(c) ? `${minus(Math.round((c * 9) / 5 + 32))}°F (${minus(Math.round(c))}°C)` : "–");
  const ftText = (m) => (has(m) ? `${(Math.round((m * 3.28084) / 100) * 100).toLocaleString()} ft` : "–");
  const LBL = (score) => (score >= 70 ? "l1" : score >= 50 ? "l2" : score >= 30 ? "l3" : "l4");
  const AREA = new Map(P.CHAM_AREAS.map((a) => [a.id, a]));
  function valleyDays() {
    if (!state.valley?.days) return [];
    const first = P.rideDay();
    return Object.keys(state.valley.days).sort().filter((s) => s >= first).slice(0, 3);
  }
  async function loadValley() {
    if (state.valleyBusy || (state.valley && Date.now() - Date.parse(state.valley.at) < 30 * 60e3)) return;
    state.valleyBusy = true;
    state.valleyErr = null;
    for (const model of ["meteofrance_seamless", ""]) {
      try {
        const res = await fetch(P.valleyQuery(model));
        const text = await res.text();
        if (res.status === 429) throw new Error("Open-Meteo is busy right now");
        const sum = P.valleySummary(P.valleyParse(text), new Date().toISOString());
        if (!Object.keys(sum.days).length) throw new Error("the forecast had no full days");
        sum.model = model ? "Météo-France’s forecast" : "Open-Meteo’s blend of forecasts";
        state.valley = sum;
        state.valleyErr = null;
        break;
      } catch (e) { state.valleyErr = e instanceof TypeError ? "no connection to Open-Meteo" : e.message; }
    }
    state.valleyBusy = false;
    if (state.view === "chamonix") renderCham();
  }
  function renderCham() {
    const days = valleyDays();
    const day = days.includes(state.valleyDay) ? state.valleyDay : days[0] || null;
    const rk = day ? P.rankValley(state.valley, day) : null;
    const box = h("section", { class: "panel valley", "aria-labelledby": "valleyTitle" });
    add(box, h("div", { class: "fhead" },
      h("h3", { id: "valleyTitle", text: day ? `Where to ride ${dayWord(day)}` : "Where to ride in the valley" }),
      days.length > 1 ? h("div", { class: "seg2", role: "group", "aria-label": "Day to plan for" },
        days.map((s) => h("button", { type: "button", "aria-pressed": s === day ? "true" : "false", onclick: () => { state.valleyDay = s; renderCham(); } }, shortDay(s)))) : null));
    if (!rk) {
      add(box, h("p", { class: "src", text: state.valleyErr ? `The valley forecast didn’t load (${state.valleyErr}).` : "Loading the valley forecast…" }),
        state.valleyErr ? h("button", { class: "btn retry", type: "button", onclick: () => { loadValley(); renderCham(); } }, "Try again") : null);
    } else {
      add(box, h("ol", { class: "areas" }, rk.areas.map((x, i) => {
        const a = AREA.get(x.id), m = x.m;
        return h("li", { class: "area" + (i === 0 ? " first" : "") },
          h("div", { class: "ahead" },
            h("span", { class: "rk", "aria-hidden": "true", text: String(i + 1) }),
            h("div", { class: "an" }, h("h4", { text: x.n }), h("span", { class: "src", text: a.about })),
            h("div", { class: "asc" }, h("span", { class: "lbl " + LBL(x.score), text: x.label }),
              h("span", { class: "meter", role: "img", "aria-label": `Snow score ${x.score} of 100` }, h("i", { style: `width:${x.score}%` })))),
          h("dl", { class: "anums" },
            h("dt", { text: "New overnight" }), h("dd", { text: cmText(m.fresh) }),
            h("dt", { text: "During the day" }), h("dd", { text: cmText(m.during) }),
            h("dt", { text: "Mid-mountain high" }), h("dd", { text: tempText(m.tMid) }),
            h("dt", { text: "Gusts up top" }), h("dd", { text: has(m.gust) ? `${Math.round(m.gust / 1.609)} mph` : "–" }),
            h("dt", { text: "Freezing level" }), h("dd", { text: ftText(m.fz) })),
          h("ul", { class: "why" }, x.why.map((t) => h("li", { text: t }))));
      })));
      add(box, h("p", { class: "src" }, `How SnowStoke ranks them: new snow counts most (overnight, then during the day, then the two days before), then wind on exposed lifts, warmth, rain, sun on the south-facing slopes, and visibility in a storm. From ${state.valley.model} through `, link("https://open-meteo.com/", "Open-Meteo"), ` (CC BY 4.0), for each area’s mid-station and top, loaded ${when(state.valley.at)}.`));
    }
    add(box, h("p", { class: "src" }, "Off-piste and glacier skiing need a guide, avalanche gear and the day’s avalanche bulletin."),
      h("div", { class: "links" },
        link("https://en.chamonix.com/informations-remontees-mecaniques-en-temps-reel#infos-du-jour", "Today’s lift and run openings"),
        link("https://www.montblancnaturalresort.com/en/webcam", "Webcams"),
        link("https://en.chamonix.com/bulletin-avalanche", "Avalanche bulletin"),
        link("https://www.chamonix.net/english/news", "Valley news")));
    put($("cham"),
      h("div", { class: "lhead chamhead" }, h("h2", { text: "Chamonix, France" }),
        h("p", { class: "src", text: "The valley’s four big ski areas, ranked by the snow you’ll find on each one: today until 3 PM in Chamonix, then tomorrow." })),
      box);
  }

  /* ---------- views ---------- */
  const VIEWS = { map: ["snow", "tabMap", "snowModes"], resorts: ["all", "tabAll", "filters"], news: ["news", "tabNews", "newsModes"], chamonix: ["cham", "tabCham", null], resort: ["detail", null, null] };
  function syncModes() {
    for (const b of document.querySelectorAll("#snowModes button")) b.setAttribute("aria-pressed", b.dataset.k === state.snowMode ? "true" : "false");
    for (const b of document.querySelectorAll("#newsModes button")) b.setAttribute("aria-pressed", b.dataset.k === state.newsFilter ? "true" : "false");
  }
  function route() {
    const raw = decodeURIComponent(location.hash.replace(/^#/, ""));
    let v = raw.startsWith("r/") && BY.has(raw.slice(2)) ? "resort" : VIEWS[raw] && raw !== "resort" ? raw : null;
    if (!v) { const saved = store.get(K.view); v = VIEWS[saved] && saved !== "resort" ? saved : "map"; }
    const was = state.view;
    if (v === "resort") { state.selected = raw.slice(2); if (was !== "resort") state.from = was; }
    else store.set(K.view, v);
    state.view = v;
    for (const [k, [sec, tab, ctl]] of Object.entries(VIEWS)) {
      $(sec).hidden = k !== v;
      if (tab) $(tab).setAttribute("aria-current", k === v ? "page" : "false");
      if (ctl) $(ctl).hidden = k !== v;
    }
    syncModes();
    if (v !== "resort") document.title = "SnowStoke: where it’s snowing at US ski areas";
    if (v === "map") renderSnow();
    else if (v === "resorts") { $("fState").value = state.fState; $("fOwner").value = state.fOwner; renderTable(); }
    else if (v === "news") renderNews();
    else if (v === "chamonix") { renderCham(); loadValley(); }
    else { renderDetail(); loadWx(BY.get(state.selected)); }
    if (was !== v && was !== null) window.scrollTo({ top: 0, behavior: "auto" });
  }
  function select(id) { location.hash = "#r/" + encodeURIComponent(id); }
  function renderWhen() {
    const sd = snowData();
    $("when").textContent = sd ? `NOAA snowfall to ${when(sd.at)}` : state.dataErr ? "Snowfall didn’t load" : "Loading…";
  }

  /* ---------- events ---------- */
  for (const b of document.querySelectorAll("#snowModes button")) b.addEventListener("click", () => { state.snowMode = b.dataset.k; store.set(K.snowMode, b.dataset.k); syncModes(); renderSnow(); });
  for (const b of document.querySelectorAll("#newsModes button")) b.addEventListener("click", () => { state.newsFilter = b.dataset.k; store.set(K.news, b.dataset.k); syncModes(); renderNews(); });
  let resizeTimer = 0;
  addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(drawSnowLabels, 120); });
  addEventListener("hashchange", route);
  $("q").addEventListener("input", (e) => {
    state.q = e.target.value;
    state.page = 150;
    if (state.view !== "resorts") location.hash = "#resorts"; else renderTable();
  });
  $("q").addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.target.value = ""; state.q = ""; if (state.view === "resorts") renderTable(); }
    else if (e.key === "Enter") { const first = sorted(filtered())[0]; if (first) { select(first.id); e.target.blur(); } }
  });
  $("fState").addEventListener("change", (e) => { state.fState = e.target.value; state.page = 150; renderTable(); });
  $("fOwner").addEventListener("change", (e) => { state.fOwner = e.target.value; state.page = 150; renderTable(); });
  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || /input|textarea|select/i.test(e.target.tagName)) return;
    if (e.key === "/") { e.preventDefault(); $("q").focus(); return; }
    if (e.key === "Escape" && state.view === "map" && state.snowPin) { if (state.snowStack.length) popArea(); else pinState(null); }
  });

  fillFilters();
  state.view = null;
  route();
  fetch("data.json", { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then((d) => { state.data = d; })
    .catch((e) => { state.dataErr = e.message; })
    .finally(() => {
      renderWhen();
      if (state.view === "map") renderSnow();
      else if (state.view === "resorts") renderTable();
      else if (state.view === "news") renderNews();
      else if (state.view === "resort") renderDetail();
    });
  // An open page keeps up: the data is rebuilt every hour.
  setInterval(() => {
    if (document.visibilityState !== "visible") return;
    fetch("data.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (!d || d.builtAt === state.data?.builtAt) return;
      state.data = d;
      renderWhen();
      if (state.view === "map") renderSnow(); else if (state.view === "resorts") renderTable(); else if (state.view === "news") renderNews();
    }).catch(() => {});
  }, 15 * 60e3);
}
