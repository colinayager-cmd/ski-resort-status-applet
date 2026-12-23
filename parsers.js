/* Parsers for the ski report sources. Pure functions on page text, so the
   same file runs in the page and in Node (for building the preview). */
(function (root) {
  "use strict";

  const CM_IN = 1 / 2.54;
  const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const inches = (v) => (num(v) === null ? null : v * CM_IN);
  const toF = (c) => (num(c) === null ? null : (c * 9) / 5 + 32);
  const int = (s) => {
    const m = String(s ?? "").match(/-?\d+/);
    return m ? parseInt(m[0], 10) : null;
  };
  const https = (u) => (typeof u === "string" && /^https:\/\//.test(u) ? u : null);

  const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", deg: "°", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—", hellip: "…", prime: "′", Prime: "″" };
  function decodeEntities(s) {
    return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
      if (e[0] === "#") {
        const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
      }
      return ENT[e] ?? ENT[e.toLowerCase()] ?? m;
    });
  }

  function htmlToText(h) {
    return decodeEntities(
      String(h)
        .replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, " ")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/(p|div|li|h\d|tr)>/gi, "\n")
        .replace(/<[^>]+>/g, " ")
    )
      .replace(/[ \t\r\f\v]+/g, " ")
      .replace(/ *\n[\s]*/g, "\n")
      .trim();
  }

  /* ---------- OnTheSnow (Next.js page: legacy __NEXT_DATA__ or Flight stream) ---------- */

  function flightRows(html) {
    const chunks = [];
    const marker = "self.__next_f.push(";
    let at = html.indexOf(marker);
    while (at !== -1) {
      const start = at + marker.length;
      const end = html.indexOf("</script>", start);
      if (end === -1) break;
      const body = html.slice(start, end).replace(/\)\s*;?\s*$/, "");
      try {
        const push = JSON.parse(body);
        if (Array.isArray(push) && push[0] === 1 && typeof push[1] === "string") chunks.push(push[1]);
      } catch (e) { /* a script that is not one push; skip it */ }
      at = html.indexOf(marker, end);
    }
    const bytes = new TextEncoder().encode(chunks.join(""));
    const dec = new TextDecoder();
    const rows = Object.create(null);
    const isHex = (b) => (b >= 48 && b <= 57) || (b >= 97 && b <= 102) || (b >= 65 && b <= 70);
    let off = 0;
    const n = bytes.length;
    while (off < n) {
      let i = off;
      while (i < n && isHex(bytes[i])) i++;
      if (i === off || bytes[i] !== 58) {
        const nl = bytes.indexOf(10, off);
        if (nl < 0) break;
        off = nl + 1;
        continue;
      }
      const id = dec.decode(bytes.subarray(off, i));
      off = i + 1;
      if (bytes[off] === 84) {
        const comma = bytes.indexOf(44, off);
        const len = parseInt(dec.decode(bytes.subarray(off + 1, comma)), 16);
        if (comma < 0 || !Number.isFinite(len)) break;
        rows[id] = dec.decode(bytes.subarray(comma + 1, comma + 1 + len));
        off = comma + 1 + len;
        continue;
      }
      let nl = bytes.indexOf(10, off);
      if (nl < 0) nl = n;
      const row = dec.decode(bytes.subarray(off, nl));
      off = nl + 1;
      const c = row[0];
      if (c === "{" || c === "[" || c === '"' || row === "null" || row === "true" || row === "false") {
        try { rows[id] = JSON.parse(row); } catch (e) { /* not JSON */ }
      }
    }
    return rows;
  }

  function resolveRefs(rows, value) {
    let budget = 200000;
    const walk = (v, depth, active) => {
      if (--budget < 0 || depth > 80) return null;
      if (typeof v === "string") {
        if (v === "$undefined") return null;
        if (/^\$[0-9a-f]+$/i.test(v)) {
          const id = v.slice(1);
          if (!(id in rows) || active.has(id)) return null;
          const next = new Set(active).add(id);
          return walk(rows[id], depth + 1, next);
        }
        return v;
      }
      if (Array.isArray(v)) return v.map((x) => walk(x, depth + 1, active));
      if (v && typeof v === "object") {
        const o = {};
        for (const k of Object.keys(v)) o[k] = walk(v[k], depth + 1, active);
        return o;
      }
      return v;
    };
    return walk(value, 0, new Set());
  }

  function findHolder(rows, key) {
    const stack = Object.values(rows).reverse();
    let guard = 500000;
    while (stack.length && guard-- > 0) {
      const v = stack.pop();
      if (Array.isArray(v)) { for (let i = v.length - 1; i >= 0; i--) stack.push(v[i]); }
      else if (v && typeof v === "object") {
        if (key in v) return v;
        const vals = Object.values(v);
        for (let i = vals.length - 1; i >= 0; i--) stack.push(vals[i]);
      }
    }
    return null;
  }

  // A resort's directory facts from its OnTheSnow page, for adding a resort SnowStoke doesn't list yet.
  function otsInfo(html) {
    const rows = flightRows(html);
    const holder = findHolder(rows, "fullResort");
    const f = holder ? resolveRefs(rows, holder.fullResort) : null;
    if (!f || typeof f !== "object" || !f.slug) throw new Error("OnTheSnow page had no resort data");
    return {
      uuid: f.uuid != null ? String(f.uuid) : null, slug: String(f.slug), title: String(f.title || "").trim(),
      region: f.region?.slug || null, state: f.region?.state || null, country: f.region?.country_code || null,
      lat: num(f.latitude), lon: num(f.longitude), city: typeof f.physicalCity === "string" ? f.physicalCity.trim() : null,
      website: typeof f.website === "string" && /^https?:\/\//.test(f.website) ? f.website : null,
      runs: num(f.runs?.total), lifts: num(f.lifts?.total), acres: num(f.terrain?.acres?.total),
    };
  }

  // The trail map OnTheSnow shows for a resort, from its trailmap (or skireport) page:
  // the image (without size options), the resort's own map page, and the map's date.
  function otsTrailMap(html) {
    const rows = flightRows(html);
    const holder = findHolder(rows, "trailMap");
    const tm = holder ? resolveRefs(rows, holder.trailMap) : null;
    const image = tm && typeof tm === "object" ? https(tm.image) : null;
    if (!image) return null;
    const when = num(tm.dateModifiedEpoch);
    return {
      image: /^https:\/\/cdn\.bfldr\.com\//.test(image) ? image.split("?")[0] : image,
      page: https(tm.source),
      // OnTheSnow sends a placeholder far in the past for maps with no real date: skip it.
      date: when > 631152000 ? new Date(when * 1000).toISOString().slice(0, 7) : null,
      bytes: num(tm.size),
      live: https(tm.liveUrl),
    };
  }

  function onTheSnow(html) {
    let full = null;
    const legacy = html.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (legacy) {
      try { full = JSON.parse(legacy[1])?.props?.pageProps?.fullResort ?? null; } catch (e) { full = null; }
    }
    if (!full) {
      const rows = flightRows(html);
      const holder = findHolder(rows, "fullResort");
      if (holder) full = resolveRefs(rows, holder.fullResort);
    }
    if (!full || typeof full !== "object" || !full.snow) throw new Error("OnTheSnow page had no report data");

    const cw = full.currentWeather || {};
    const day = (list, key) => (Array.isArray(list) ? list : [])
      .filter((d) => d && typeof d.date === "string")
      .map((d) => ({ date: d.date, snow: inches(d[key]) }));
    const cams = (Array.isArray(full.webcams) ? full.webcams : [])
      .map((w) => ({
        id: "ots-" + String(w?.uuid ?? ""),
        name: String(w?.title ?? "Webcam").trim(),
        image: https(w?.thumbnail) || https(w?.image),
        time: typeof w?.date === "string" ? w.date : null,
        // A player page for this camera's own stream, when OnTheSnow has one.
        video: /\.m3u8/.test(String(w?.videoStream ?? "")) ? https(String(w.videoStream).trim()) : null,
      }))
      .filter((c) => c.image);

    return {
      title: String(full.title ?? ""),
      runsOpen: num(full.runs?.open),
      runsTotal: num(full.runs?.total),
      liftsOpen: num(full.lifts?.open),
      liftsTotal: num(full.lifts?.total),
      snow24: inches(full.snow?.last24),
      snow48: inches(full.snow?.last48),
      snow72: inches(full.snow?.last72),
      baseDepth: inches(full.depths?.base ?? full.snow?.base),
      midDepth: inches(full.depths?.middle ?? full.snow?.middle),
      summitDepth: inches(full.depths?.summit ?? full.snow?.summit),
      openFlag: num(full.status?.openFlag),
      openingDate: typeof full.status?.openingDate === "string" ? full.status.openingDate : null,
      closingDate: typeof full.status?.closingDate === "string" ? full.status.closingDate : null,
      updatedAt: typeof full.updatedAt === "string" ? full.updatedAt : null,
      tempHigh: toF(cw.base?.max),
      tempLow: toF(cw.base?.min),
      sky: typeof cw.type === "string" ? cw.type : null,
      night: Array.isArray(full.schedule) && full.schedule.some((s) => s && s.isNight),
      recent: day(full.recent, "snow").slice(-7),
      forecast: day(full.forecast, "snow"),
      parksOpen: num(full.terrain?.parks?.open),
      cams,
    };
  }

  /* ---------- Resorts' own pages ---------- */

  // Massanutten: Astro action, answer in devalue's flat-array form.
  function massanutten(text) {
    const arr = JSON.parse(text);
    if (!Array.isArray(arr)) throw new Error("Unexpected Massanutten answer");
    let budget = 100000;
    const h = (i, depth) => {
      if (--budget < 0 || depth > 60 || typeof i !== "number" || i < 0 || i >= arr.length) return null;
      const v = arr[i];
      if (Array.isArray(v)) {
        if (typeof v[0] === "string") return v[0] === "Date" ? v[1] : null;
        return v.map((x) => h(x, depth + 1));
      }
      if (v && typeof v === "object") {
        const o = {};
        for (const k of Object.keys(v)) o[k] = h(v[k], depth + 1);
        return o;
      }
      return v;
    };
    let d = h(0, 0);
    if (d && d.data && typeof d.data === "object") d = d.data;
    if (!d || !d.available || !d.trails) throw new Error("Massanutten status unavailable");
    const trails = Object.values(d.trails || {}).filter(Boolean);
    const lifts = Object.values(d.lifts || {}).filter(Boolean);
    return {
      runsOpen: trails.filter((t) => t.open === true).length,
      runsTotal: trails.length,
      liftsOpen: d.hoursUnavailable ? null : lifts.filter((l) => l.status === "open").length,
      liftsTotal: lifts.length || null,
      updatedAt: typeof d.updatedAt === "string" ? d.updatedAt : null,
      notes: typeof d.notes === "string" ? htmlToText(d.notes) : "",
    };
  }

  // Beech: "Current conditions" block of <div> value <span>label</span></div>.
  function beech(html) {
    const at = html.indexOf('class="overview"');
    if (at === -1) throw new Error("Beech conditions block not found");
    const block = html.slice(at, at + 6000);
    const map = {};
    const re = /<div>\s*([^<]*?)\s*<span>([^<]+)<\/span>\s*<\/div>/g;
    let m;
    while ((m = re.exec(block))) map[decodeEntities(m[2]).trim().toLowerCase()] = decodeEntities(m[1]).trim();
    if (!("trails open" in map)) throw new Error("Beech trail count not found");
    const snow = parseFloat(String(map["new snow"] ?? "").replace(/[^\d.]/g, ""));
    return {
      runsOpen: int(map["trails open"]),
      liftsOpen: int(map["lifts open"]),
      snow24: Number.isFinite(snow) ? snow : null,
      baseText: map["base depth"] || null,
      surface: map["primary surface"] || null,
      snowmaking: map["snowmaking"] || null,
      notes: [map["primary surface"] && "Surface: " + map["primary surface"], map["snowmaking"] && "Snowmaking: " + map["snowmaking"], map["tubing"] && "Tubing: " + map["tubing"], map["night skiing"] && "Night skiing: " + map["night skiing"]].filter(Boolean).join(" · "),
    };
  }

  // Sugar: lift and slope lists drawn with Open.png / Closed.png images.
  function sugar(html) {
    const a = html.indexOf('su-heading-inner">Lifts');
    const b = html.indexOf('su-heading-inner">Slopes');
    if (a === -1 || b === -1) throw new Error("Sugar report lists not found");
    let end = html.indexOf("su-column", b + 40);
    if (end === -1) end = html.length;
    const count = (s) => {
      const all = s.match(/\/(Open|Closed)\.png/g) || [];
      return { open: all.filter((x) => x.includes("Open")).length, total: all.length };
    };
    const lifts = count(html.slice(a, b));
    const slopes = count(html.slice(b, end));
    if (!slopes.total) throw new Error("Sugar slope list empty");
    const upd = html.match(/Last Updated:\s*([^<]+)/);
    return {
      runsOpen: slopes.open,
      runsTotal: slopes.total,
      liftsOpen: lifts.open,
      liftsTotal: lifts.total,
      updatedText: upd ? decodeEntities(upd[1]).trim() : null,
      notes: "",
    };
  }

  // Bryce: conditions bar ("4 /12 Ski Trails Open", "3 /5 Lifts Open") and the written report.
  function bryce(html) {
    const stats = {};
    const re = /<div class="stat-detail[^"]*">([\s\S]*?)<\/div>\s*<div class="stat-title">([^<]+)<\/div>/g;
    let m;
    while ((m = re.exec(html))) {
      const detail = m[1];
      const label = decodeEntities(m[2]).trim().toLowerCase();
      const first = detail.match(/class="trail-results">\s*(\d+)/);
      const open = first ? parseInt(first[1], 10) : int(detail.replace(/<sub>[\s\S]*$/, "").replace(/<[^>]+>/g, " "));
      const total = int((detail.match(/<sub>\s*\/\s*(\d+)/) || [])[1]);
      stats[label] = { open, total };
    }
    const trails = stats["ski trails open"];
    if (!trails || trails.open === null) throw new Error("Bryce trail count not found");
    const lifts = stats["lifts open"] || {};
    const text = htmlToText(html);
    const rep = text.match(/Mountain & Weather Report\s*\n?\s*([A-Z][a-z]+ \d{1,2}(?:st|nd|rd|th)?, \d{4})\s*\n?([\s\S]{0,700})/);
    let notes = "";
    if (rep) notes = rep[2].split(/\n(?:Lifts|Ski Trails|Current Weather|Hours)\b/)[0].replace(/\s+/g, " ").trim();
    return {
      runsOpen: trails.open,
      runsTotal: trails.total,
      liftsOpen: lifts.open ?? null,
      liftsTotal: lifts.total ?? null,
      updatedText: rep ? rep[1] : null,
      notes: notes.length > 520 ? notes.slice(0, 517).replace(/\s+\S*$/, "") + "…" : notes,
    };
  }

  /* A resort's local "updated" time (US Eastern) as an ISO instant. */
  function easternIso(y, mo, d, h, mi) {
    if (![y, mo, d, h, mi].every(Number.isFinite) || mo < 0 || mo > 11 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
    const sunday = (month, n) => { const first = new Date(Date.UTC(y, month, 1)).getUTCDay(); return 1 + ((7 - first) % 7) + 7 * (n - 1); };
    const start = sunday(2, 2), end = sunday(10, 1); // DST: 2nd Sunday of March to 1st Sunday of November
    const dst = (mo > 2 && mo < 10) || (mo === 2 && (d > start || (d === start && h >= 2))) || (mo === 10 && (d < end || (d === end && h < 2)));
    return new Date(Date.UTC(y, mo, d, h + (dst ? 4 : 5), mi)).toISOString();
  }
  const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const hour12 = (h, ap) => (+h % 12) + (/p/i.test(ap) ? 12 : 0);
  function amount(v) {
    const s = String(v ?? "").trim().toLowerCase();
    if (s === "no" || s === "none") return 0;
    const n = parseFloat(s.replace(/[^\d.]/g, ""));
    return /\d/.test(s) && Number.isFinite(n) ? n : null;
  }
  const depthText = (v) => {
    const s = decodeEntities(String(v ?? "")).replace(/\s+/g, " ").trim();
    return /\d/.test(s) ? s.replace(/\s*(?:in\.?|inches|″|")\s*/gi, '"').replace(/\s*-\s*/g, "-") : null;
  };

  // Elk Mountain: "elk-snow" report tiles ("0 / 27 Trails open") and a note.
  function elk(html) {
    const tiles = {};
    const re = /elk-snow-tile-value">([\s\S]*?)<\/span>\s*<span class="elk-snow-tile-label">([^<]+)</g;
    let m;
    while ((m = re.exec(html))) {
      const raw = m[1].replace(/<[^>]+>/g, " ");
      const [a, b] = decodeEntities(raw).split("/");
      tiles[decodeEntities(m[2]).trim().toLowerCase()] = { text: decodeEntities(raw).replace(/\s+/g, " ").trim(), open: int(a), total: int(b) };
    }
    const trails = tiles["trails open"];
    if (!trails || trails.open === null) throw new Error("Elk trail count not found");
    const lifts = tiles["lifts open"] || {};
    const up = /elk-snow-updated">\s*Updated\s+([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})\s+(\d{1,2}):(\d{2})\s*([ap])\.?m/i.exec(html);
    const note = /<div class="elk-snow-note">([\s\S]*?)<\/div>/.exec(html);
    const notes = note ? htmlToText(note[1]).replace(/\s+/g, " ").trim() : "";
    return {
      runsOpen: trails.open,
      runsTotal: trails.total,
      liftsOpen: lifts.open ?? null,
      liftsTotal: lifts.total ?? null,
      snow24: amount(tiles["new snow, 24 hours"]?.text),
      baseText: depthText(tiles["base depth"]?.text),
      updatedAt: up ? easternIso(+up[3], MONTHS.indexOf(up[1].slice(0, 3).toLowerCase()), +up[2], hour12(up[4], up[6]), +up[5]) : null,
      notes: notes.length > 520 ? notes.slice(0, 517).replace(/\s+\S*$/, "") + "…" : notes,
    };
  }

  // Bear Creek: Elementor headings ("Open trails") each followed by a <p> value.
  function bearCreek(html) {
    const map = {};
    const re = /<h3 class="elementor-heading-title[^"]*">([^<]+)<\/h3>/g;
    let m;
    while ((m = re.exec(html))) {
      const rest = html.slice(m.index + m[0].length, m.index + m[0].length + 1200);
      const seg = rest.split("<h3")[0];
      const p = /<p[^>]*>([\s\S]*?)<\/p>/.exec(seg);
      const key = decodeEntities(m[1]).replace(/\s+/g, " ").trim().toLowerCase();
      if (p && !(key in map)) map[key] = decodeEntities(p[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    }
    if (!("open trails" in map)) throw new Error("Bear Creek trail count not found");
    const up = /(\d{1,2})\/(\d{1,2})\/(\d{2,4})\s+(\d{1,2}):(\d{2})\s*([ap])\.?m/i.exec(map["updated"] || "");
    const year = up ? (+up[3] < 100 ? 2000 + +up[3] : +up[3]) : null;
    return {
      runsOpen: int(map["open trails"]),
      liftsOpen: int(map["open lifts"]),
      snow24: amount(map["natural snow in the last 24 hours"]),
      baseText: depthText(map["base depth"]),
      updatedAt: up ? easternIso(year, +up[1] - 1, +up[2], hour12(up[4], up[6]), +up[5]) : null,
      notes: [map["primary surface"] && "Surface: " + map["primary surface"], map["tubing"] && "Tubing: " + map["tubing"]].filter(Boolean).join(" · "),
    };
  }

  /* ---------- OnTheSnow state page: every resort in the state ---------- */

  // The page lists the state's resorts in {pagination, data} holders (open ones
  // and the rest); gather all of them, once each.
  function otsState(html) {
    const rows = flightRows(html);
    const seen = new Map();
    const stack = Object.values(rows);
    let guard = 600000;
    while (stack.length && guard-- > 0) {
      const v = stack.pop();
      if (Array.isArray(v)) { for (const x of v) stack.push(x); continue; }
      if (!v || typeof v !== "object") continue;
      if ("pagination" in v && "data" in v) {
        const r = resolveRefs(rows, v);
        for (const x of Array.isArray(r?.data) ? r.data : []) if (x && typeof x.slug === "string") seen.set(x.slug, x);
      }
      for (const x of Object.values(v)) stack.push(x);
    }
    if (!seen.size) throw new Error("OnTheSnow state page had no resort list");
    return [...seen.values()].map((x) => ({
      slug: x.slug,
      title: String(x.title ?? ""),
      runsOpen: num(x.runs?.open),
      runsTotal: num(x.runs?.total),
      liftsOpen: num(x.lifts?.open),
      liftsTotal: num(x.lifts?.total),
      snow24: inches(x.snow?.last24),
      snow48: inches(x.snow?.last48),
      snow72: inches(x.snow?.last72),
      baseDepth: inches(x.snow?.base),
      midDepth: inches(x.snow?.middle),
      summitDepth: inches(x.snow?.summit),
      openFlag: num(x.status?.openFlag),
      openingDate: typeof x.status?.openingDate === "string" ? x.status.openingDate : null,
      closingDate: typeof x.status?.closingDate === "string" ? x.status.closingDate : null,
      updatedAt: typeof x.updatedAt === "string" ? x.updatedAt : null,
      forecast: (Array.isArray(x.forecast) ? x.forecast : []).filter((d) => d && typeof d.date === "string").map((d) => ({ date: d.date, snow: inches(d.snow) })),
    }));
  }

  /* ---------- Weather: National Weather Service (US) and Open-Meteo ---------- */

  // "New snow accumulation of 1 to 3 inches possible." → [1, 3]; none → null.
  const WORDN = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
  const wnum = (w) => (/^\d+$/.test(w) ? +w : WORDN[w.toLowerCase()] ?? null);
  function snowRange(text) {
    const t = String(text || "");
    const m = /snow(?: and sleet)? accumulation of ([^.]*?) possible/i.exec(t) || /snow(?: and sleet)? accumulation(?:s)? (?:of )?([^.]*?inch(?:es)?)/i.exec(t);
    if (!m) return null;
    const s = m[1].toLowerCase();
    let r;
    if ((r = /less than (?:a )?half (?:an )?inch/.exec(s))) return [0, 0.5];
    if ((r = /less than (one|an?) inch/.exec(s))) return [0, 1];
    if ((r = /(\w+) to (\w+) inch/.exec(s)) && wnum(r[1]) !== null && wnum(r[2]) !== null) return [wnum(r[1]), wnum(r[2])];
    if ((r = /(?:around|about|near) (\w+) inch/.exec(s)) && wnum(r[1]) !== null) return [wnum(r[1]), wnum(r[1])];
    if ((r = /up to (\w+) inch/.exec(s)) && wnum(r[1]) !== null) return [0, wnum(r[1])];
    return null;
  }
  // Weather kind from an NWS icon address (…/icons/land/day/rain,30/bkn?size=medium).
  function nwsKind(icon) {
    const m = /\/icons\/land\/(day|night)\/([a-z_]+)/.exec(String(icon || ""));
    if (!m) return null;
    const c = m[2];
    const k = /blizzard|snow/.test(c) ? (/rain|fzra|sleet/.test(c) ? "mix" : "snow")
      : /fzra|sleet/.test(c) ? "mix"
      : /tsra/.test(c) ? "storm"
      : /rain/.test(c) ? "rain"
      : /fog|haze|smoke|dust/.test(c) ? "fog"
      : /ovc/.test(c) ? "cloud"
      : /bkn/.test(c) ? "mostly"
      : /sct|few/.test(c) ? "partly"
      : /wind/.test(c) ? "wind"
      : "clear";
    return { kind: k, night: m[1] === "night" };
  }
  function nwsPoint(text) {
    const p = JSON.parse(text)?.properties;
    if (!p || !https(p.forecast)) throw new Error("NWS has no forecast for this spot");
    const rel = p.relativeLocation?.properties || {};
    return { forecast: p.forecast, office: String(p.gridId || ""), tz: typeof p.timeZone === "string" ? p.timeZone : null, near: rel.city ? `${rel.city}, ${rel.state}` : null };
  }
  // Twelve-hour periods paired into days: [{date, name, hi, lo, kind, text, pop, snow:[lo,hi], wind, night:{…}}].
  function nwsForecast(text) {
    const p = JSON.parse(text)?.properties;
    const periods = Array.isArray(p?.periods) ? p.periods : null;
    if (!periods || !periods.length) throw new Error("NWS forecast was empty");
    const days = [];
    for (const x of periods) {
      const date = String(x.startTime || "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const k = nwsKind(x.icon);
      const part = {
        name: String(x.name || ""), temp: num(x.temperature), kind: k?.kind || null,
        text: String(x.shortForecast || ""), detail: String(x.detailedForecast || ""),
        pop: num(x.probabilityOfPrecipitation?.value), wind: String(x.windSpeed || ""), dir: String(x.windDirection || ""),
        snow: snowRange(x.detailedForecast),
      };
      let d = days.find((y) => y.date === date);
      if (!d) { d = { date, day: null, night: null }; days.push(d); }
      if (x.isDaytime) d.day = part; else d.night = part;
    }
    const elev = num(p.elevation?.value);
    return {
      src: "NWS",
      updated: typeof p.updateTime === "string" ? p.updateTime : typeof p.generatedAt === "string" ? p.generatedAt : null,
      elevFt: elev === null ? null : Math.round(elev * 3.28084),
      days: days.map((d) => {
        const a = d.day, b = d.night, lo = (a?.snow?.[0] || 0) + (b?.snow?.[0] || 0), hi = (a?.snow?.[1] || 0) + (b?.snow?.[1] || 0);
        return {
          date: d.date, name: a?.name || b?.name || "", hi: a?.temp ?? null, lo: b?.temp ?? null,
          kind: (a || b).kind, text: (a || b).text, pop: Math.max(a?.pop || 0, b?.pop || 0) || null,
          snow: a?.snow || b?.snow ? [lo, hi] : null, wind: (a || b).wind, dir: (a || b).dir,
          day: a, night: b,
        };
      }),
    };
  }
  function nwsAlerts(text) {
    const f = JSON.parse(text)?.features;
    if (!Array.isArray(f)) throw new Error("NWS alerts answer was unexpected");
    return f.map((x) => x?.properties).filter((x) => x && x.event).map((x) => ({
      event: String(x.event), headline: String(x.headline || ""), severity: String(x.severity || ""),
      onset: typeof x.onset === "string" ? x.onset : null, ends: typeof (x.ends || x.expires) === "string" ? (x.ends || x.expires) : null,
      desc: String(x.description || "").slice(0, 1800), instr: String(x.instruction || "").slice(0, 900),
    })).filter((a, i, all) => all.findIndex((b) => b.event === a.event && b.headline === a.headline) === i);
  }
  // WMO weather codes as used by Open-Meteo.
  function wmoKind(c) {
    if (c === null || c === undefined) return null;
    return c >= 95 ? "storm" : (c >= 71 && c <= 77) || c === 85 || c === 86 ? "snow" : c === 66 || c === 67 || c === 56 || c === 57 ? "mix"
      : (c >= 51 && c <= 65) || (c >= 80 && c <= 82) ? "rain" : c === 45 || c === 48 ? "fog" : c === 3 ? "cloud" : c === 2 ? "partly" : c === 1 ? "partly" : "clear";
  }
  const WMO_TEXT = { clear: "Clear", partly: "Partly cloudy", mostly: "Mostly cloudy", cloud: "Cloudy", fog: "Fog", rain: "Rain", snow: "Snow", mix: "Freezing rain or sleet", storm: "Thunderstorms" };
  function openMeteo(text) {
    const j = JSON.parse(text);
    const d = j?.daily;
    if (!d || !Array.isArray(d.time)) throw new Error(j?.reason || "Open-Meteo answer was unexpected");
    return {
      src: "Open-Meteo", updated: new Date().toISOString(), elevFt: num(j.elevation) === null ? null : Math.round(j.elevation * 3.28084),
      days: d.time.map((date, i) => {
        const kind = wmoKind(num(d.weather_code?.[i]));
        const sn = num(d.snowfall_sum?.[i]);
        return {
          date, name: "", hi: num(d.temperature_2m_max?.[i]) === null ? null : Math.round(d.temperature_2m_max[i]),
          lo: num(d.temperature_2m_min?.[i]) === null ? null : Math.round(d.temperature_2m_min[i]),
          kind, text: WMO_TEXT[kind] || "", pop: num(d.precipitation_probability_max?.[i]),
          snow: sn !== null && sn >= 0.05 ? [sn, sn] : sn === null ? null : [0, 0],
          wind: num(d.wind_speed_10m_max?.[i]) === null ? "" : `${Math.round(d.wind_speed_10m_max[i])} mph`, dir: "",
          gust: num(d.wind_gusts_10m_max?.[i]),
        };
      }),
    };
  }

  /* ---------- OpenStreetMap runs and lifts, from the Overpass API ---------- */
  // For areas with no published trail map. The query asks for ski area outlines, downhill
  // runs and lifts within `radius` metres of the area's point, with their shapes.
  function osmQuery(lat, lon, radius) {
    const a = `(around:${Math.round(radius)},${(+lat).toFixed(5)},${(+lon).toFixed(5)})`;
    return `[out:json][timeout:25];(way["landuse"="winter_sports"]${a};relation["landuse"="winter_sports"]${a};way["piste:type"="downhill"]${a};way["aerialway"]${a};);out geom;`;
  }
  const LIFT_KINDS = { cable_car: "Tram", gondola: "Gondola", mixed_lift: "Gondola and chairs", chair_lift: "Chairlift", drag_lift: "Surface lift", "t-bar": "T-bar", "j-bar": "J-bar", platter: "Platter", rope_tow: "Rope tow", magic_carpet: "Carpet" };
  const RUN_LEVELS = { novice: "easy", easy: "easy", intermediate: "intermediate", advanced: "advanced", expert: "expert", extreme: "expert", freeride: "freeride" };
  const GENERIC_WORDS = new Set("ski skiing area areas resort resorts mountain mount mt the and of at club hill hills park center centre snow winter sports recreation rec".split(" "));
  const nameWords = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").split(" ").filter((w) => w && !GENERIC_WORDS.has(w));
  const flatName = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "");
  function nameMatch(a, b) {
    const fa = flatName(a), fb = flatName(b);
    if (!fa || !fb) return 0;
    if (fa === fb) return 1;
    if (Math.min(fa.length, fb.length) >= 5 && (fa.includes(fb) || fb.includes(fa))) return 0.8;
    const x = new Set(nameWords(a)), y = new Set(nameWords(b));
    if (!x.size || !y.size) return 0;
    let both = 0;
    for (const w of x) if (y.has(w)) both++;
    return both / (x.size + y.size - both);
  }
  function inRing(ring, x, y) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function boxOf(pts) {
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of pts) { if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; }
    return b;
  }
  const inBox = (p, b) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3];
  const share = (pts, b) => pts.filter((p) => inBox(p, b)).length / pts.length;
  function simplify(pts, tol) {
    if (pts.length < 3) return pts;
    const keep = new Uint8Array(pts.length);
    keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop();
      const [ax, ay] = pts[a], [bx, by] = pts[b];
      const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
      let max = 0, at = -1;
      for (let i = a + 1; i < b; i++) {
        const t = len ? Math.max(0, Math.min(1, ((pts[i][0] - ax) * dx + (pts[i][1] - ay) * dy) / len)) : 0;
        const ex = ax + t * dx - pts[i][0], ey = ay + t * dy - pts[i][1], d = ex * ex + ey * ey;
        if (d > max) { max = d; at = i; }
      }
      if (at > 0 && max > tol * tol) { keep[at] = 1; stack.push([a, at], [at, b]); }
    }
    return pts.filter((p, i) => keep[i]);
  }
  // opt: {lat, lon, names: [the area's names], radius}. Returns null when nothing is mapped there.
  // Shapes come back in metres: x east and y south from the map's top-left corner, w by h in size.
  function osmRunMap(input, opt) {
    let d = input;
    if (typeof input === "string") { try { d = JSON.parse(input); } catch (e) { d = null; } }
    if (!d || !Array.isArray(d.elements)) throw new Error("OpenStreetMap sent something other than map data");
    if (!d.elements.length && typeof d.remark === "string" && /error|timed out|memory/i.test(d.remark)) throw new Error(d.remark.replace(/^\s*runtime error:\s*/i, "").slice(0, 120));
    const lat0 = +opt.lat, lon0 = +opt.lon;
    const kx = 111320 * Math.cos((lat0 * Math.PI) / 180), ky = 110540;
    const line = (geom) => (Array.isArray(geom) ? geom.filter((g) => g && Number.isFinite(g.lat) && Number.isFinite(g.lon)).map((g) => [(g.lon - lon0) * kx, (lat0 - g.lat) * ky]) : []);
    const label = (s) => (typeof s === "string" && s.trim() ? s.trim().slice(0, 60) : null);
    const gone = (t) => ["disused", "abandoned", "piste:abandoned", "piste:disused", "demolished"].some((k) => t[k] === "yes") || /abandoned|disused/.test(t["piste:status"] || "");
    const areas = [], runs = [], lifts = [];
    for (const e of d.elements) {
      const t = e.tags || {};
      if (t.landuse === "winter_sports") {
        const rings = (e.type === "way" ? [line(e.geometry)] : (e.members || []).filter((m) => m.type === "way" && m.role !== "inner").map((m) => line(m.geometry))).filter((r) => r.length >= 2);
        if (rings.length) areas.push({ name: label(t.name), rings });
      } else if (e.type !== "way" || gone(t)) continue;
      else if (t["piste:type"] === "downhill") {
        const p = line(e.geometry);
        if (p.length >= 2) runs.push({ d: RUN_LEVELS[t["piste:difficulty"]] || "", n: label(t.name || t["piste:name"]), a: t.area === "yes" ? 1 : 0, p });
      } else if (LIFT_KINDS[t.aerialway]) {
        const p = line(e.geometry);
        if (p.length >= 2) lifts.push({ k: t.aerialway, n: label(t.name), p });
      }
    }
    // Which ski area outline is this one: by name, else the one around the point, else one close by.
    const names = (opt.names || []).filter(Boolean);
    for (const a of areas) {
      a.box = boxOf(a.rings.flat());
      const closed = a.rings.filter((r) => r.length > 3 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1]);
      a.inside = closed.length ? closed.some((r) => inRing(r, 0, 0)) : inBox([0, 0], a.box);
      a.score = Math.max(0, ...names.map((n) => nameMatch(n, a.name)));
      a.dist = Math.hypot(Math.max(a.box[0], 0, -a.box[2]), Math.max(a.box[1], 0, -a.box[3]));
      a.size = (a.box[2] - a.box[0]) * (a.box[3] - a.box[1]);
    }
    const pick = areas.filter((a) => a.score >= 0.5).sort((x, y) => y.score - x.score || x.dist - y.dist)[0]
      || areas.filter((a) => a.inside).sort((x, y) => x.size - y.size)[0]
      || areas.filter((a) => a.dist < 600).sort((x, y) => x.dist - y.dist)[0] || null;
    let keep;
    if (pick) {
      const m = 250, b = [pick.box[0] - m, pick.box[1] - m, pick.box[2] + m, pick.box[3] + m];
      keep = (f) => share(f.p, b) >= 0.6;
    } else {
      // No outline of its own: everything close by, except what sits inside another area's outline.
      keep = (f) => !areas.some((o) => share(f.p, o.box) >= 0.6);
    }
    const kr = runs.filter(keep), kl = lifts.filter(keep);
    if (!kr.length && !kl.length) return null;
    const all = [...kr, ...kl].flatMap((f) => f.p);
    let [x0, y0, x1, y1] = boxOf(all);
    // Pad, keep it at least 300 m across, and not too long and thin to read.
    let w = Math.max(x1 - x0, 300), h = Math.max(y1 - y0, 300);
    if (w > h * 2.2) h = w / 2.2;
    if (h > w * 1.6) w = h / 1.6;
    const pad = Math.max(w, h) * 0.06;
    x0 = (x0 + x1) / 2 - w / 2 - pad; y0 = (y0 + y1) / 2 - h / 2 - pad;
    w += 2 * pad; h += 2 * pad;
    const tol = Math.max(2, Math.max(w, h) / 900);
    const out = (p) => simplify(p, tol).map(([x, y]) => [Math.round(x - x0), Math.round(y - y0)]);
    return {
      area: pick?.name || null,
      w: Math.round(w), h: Math.round(h),
      outline: pick ? pick.rings.map(out) : [],
      runs: kr.map((f) => ({ d: f.d, n: f.n, a: f.a, p: out(f.p) })),
      lifts: kl.map((f) => ({ k: f.k, n: f.n, p: out(f.p) })),
    };
  }

  /* ---------- ski news, from the sites' public RSS feeds ---------- */
  const NEWS_FEEDS = [
    { id: "un", n: "Unofficial Networks", u: "https://unofficialnetworks.com/feed/", mixed: true },
    { id: "sb", n: "SnowBrains", u: "https://snowbrains.com/feed/" },
    { id: "ft", n: "First Tracks!! Online", u: "https://www.firsttracksonline.com/feed/" },
    { id: "sam", n: "SAM Magazine", u: "https://www.saminfo.com/feed/" },
    { id: "storm", n: "Storm Skiing Journal", u: "https://www.stormskiing.com/feed" },
  ];
  const NEWS_UA = "SnowStoke/1.0 (desktop ski news reader)";
  function xmlField(block, tag) {
    const m = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i").exec(block);
    if (!m) return "";
    const cd = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(m[1]);
    return cd ? cd[1] : decodeEntities(m[1]);
  }
  const oneLine = (s) => htmlToText(s).replace(/\s+/g, " ").trim();
  // Headline, link, time and the first lines of each story (no pictures, no full text).
  function rss(xml, src) {
    const text = String(xml || "");
    const blocks = text.match(/<item[\s>][\s\S]*?<\/item>/gi) || text.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
    const out = [];
    for (const b of blocks) {
      const t = oneLine(xmlField(b, "title"));
      let u = oneLine(xmlField(b, "link"));
      if (!u) { const m = /<link\b[^>]*href="([^"]+)"/i.exec(b); if (m) u = decodeEntities(m[1]); }
      const at = Date.parse((xmlField(b, "pubDate") || xmlField(b, "published") || xmlField(b, "updated") || xmlField(b, "dc:date")).trim());
      let s = oneLine(xmlField(b, "description") || xmlField(b, "summary") || xmlField(b, "content:encoded") || xmlField(b, "content"))
        .replace(/\s*The post .{0,300}? appeared first on .{0,160}$/i, "")
        .replace(/\s*(\[(…|\.\.\.|&hellip;)\]|Continue reading.*|Read more.*|\(more…\))$/i, "").trim();
      if (s.length > 220) s = s.slice(0, 220).replace(/\s+\S*$/, "").replace(/[\s,;:.–—-]+$/, "") + "…";
      if (!t || !https(u) && !/^http:\/\//.test(u)) continue;
      out.push({ t: t.slice(0, 220), u, d: Number.isFinite(at) ? new Date(at).toISOString() : null, s, src: src || "" });
    }
    return out;
  }
  // From sites that also post general outdoors news, only stories about skiing, snow or the mountains.
  const SKI_WORDS = /\b(ski\w*|snow\w*|resorts?|mountains?|mount|mt|chair ?lifts?|lifts?|gondolas?|trams?|avalanches?|powder|slopes?|pistes?|slalom|downhill|world cup|backcountry|freeride|alps|alpine|winter|storms?|glaciers?|apr[eè]s|season pass(es)?|epic|ikon|climb\w*|summit)\b/i;
  const MIXED = new Set(NEWS_FEEDS.filter((f) => f.mixed).map((f) => f.n));
  // Newest first, the last `days` days, no repeats, at most `per` stories from one site.
  function mergeNews(lists, opt = {}) {
    const now = opt.now || Date.now(), days = opt.days || 10, max = opt.max || 70, per = opt.per || 18;
    const all = lists.flat().filter((x) => x && x.d && now - Date.parse(x.d) < days * 864e5 && Date.parse(x.d) < now + 36e5 && (!MIXED.has(x.src) || SKI_WORDS.test(`${x.t} ${x.s}`)));
    all.sort((a, b) => Date.parse(b.d) - Date.parse(a.d));
    const seen = new Set(), count = {}, out = [];
    for (const x of all) {
      const k1 = x.u.replace(/[?#].*$/, "").replace(/\/+$/, "").toLowerCase(), k2 = x.t.toLowerCase().replace(/[^a-z0-9]+/g, "");
      if (seen.has(k1) || seen.has(k2) || (count[x.src] || 0) >= per) continue;
      seen.add(k1); seen.add(k2); count[x.src] = (count[x.src] || 0) + 1;
      out.push(x);
      if (out.length >= max) break;
    }
    return out;
  }

  /* ---------- Chamonix valley: which ski area has the best snow ---------- */
  // Each area's mid-mountain and top (approximate points, metres), the way its slopes face and how
  // exposed they are. base: snow quality with nothing new; keep: how well it holds snow from days before.
  const CHAM_AREAS = [
    { id: "grands-montets", n: "Grands Montets", town: "Argentière", mid: [45.966, 6.942, 1970], top: [45.954, 6.955, 2750], face: "north", exp: 1, trees: 0, base: 35, keep: 0.45, flat: 6,
      about: "High, north-facing and partly glaciated: the snow stays cold and dry the longest.", lifts: /lognan|plan joran|bochard|grands[- ]montets/i },
    { id: "brevent-flegere", n: "Brévent–Flégère", town: "Chamonix", mid: [45.9325, 6.855, 2000], top: [45.934, 6.838, 2525], face: "south", exp: 0.9, trees: 0, base: 26, keep: 0.2, flat: 4,
      about: "Faces south across to Mont Blanc: the sunniest area, so its snow softens and crusts first.", lifts: /planpraz|br[eé]vent|fl[eé]g[eè]re|index/i },
    { id: "balme", n: "Le Tour–Balme–Vallorcine", town: "Le Tour", mid: [46.013, 6.953, 1850], top: [46.0275, 6.9697, 2200], face: "mixed", exp: 1, trees: 0.4, base: 28, keep: 0.35, flat: 0,
      about: "Wide open slopes at the head of the valley, with trees on the Vallorcine side.", lifts: /charamillon|vallorcine|balme|le tour/i },
    { id: "les-houches", n: "Les Houches", town: "Les Houches", mid: [45.885, 6.78, 1400], top: [45.873, 6.755, 1900], face: "north", exp: 0.35, trees: 1, base: 24, keep: 0.3, flat: 0,
      about: "Lower, north-facing runs through the trees: the best visibility and shelter in a storm.", lifts: /prarion|bellevue|houches/i },
  ];
  const VALLEY_VARS = ["temperature_2m", "snowfall", "rain", "precipitation", "freezing_level_height", "wind_speed_10m", "wind_gusts_10m", "cloud_cover", "visibility", "sunshine_duration"];
  // One Open-Meteo request for all eight points: Météo-France's model by default.
  function valleyQuery(model = "meteofrance_seamless") {
    const pts = CHAM_AREAS.flatMap((a) => [a.mid, a.top]);
    return "https://api.open-meteo.com/v1/forecast?latitude=" + pts.map((p) => p[0]).join(",") + "&longitude=" + pts.map((p) => p[1]).join(",") +
      "&elevation=" + pts.map((p) => p[2]).join(",") + "&hourly=" + VALLEY_VARS.join(",") + (model ? "&models=" + model : "") +
      "&timezone=Europe%2FParis&past_days=3&forecast_days=4&wind_speed_unit=kmh";
  }
  function valleyParse(text) {
    let j = JSON.parse(text);
    if (j && !Array.isArray(j)) { if (j.error) throw new Error(j.reason || "Open-Meteo error"); j = [j]; }
    if (!Array.isArray(j) || j.length !== CHAM_AREAS.length * 2) throw new Error("Open-Meteo answer was unexpected");
    return j.map((p) => {
      const hr = p?.hourly || {};
      if (!Array.isArray(hr.time) || hr.time.length < 48) throw new Error("Open-Meteo answer had no hourly forecast");
      const col = (k) => (Array.isArray(hr[k]) ? hr[k].map(num) : hr.time.map(() => null));
      return { time: hr.time, t: col("temperature_2m"), sn: col("snowfall"), rn: col("rain"), pr: col("precipitation"), fz: col("freezing_level_height"), w: col("wind_speed_10m"), g: col("wind_gusts_10m"), cc: col("cloud_cover"), vis: col("visibility"), sun: col("sunshine_duration"), elev: num(p.elevation) };
    });
  }
  // Snow (cm) and rain (mm) in one hour at one point, corrected for the point's own temperature.
  function hourWet(p, i) {
    const t = p.t[i], sn = p.sn[i], rn = p.rn[i], pr = p.pr[i];
    let s = sn ?? (pr !== null && t !== null && t <= 0.5 ? pr * 0.7 : 0);
    let r = rn ?? (pr !== null ? Math.max(0, pr - (sn ?? 0) / 0.7) : 0);
    if (t !== null && t <= -0.5 && r > 0) { s += r * 0.7; r = 0; }
    if (t !== null && t >= 2 && s > 0) { r += s / 0.7; s = 0; }
    return [Math.max(0, s), Math.max(0, r)];
  }
  const r1v = (v) => (num(v) === null ? null : Math.round(v * 10) / 10);
  // Per ride day and area: snow overnight (16:00 the day before to 09:00), during the lift day (to 16:00)
  // and in the two days before; then the lift day's warmth, wind, cloud, sun and freezing level.
  function valleySummary(points, at) {
    const days = {};
    const time = points[0].time;
    for (let i9 = 0; i9 < time.length; i9++) {
      if (!/T09:00$/.test(time[i9]) || i9 - 64 < 0 || i9 + 7 >= time.length) continue;
      const date = time[i9].slice(0, 10);
      const out = {};
      CHAM_AREAS.forEach((a, k) => {
        const ps = [points[2 * k], points[2 * k + 1]];
        if (ps.some((p) => p.t[i9] === null)) return;
        const sum = (p, from, to, f) => { let x = 0; for (let i = from; i <= to; i++) x += f(p, i); return x; };
        const wet = (p, from, to, w) => sum(p, from, to, (q, i) => hourWet(q, i)[w]);
        const vals = (p, key, from, to) => p[key].slice(from, to + 1).filter((v) => v !== null);
        const max = (xs) => (xs.length ? Math.max(...xs) : null), mean = (xs) => (xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null);
        const [mid, top] = ps;
        const both = (f) => (f(mid) + f(top)) / 2;
        const fzs = vals(mid, "fz", i9, i9 + 7);
        const tMid = max(vals(mid, "t", i9, i9 + 7));
        out[a.id] = {
          fresh: r1v(both((p) => wet(p, i9 - 16, i9, 0))), during: r1v(both((p) => wet(p, i9 + 1, i9 + 7, 0))), recent: r1v(both((p) => wet(p, i9 - 64, i9 - 17, 0))),
          rain: r1v(wet(mid, i9 - 16, i9 + 7, 1)), tMid: r1v(tMid), tMidMin: r1v(Math.min(...vals(mid, "t", i9, i9 + 7))), tTop: r1v(max(vals(top, "t", i9, i9 + 7))),
          gust: r1v(max(vals(top, "g", i9, i9 + 7))), gustNight: r1v(max(vals(top, "g", i9 - 16, i9))),
          cloud: r1v(mean(vals(mid, "cc", i9, i9 + 7).concat(vals(top, "cc", i9, i9 + 7)))), vis: r1v(max(vals(mid, "vis", i9, i9 + 7)) === null ? null : Math.min(...vals(mid, "vis", i9, i9 + 7).concat(vals(top, "vis", i9, i9 + 7)))),
          sun: r1v(vals(mid, "sun", i9 + 1, i9 + 7).reduce((s, v) => s + v, 0) / 3600),
          snowing: [mid, top].map((p) => { let n = 0; for (let i = i9 + 1; i <= i9 + 7; i++) if (hourWet(p, i)[0] >= 0.2) n++; return n; }).reduce((m, v) => Math.max(m, v), 0),
          fz: fzs.length ? Math.round(Math.max(...fzs)) : tMid === null ? null : Math.round(a.mid[2] + tMid / 0.0065),
        };
      });
      if (Object.keys(out).length === CHAM_AREAS.length) days[date] = out;
    }
    return { at: at || new Date().toISOString(), days };
  }
  const cmIn = (cm) => { const i = cm / 2.54; return `${i >= 9.5 ? Math.round(i) : Math.round(i * 2) / 2}″ (${Math.round(cm)} cm)`; };
  const fOf = (c) => `${Math.round((c * 9) / 5 + 32)}°F`;
  const mphOf = (k) => `${Math.round(k / 1.609)} mph`;
  const VALLEY_LABELS = [[70, "Best snow"], [50, "Good"], [30, "Fair"], [-1, "Poor"]];
  // A 0–100 score for the snow at each area on one day, with the reasons in plain words, best first.
  function rankValley(summary, date) {
    const day = summary?.days?.[date];
    if (!day) return null;
    const areas = CHAM_AREAS.map((a) => {
      const m = day[a.id];
      const why = [];
      // New snow counts most; snow from the two days before adds at most 20 points (it's tracked out by then).
      const S = m.fresh + 0.6 * m.during + a.keep * m.recent;
      let sc = a.base + Math.min(60, 12 * Math.sqrt(Math.max(0, m.fresh + 0.6 * m.during)) + Math.min(20, 8 * Math.sqrt(Math.max(0, a.keep * m.recent))));
      if (m.fresh >= 1) why.push(`${cmIn(m.fresh)} of new snow overnight${m.during >= 1 ? `, and ${cmIn(m.during)} more during the day` : ""}${m.recent >= 10 ? `, on top of ${cmIn(m.recent)} from the two days before` : ""}.`);
      else if (m.during >= 1) why.push(`Snow during the day: ${cmIn(m.during)}.`);
      else if (m.recent >= 5) why.push(`No new snow overnight; ${cmIn(m.recent)} fell in the two days before.`);
      else why.push("No new snow in the last three days.");
      if (m.gust >= 40) {
        const pen = a.exp * (m.gust < 60 ? 8 : m.gust < 80 ? 18 : 30);
        sc -= pen;
        why.push(a.exp < 0.5 ? `Gusts to ${mphOf(m.gust)} up top, but the trees are sheltered.` : m.gust >= 60 ? `Gusts to ${mphOf(m.gust)} up top: the upper lifts may close.` : `Windy up top, with gusts to ${mphOf(m.gust)}.`);
      }
      if (m.gustNight >= 60 && m.fresh >= 5 && a.exp >= 0.5) { sc -= 6 * a.exp; why.push("Strong wind overnight will have packed or blown away the new snow on open slopes."); }
      const storm = m.snowing >= 3 || (m.cloud >= 90 && m.during >= 1);
      if (storm && a.trees) { sc += 10 * a.trees; why.push(a.trees >= 1 ? "Snowing with low cloud: the trees keep the light good." : "Snowing with low cloud: head for the trees on the Vallorcine side."); }
      else if (storm && a.flat) { sc -= a.flat; why.push("Snowing and cloudy: flat light on the open, high slopes."); }
      if (m.rain >= 1) { sc -= Math.min(30, 8 * m.rain); why.push(`Rain at mid-mountain (${Math.round(m.rain)} mm): expect crust or wet snow lower down.`); }
      if (m.tMid > 0) {
        sc -= Math.min(20, 4 * m.tMid) * (a.face === "south" && m.sun >= 3 ? 1.3 : 1);
        why.push(`Mild: ${fOf(m.tMid)} at mid-mountain, so the snow gets heavy.`);
      } else if (a.face === "south" && m.sun >= 3 && m.tMid > -6) {
        sc -= 5;
        why.push(m.fresh + m.during >= 5 ? "Sunny and south-facing: ride it early, before the sun softens it." : "Sunny and south-facing: firm in the morning, softer after lunch.");
      } else if (m.tMid <= -4 && S >= 5) why.push(`Cold (${fOf(m.tMid)} at mid-mountain): the snow stays light and dry.`);
      if (a.face === "north" && a.base >= 30 && m.fresh < 2 && m.during < 2 && m.tMid <= 0) why.push("North-facing and high: the best-kept snow in the valley.");
      const score = Math.max(0, Math.min(100, Math.round(sc)));
      return { id: a.id, n: a.n, town: a.town, about: a.about, score, label: VALLEY_LABELS.find(([x]) => score >= x)[1], why, m };
    });
    areas.sort((x, y) => y.score - x.score);
    return { date, areas };
  }
  // The day to plan for: today until 15:00 in Chamonix, then tomorrow.
  function parisNow(d) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d || new Date()).map((p) => [p.type, p.value]));
    return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: +parts.hour, minute: +parts.minute };
  }
  function rideDay(d) {
    const p = parisNow(d);
    if (p.hour < 15) return p.date;
    const t = new Date(Date.UTC(+p.date.slice(0, 4), +p.date.slice(5, 7) - 1, +p.date.slice(8, 10) + 1));
    return t.toISOString().slice(0, 10);
  }

  /* ---------- Chamonix tourist office pages (read live in the app, for the user's own use) ---------- */
  function chamonixLifts(html) {
    const lines = htmlToText(html).split("\n").map((l) => l.trim());
    const start = lines.findIndex((l) => /real-time operating hours|opening dates for ski lifts/i.test(l));
    const out = [];
    for (let i = Math.max(0, start); i < lines.length; i++) {
      const l = lines[i];
      if (/^ski area opening information/i.test(l)) break;
      const m = /^(.*\S)\s*:\s*(open|closed|ouvert|ouverte|fermé|fermée)\.?$/i.exec(l);
      if (m) out.push({ n: m[1].split(/\s+:\s+/).pop().replace(/\s+/g, " "), open: /^(open|ouvert)/i.test(m[2]) });
      else if (out.length && /closure|fermeture|from|until|jusqu/i.test(l) && l.length < 160) out[out.length - 1].note = l;
    }
    if (!out.length) throw new Error("no lift status found on the page");
    return out;
  }
  const RISK = { faible: [1, "Low"], limite: [2, "Moderate"], marque: [3, "Considerable"], fort: [4, "High"], "tres fort": [5, "Very high"] };
  // "Au-dessus de 1800m indice de risque marqué, plus bas indice limité." in English.
  function avalancheEnglish(fr) {
    const s = String(fr || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const found = [...s.matchAll(/tres fort|faible|limitee?|marquee?|fort/g)].map((m) => RISK[m[0].startsWith("limit") ? "limite" : m[0].startsWith("marqu") ? "marque" : m[0]]);
    const lvl = (r) => `${r[0]} – ${r[1]}`;
    const alt = /(\d{3,4})\s?m\b/.exec(s);
    if (found.length >= 2 && alt) {
      const above = s.search(/au[- ]dessus/), below = s.search(/(en|au)[- ]dessous|\bsous\b/);
      const [lo, hi] = below >= 0 && (above < 0 || below < above) ? [found[0], found[1]] : [found[1], found[0]];
      const m = +alt[1];
      return { text: `Above ${m.toLocaleString("en-US")} m (${(Math.round((m * 3.28084) / 100) * 100).toLocaleString("en-US")} ft): ${lvl(hi)}. Below: ${lvl(lo)}.`, max: Math.max(hi[0], lo[0]), alt: m, hi: hi[0], lo: lo[0] };
    }
    if (found.length) { const top = found.reduce((a, b) => (b[0] > a[0] ? b : a)); return { text: `${lvl(top)} across the valley.`, max: top[0] }; }
    const n = /\b([1-5])\s*\/\s*5\b/.exec(s);
    return n ? { text: `Level ${n[1]} of 5.`, max: +n[1] } : null;
  }
  // The live page: the season's openings line, the avalanche risk and Météo-France's station readings.
  function chamonixLive(html) {
    const lines = htmlToText(html).split("\n").map((l) => l.trim()).filter(Boolean);
    const out = { season: null, avalanche: null, stations: [] };
    const so = lines.findIndex((l) => /ski resort openings/i.test(l));
    if (so >= 0 && lines[so + 1] && lines[so + 1].length < 200) out.season = lines[so + 1];
    const ar = lines.findIndex((l) => /^avalanche risk$/i.test(l));
    if (ar >= 0) {
      const day = /^(mon|tue|wed|thu|fri|sat|sun|lun|mar|mer|jeu|ven|sam|dim)[a-z]*\.?\s+\d{1,2}\s+[a-zéû]+/i.test(lines[ar + 1] || "") ? lines[ar + 1] : null;
      const fr = lines[ar + (day ? 2 : 1)] || "";
      if (fr && !/^see more/i.test(fr)) out.avalanche = { day, fr, en: avalancheEnglish(fr) };
    }
    let st = null;
    for (const l of lines) {
      const head = /^(.+?)\s+-\s+(\d{3,4})\s?m$/.exec(l);
      if (head) { st = { n: head[1], m: +head[2], t: null, g: null, sd: null, upd: null }; out.stations.push(st); continue; }
      if (!st) continue;
      let x;
      if ((x = /^(-?\d+(?:[.,]\d+)?)\s*°C$/.exec(l))) st.t = parseFloat(x[1].replace(",", "."));
      else if ((x = /^gusts?\s+(\d+)\s*km\/h$/i.exec(l))) st.g = +x[1];
      else if ((x = /^(\d+(?:[.,]\d+)?)\s*(cm|m)\s*snow\s*depth$/i.exec(l))) st.sd = Math.round(parseFloat(x[1].replace(",", ".")) * (x[2].toLowerCase() === "m" ? 100 : 1));
      else if ((x = /^update\s+(.+)$/i.exec(l))) { st.upd = x[1]; st = null; }
    }
    if (!out.avalanche && !out.stations.length) throw new Error("no avalanche risk or station readings found on the page");
    return out;
  }

  /* ---------- Météo-France's avalanche bulletin as the tourist office's page shows it (read live in the app, for the user's own use) ---------- */
  const MONTH_N = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
    janvier: 1, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, aout: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12 };
  const MONTH_EN = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
  const MONTH_FR = ["janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre", "octobre", "novembre", "decembre"];
  const WEEKDAY_EN = ["sun", "mon", "tues", "wednes", "thurs", "fri", "satur"];
  const fold = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const pad2 = (n) => String(n).padStart(2, "0");
  // A clock time in Chamonix as an ISO time with its offset (+01:00 in winter, +02:00 in summer).
  function parisIso(y, mo, d, hh = 0, mm = 0) {
    const day = `${y}-${pad2(mo)}-${pad2(d)}`;
    for (const off of ["+01:00", "+02:00"]) {
      const iso = `${day}T${pad2(hh)}:${pad2(mm)}:00${off}`;
      const p = parisNow(new Date(iso));
      if (p.date === day && p.hour === hh && p.minute === mm) return iso;
    }
    return `${day}T${pad2(hh)}:${pad2(mm)}:00+01:00`;
  }
  // "Sunday 20 December 2026 à 16:00" or "lundi 21 décembre 2026 à 16h" in Chamonix time.
  function frDateTime(s) {
    const m = /(\d{1,2})\s+([a-z\u00e0-\u00ff]+)\.?\s+(\d{4})(?:\D{1,12}?(\d{1,2})\s*[:h]\s*(\d{2})?)?/i.exec(String(s || ""));
    const mo = m && MONTH_N[fold(m[2])];
    return mo ? parisIso(+m[3], mo, +m[1], m[4] != null ? +m[4] : 0, m[5] != null ? +m[5] : 0) : null;
  }
  // The European avalanche problems, as the bulletin's French wording names them. The explanations are SnowStoke's own.
  const AV_PROBLEMS = [
    { k: "new", n: "New snow", d: "Snow from the latest storm that hasn’t bonded yet: worst while it snows and just after." },
    { k: "wind", n: "Wind slabs", d: "Snow the wind has packed into slabs, mostly on slopes sheltered from it near ridges and in gullies. Often easy to trigger." },
    { k: "persistent", n: "Persistent weak layer", d: "A fragile layer buried in the snowpack that can still give way days or weeks later, and the avalanches can be large." },
    { k: "wet", n: "Wet snow", d: "Snow weakened by warmth, sun or rain, usually at its worst in the afternoon." },
    { k: "glide", n: "Gliding snow", d: "The whole snowpack sliding on smooth ground such as grass or rock slabs. It can let go at any hour, so don’t linger below cracks in the snow." },
  ];
  function avalancheProblems(text, natural) {
    const s = fold(text), typ = /situation avalancheuse typique\s*:?\s*([^\n]+)/.exec(s), src = typ ? typ[1] : s;
    const on = new Set();
    if (typ ? /neige (fraiche|recente)/.test(src) : /neige (fraiche|recente)|averses?|chutes? de neige/.test(fold(natural))) on.add("new");
    if (/plaques? (a vent|friables?)|neige ventee|accumulations? de neige/.test(src)) on.add("wind");
    if (/couches? fragiles?|sous[- ]couches? fragiles?|givre (de surface )?enfoui|gobelets|faces planes/.test(src)) on.add("persistent");
    if (/neige (humide|mouillee)|humidification|avalanches? humides?|coulees? humides?|neige lourde/.test(src)) on.add("wet");
    if (/glissement|avalanches? de fond|plaques? de fond|gueules? de baleine/.test(src)) on.add("glide");
    return AV_PROBLEMS.filter((p) => on.has(p.k)).map((p) => p.k);
  }
  // https://en.chamonix.com/bulletin-avalanche: when it was written and until when it holds, the danger, the avalanche
  // problems, the French text, and its pictures (danger by altitude, the slopes rose, snow depth, new snow).
  function chamonixAvalanche(html) {
    const s = String(html);
    const one = (re) => { const m = re.exec(s); return m ? htmlToText(m[1]).replace(/\s+/g, " ").trim() || null : null; };
    const para = (cls) => {
      const m = new RegExp(`<p class="${cls}">([\\s\\S]*?)</p>`, "i").exec(s);
      return m ? decodeEntities(m[1].replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ")).split("\n").map((l) => l.replace(/[ \t\u00a0]+/g, " ").trim()).filter(Boolean) : [];
    };
    const after = (lbl) => one(new RegExp(`<strong>\\s*${lbl}[^<]*</strong>([\\s\\S]*?)(?:<br|</div>)`, "i"));
    const pics = (from, to) => {
      const i = s.search(from);
      if (i < 0) return [];
      const j = s.slice(i).search(to);
      const seg = s.slice(i, j > 0 ? i + j : i + 400000);
      return [...seg.matchAll(/src="(data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]+)"/gi)].map((m) => m[1].replace(/\s+/g, "")).filter((u) => u.length < 300000);
    };
    const summary = one(/<div class="commentaire">([\s\S]*?)<\/div>/i);
    const stability = para("text_stabilite");
    if (!summary && !stability.length) throw new Error("no avalanche bulletin found on the page");
    const natural = after("D[ée]parts spontan[ée]s"), skier = after("D[ée]clenchements (?:skieurs|provoqu[ée]s)");
    const [alt, rose] = pics(/class="image-risque"/i, /<\/div>/i);
    const [depth, fresh] = pics(/class="row neige"/i, /class="meteo-legende"/i);
    const max = /images\/meteo\/risque-([1-5])\./i.exec(s);
    return {
      massif: one(/MASSIF\s*:\s*([^<]+)</i),
      written: frDateTime(one(/(?:written on|r[ée]dig[ée] le)\s*(?:<[^>]+>\s*)*([^<]+)/i)),
      until: frDateTime(one(/(?:assessment until|risques? jusqu(?:[’']|&#0?39;|&rsquo;)au)\s*(?:<[^>]+>\s*)*([^<]+)/i)),
      max: max ? +max[1] : null,
      summary, en: avalancheEnglish(summary), natural, skier,
      problems: avalancheProblems([...stability, natural, skier].join("\n"), natural),
      stability, quality: para("text_qualite"),
      img: { alt: alt || null, rose: rose || null, depth: depth || null, fresh: fresh || null },
    };
  }

  /* ---------- The tourist office's events calendar (read live in the app, for the user's own use) ---------- */
  const CHAM_SITE = "https://en.chamonix.com";
  const calendarUrl = (day, page) => `${CHAM_SITE}/events/calendar-of-events?from=${day.slice(8)}-${day.slice(5, 7)}-${day.slice(0, 4)}&to=${day.slice(8)}-${day.slice(5, 7)}-${day.slice(0, 4)}${page ? "&page=" + page : ""}`;
  // One page of the calendar (20 events a page): each event's title, page, date label and village.
  function chamonixEventList(html) {
    const out = [];
    for (const part of String(html).split(/<div class="objet-touristique\b/i).slice(1)) {
      const tag = part.slice(0, part.indexOf(">"));
      const attr = (k) => { const m = new RegExp(`\\b${k}="([^"]*)"`).exec(tag); return m ? decodeEntities(m[1]).trim() : ""; };
      const t = attr("data-title"), u = attr("data-url");
      if (!t || !/^\/[^/\\]/.test(u)) continue;
      const lab = /<div class="etiquette">\s*([^<]*?)\s*<\/div>/i.exec(part), town = /<div class="ville">\s*([^<]*?)\s*<\/div>/i.exec(part);
      if (!out.some((x) => x.url === CHAM_SITE + u)) out.push({ t, url: CHAM_SITE + u, label: lab ? lab[1] : "", town: town ? decodeEntities(town[1]).replace(/^(in|à)\s+/i, "") : "" });
    }
    return out;
  }
  // How many days a calendar label spans: "22/12/2026" 1, "22-23/12/26" 2, "17/12-04/01/27" 19, "01/01-31/12/26" 365.
  function eventLabelDays(label) {
    const m = /^(\d{1,2})(?:\/(\d{1,2}))?(?:\/(\d{2,4}))?\s*-\s*(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(String(label || "").trim());
    if (!m) return 1;
    const yr = (x) => (+x < 100 ? 2000 + +x : +x);
    const y2 = yr(m[6]), mo2 = +m[5], mo1 = m[2] ? +m[2] : mo2;
    const y1 = m[3] ? yr(m[3]) : mo1 > mo2 ? y2 - 1 : y2;
    return Math.round((Date.UTC(y2, mo2 - 1, +m[4]) - Date.UTC(y1, mo1 - 1, +m[1])) / 864e5) + 1;
  }
  // A <div> that opens at "at" in s: what is inside it, nested divs and all, and where its closing tag ends.
  function divAt(s, at) {
    const start = s.indexOf(">", at) + 1, re = /<div\b|<\/div\s*>/gi;
    re.lastIndex = start;
    for (let depth = 1, m; start && (m = re.exec(s)); ) if (!(depth += m[0][1] === "/" ? -1 : 1)) return { inner: s.slice(start, m.index), end: m.index + m[0].length };
    return { inner: start ? s.slice(start) : "", end: s.length };
  }
  // An event's own page: its schema.org data and its "Presentation", "Rates" and "Opening dates" tabs.
  function chamonixEvent(html) {
    const s = String(html);
    let ld = null;
    for (const m of s.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)) {
      try { const j = JSON.parse(m[1]); ld = (Array.isArray(j) ? j : [j]).find((x) => x && x["@type"] === "Event") || null; } catch (e) { ld = null; }
      if (ld) break;
    }
    const tabHtml = (k) => { const m = new RegExp(`<div class="onglet-content[^"]*" data-onglet="${k}">`, "i").exec(s); return m ? divAt(s, m.index).inner : ""; };
    const lines = (x) => htmlToText(x).split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
    const dates = lines(tabHtml("ouvertures"));
    if (!ld && !dates.length) throw new Error("no event details found on the page");
    // The presentation: its icons are font ligatures ("escalator_warning") to leave out, and an age block reads
    // "minimum age" then "4 years old"; the rest is the description, in paragraphs.
    let pres = tabHtml("presentation").replace(/<div class="picto[^"]*">[\s\S]*?<\/div>/gi, "")
      .replace(/<(span|i)\b[^>]*class="[^"]*material-(?:icons|symbols)[^"]*"[^>]*>[\s\S]*?<\/\1>/gi, "");
    const ages = [];
    for (let m, n = 0; n < 4 && (m = /<div class="age-min-max[^"]*">/i.exec(pres)); n++) {
      const b = divAt(pres, m.index), parts = lines(b.inner);
      for (let i = 0; i < parts.length; i += 2) ages.push(parts[i + 1] ? `${parts[i][0].toUpperCase()}${parts[i].slice(1)}: ${parts[i + 1]}` : parts[i]);
      pres = pres.slice(0, m.index) + pres.slice(b.end);
    }
    const about = lines(pres).join("\n");
    const str = (v) => (typeof v === "string" && v.trim() ? decodeEntities(v).trim() : null);
    const loc = (ld && typeof ld.location === "object" && ld.location) || {};
    const ad = (loc.address && typeof loc.address === "object" && loc.address) || {};
    const addr = [str(ad.streetAddress), [str(ad.postalCode), str(ad.addressLocality)].filter(Boolean).join(" ")].filter(Boolean).join(", ") || null;
    return { n: str(ld?.name), start: str(ld?.startDate), end: str(ld?.endDate), place: str(loc.name), town: str(ad.addressLocality), addr,
      rates: lines(tabHtml("tarifs")), dates, ages, about: about.length > 1500 ? about.slice(0, 1500).replace(/\s+\S*$/, "") + "…" : about };
  }
  // Clock times in a line, in minutes after midnight: "between 5.30 pm and 10.30 pm", "from 8 pm", "de 19h à 21h".
  function clockTimes(line) {
    const out = [];
    for (const m of String(line).matchAll(/(\d{1,2})(?:[.:h](\d{2}))?\s*([ap])\.?\s?m\b\.?|(\d{1,2})\s?h\s?(\d{2})?\b|\b(\d{1,2}):(\d{2})\b/gi)) {
      const [h, mi] = m[3] ? [(+m[1] % 12) + (m[3].toLowerCase() === "p" ? 12 : 0), +(m[2] || 0)] : m[4] != null ? [+m[4], +(m[5] || 0)] : [+m[6], +m[7]];
      if (h < 24 && mi < 60) out.push(h * 60 + mi);
    }
    return out;
  }
  // Whether a line of an event's opening dates covers a day ("YYYY-MM-DD").
  function datesCover(line, day) {
    const L = fold(line), [y, mo, d] = day.split("-").map(Number);
    if (new RegExp(`\\b0?${d}(?:st|nd|rd|th|er)? (?:${MONTH_EN[mo - 1]}|${MONTH_FR[mo - 1]}),? ${y}\\b`).test(L)) return true;
    for (const r of L.matchAll(/(\d{1,2})\/(\d{1,2})\/(\d{4})\s*(?:to|au|-)\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/g)) {
      if (day < `${r[3]}-${pad2(r[2])}-${pad2(r[1])}` || day > `${r[6]}-${pad2(r[5])}-${pad2(r[4])}`) continue;
      const wd = /\bon ((?:(?:mon|tues|wednes|thurs|fri|satur|sun)days?(?:,\s*|\s+and\s+|\s+)?)+)/.exec(L);
      return !wd || wd[1].includes(WEEKDAY_EN[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()] + "day");
    }
    return false;
  }
  // When an event happens on a day: start and end in minutes after midnight (null when the page doesn't say).
  // "on" is false when the event's page lists other dates only, and null when it gives none.
  function eventOn(ev, day) {
    const line = ev.dates.find((l) => datesCover(l, day));
    const sd = ev.start ? ev.start.slice(0, 10) : null, ed = ev.end ? ev.end.slice(0, 10) : sd;
    let on, t = [];
    if (line) { on = true; t = clockTimes(line); }
    else if (ev.dates.some((l) => /\b\d{4}\b/.test(l))) on = false;
    else on = sd ? day >= sd && day <= ed : null;
    if (!t.length && ev.start && ev.start.length > 10) {
      const mins = (x) => +x.slice(11, 13) * 60 + +x.slice(14, 16);
      t = [mins(ev.start)];
      if (ev.end && ev.end.length > 10 && mins(ev.end) > t[0]) t.push(mins(ev.end));
    }
    return { on, start: t.length ? t[0] : null, end: t.length > 1 ? t[1] : null };
  }
  const EV_KINDS = [
    [/hockey|\bmatch\b/, "Ice hockey"], [/cinema|\bfilms?\b|projection|nuit de la glisse|movie/, "Film"],
    [/concert|musique|music|jazz|\bdj\b|chorale|choir|orchestr|piano|\brock\b|blues|fanfare|gospel/, "Music"],
    [/feu d.artifice|firework/, "Fireworks"], [/flambeaux|torchlight/, "Torchlight descent"],
    [/ice show|spectacle|\bshow\b|theatre|cirque|circus|magie|magic|humou?r|comedy|danse|dance|\bcontes?\b/, "Show"],
    [/conference|\btalk\b|rencontre/, "Talk"], [/march[ea]s? de noel|village de noel|christmas market/, "Christmas market"],
    [/pere noel|santa/, "Santa"], [/patin|skating|nocturne givree/, "Skating"], [/ski de fond|nordic|cross-country/, "Cross-country skiing"],
    [/luge|sledg|toboggan/, "Sledding"], [/exposition|exhibition|\bexpo\b/, "Exhibition"], [/visite|guided tour/, "Tour"],
    [/atelier|workshop/, "Workshop"], [/degustation|tasting|apero|soiree|party|\bfete\b|reouverture/, "Party"],
  ];
  const eventKind = (t, place) => { const s = fold(`${t} ${place || ""}`); return (EV_KINDS.find(([re]) => re.test(s)) || [])[1] || null; };
  // A short price from the "Rates" tab: "Free", "€8", "€30–40", "from €20".
  function eventPrice(rates) {
    const s = (rates || []).join(" ");
    if (!/\d\s*€|€\s*\d/.test(s)) return /^\s*(free|gratuit|acc[eè]s libre|entr[ée]e libre)/i.test(rates[0] || "") && !/\b(child|children|kids|under|enfants?|moins de)\b/i.test(rates[0]) ? "Free" : null;
    const num = "(\\d+(?:[.,]\\d+)?)";
    const m = new RegExp(`(?:full price|adult|plein|adulte)[^:€\\d]*:\\s*(from\\s+|à partir de\\s+)?${num}(?:\\s*(?:to|à|-)\\s*${num})?\\s*€`, "i").exec(s)
      || new RegExp(`(from\\s+|à partir de\\s+)?${num}(?:\\s*(?:to|à|-)\\s*${num})?\\s*€`, "i").exec(s);
    if (!m) return null;
    const n = (x) => x.replace(",", ".").replace(/\.00$/, "");
    return `${m[1] ? "from " : ""}€${n(m[2])}${m[3] ? "–" + n(m[3]) : ""}`;
  }
  const VILLAGE = (t) => String(t || "").replace(/^Chamonix-Mont-Blanc$/i, "Chamonix");
  // One calendar event on a day, with when it happens: "evening" (starts from 3:30 PM), "late" (on until 5:30 PM or
  // later), "day" or "unknown". Null when its own page says it is on other days only.
  function eventItem(card, ev, day) {
    const w = ev ? eventOn(ev, day) : { on: null, start: null, end: null };
    if (w.on === false) return null;
    const t = ev?.n || card.t, place = ev?.place || null;
    const when = w.start == null ? "unknown" : w.start >= 930 ? "evening" : w.end != null && w.end >= 1050 ? "late" : "day";
    return { t, url: card.url, town: VILLAGE(ev?.town || card.town), place: place && fold(place) !== fold(t) ? place : null, start: w.start, end: w.end, when,
      kind: eventKind(t, place), family: /enfants?-famille/.test(card.url) || /\b(famille|family|enfants?|kids?|children|jeune public)\b/.test(fold(t)),
      price: ev ? eventPrice(ev.rates) : null, about: ev?.about && fold(ev.about) !== fold(t) ? ev.about : null,
      rates: ev?.rates || [], dates: ev?.dates || [], ages: ev?.ages || [], addr: ev?.addr || null };
  }

  const api = { onTheSnow, otsState, otsTrailMap, otsInfo, massanutten, beech, sugar, bryce, elk, bearCreek, htmlToText, decodeEntities, easternIso, snowRange, nwsPoint, nwsForecast, nwsAlerts, openMeteo, nwsKind, osmQuery, osmRunMap, LIFT_KINDS,
    NEWS_FEEDS, NEWS_UA, rss, mergeNews, cmIn, CHAM_AREAS, valleyQuery, valleyParse, valleySummary, rankValley, rideDay, parisNow, chamonixLifts, chamonixLive, avalancheEnglish,
    frDateTime, AV_PROBLEMS, avalancheProblems, chamonixAvalanche, calendarUrl, chamonixEventList, eventLabelDays, chamonixEvent, clockTimes, datesCover, eventOn, eventKind, eventPrice, eventItem };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SkiParsers = api;
})(typeof self !== "undefined" ? self : this);
