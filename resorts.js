/* The resorts, where each one's numbers and cameras come from, and how the
   sources are combined. Shared by the page and the preview builder. */
(function (root) {
  "use strict";

  const rc = (stream, name, live) => ({
    id: "rc-" + stream,
    name,
    kind: "snapshot",
    image: `https://preview.resortcams.com/thumbnail?application=live&streamname=${stream}.stream&size=1280x720`,
    live,
  });
  const castr = (page, id, name) => ({
    id: "castr-" + page,
    name,
    kind: "stream",
    hls: `https://stream-hls.castr.net/692db5cbd4b7bb92e22b15c8/live_${id}/index.m3u8`,
    live: `https://skisugar.com/library/camnew-${page}.html`,
  });
  // WetMet cameras (the Pocono tourism network). The player page names a
  // short-lived HLS address, read fresh each time a frame is grabbed.
  const wetmet = (uid, name) => ({
    id: "wm-" + uid.slice(0, 12),
    name,
    kind: "stream",
    wetmet: uid,
    live: `https://api.wetmet.net/widgets/stream/frame.php?uid=${uid}`,
  });
  // A live-video camera that only plays in its own web player: linked, no snapshot.
  const player = (id, name, live) => ({ id, name, kind: "stream", live });
  const POCONO_CAMS = "https://www.poconomountains.com/plan-your-vacation/live-cameras/";
  const JFBB = "https://www.jfbb.com/the-mountain/mountain-conditions/";

  const GROUPS = [
    { id: "poconos", name: "Pocono Mountains, PA" },
    { id: "nearby", name: "Near the Poconos, PA" },
    { id: "south", name: "Virginia & North Carolina" },
    { id: "far", name: "Oregon & France" },
  ];

  const RESORTS = [
    {
      id: "blue",
      group: "poconos",
      name: "Blue Mountain",
      place: "Palmerton, PA",
      ots: "pennsylvania/blue-mountain-ski-area",
      site: "skibluemt.com",
      reportUrl: "https://www.skibluemt.com/winter-sports/skiing-snowboarding/trail-map/",
      camsUrl: "https://www.skibluemt.com/mountain-cams/",
      official: null,
      cams: [],
    },
    {
      id: "camelback",
      group: "poconos",
      name: "Camelback",
      place: "Tannersville, PA",
      ots: "pennsylvania/camelback-mountain-resort",
      site: "camelbackresort.com",
      reportUrl: "https://www.camelbackresort.com/snow-report-conditions",
      camsUrl: "https://www.camelbackresort.com/resort-information/live-cameras",
      official: null,
      cams: [],
    },
    {
      id: "jackfrost",
      group: "poconos",
      name: "Jack Frost",
      place: "Blakeslee, PA",
      ots: "pennsylvania/jack-frost",
      site: "jfbb.com",
      reportUrl: JFBB + "snow-and-weather-report.aspx",
      camsUrl: JFBB + "mountain-cams.aspx",
      official: null,
      cams: [],
    },
    {
      id: "bigboulder",
      group: "poconos",
      name: "Big Boulder",
      place: "Lake Harmony, PA",
      ots: "pennsylvania/big-boulder",
      site: "jfbb.com",
      reportUrl: JFBB + "snow-and-weather-report.aspx",
      camsUrl: JFBB + "mountain-cams.aspx",
      official: null,
      cams: [],
    },
    {
      id: "shawnee",
      group: "poconos",
      name: "Shawnee Mountain",
      place: "East Stroudsburg, PA",
      ots: "pennsylvania/shawnee-mountain-ski-area",
      site: "shawneemt.com",
      reportUrl: "https://www.shawneemt.com/",
      camsUrl: POCONO_CAMS,
      official: null,
      cams: [wetmet("1f58cd5b7268b7848ef09f6d5c268093", "View from the base")],
    },
    {
      id: "bigbear",
      group: "poconos",
      name: "Ski Big Bear",
      place: "Lackawaxen, PA",
      ots: "pennsylvania/big-bear",
      site: "ski-bigbear.com",
      reportUrl: "https://www.ski-bigbear.com/",
      camsUrl: POCONO_CAMS,
      official: null,
      cams: [
        wetmet("87bc1c9a4829636903b39a42ef830fe3", "Thundercloud"),
        wetmet("5a1cc9d42574e066fb9f23e0c3cfde74", "Magic carpet"),
      ],
    },
    {
      id: "montage",
      group: "nearby",
      name: "Montage Mountain",
      place: "Scranton, PA",
      ots: "pennsylvania/montage-mountain",
      site: "montagemountainresorts.com",
      reportUrl: "https://www.montagemountainresorts.com/trails/#trailconditions",
      camsUrl: "https://www.montagemountainresorts.com/live-cams/",
      official: null,
      cams: [
        wetmet("1be3c2fdc8d6aea9d2e859c11bb1bf3a", "Cam 1"),
        wetmet("fbf2223feb7cda6252608936eb0ff889", "Cam 2"),
        wetmet("026a38d400bd6c3ff4d40fa08e6fb3d5", "Cam 3"),
      ],
    },
    {
      id: "elk",
      group: "nearby",
      name: "Elk Mountain",
      place: "Union Dale, PA",
      ots: "pennsylvania/elk-mountain-ski-resort",
      site: "elkskier.com",
      reportUrl: "https://www.elkskier.com/conditions/",
      camsUrl: "https://www.elkskier.com/webcams/",
      official: { kind: "elk", url: "https://www.elkskier.com/conditions/" },
      cams: [
        player("elk-picnic", "Picnic Lodge", "https://www.elkskier.com/webcams/"),
        player("elk-susquehanna", "Susquehanna", "https://www.elkskier.com/webcams/"),
        player("elk-boardwalk", "Boardwalk", "https://www.elkskier.com/webcams/"),
      ],
    },
    {
      id: "bearcreek",
      group: "nearby",
      name: "Bear Creek",
      place: "Macungie, PA",
      ots: "pennsylvania/bear-creek-mountain-resort",
      site: "bcmountainresort.com",
      reportUrl: "https://www.bcmountainresort.com/activities/ski-snowboarding/ski-conditions/",
      camsUrl: "https://www.bcmountainresort.com/activities/ski-snowboarding/mountain-webcam/",
      official: { kind: "bearCreek", url: "https://www.bcmountainresort.com/activities/ski-snowboarding/ski-conditions/" },
      // The base camera comes from OnTheSnow with a snapshot; these two are video only.
      cams: [
        player("bc-snowsports", "Snowsports", "https://www.bcmountainresort.com/activities/ski-snowboarding/mountain-webcam/"),
        player("bc-timberline", "Timberline", "https://www.bcmountainresort.com/activities/ski-snowboarding/mountain-webcam/"),
      ],
    },
    {
      id: "mass",
      group: "south",
      name: "Massanutten",
      place: "McGaheysville, VA",
      ots: "virginia/massanutten",
      site: "massresort.com",
      reportUrl: "https://www.massresort.com/snow-sports/conditions-webcams/",
      camsUrl: "https://www.massresort.com/snow-sports/conditions-webcams/#live-webcams",
      official: { kind: "massanutten", url: "https://www.massresort.com/_actions/getLiftTrailStatus", post: "{}" },
      cams: [
        rc("massresort1", "Peak", "https://www.massresort.com/snow-sports/conditions-webcams/#live-webcams"),
        rc("massresort2", "Base", "https://www.massresort.com/snow-sports/conditions-webcams/#live-webcams"),
        rc("massresort3", "Family Adventure Park", "https://www.massresort.com/snow-sports/conditions-webcams/#live-webcams"),
      ],
    },
    {
      id: "bryce",
      group: "south",
      name: "Bryce",
      place: "Basye, VA",
      ots: "virginia/bryce-resort",
      site: "bryceresort.com",
      reportUrl: "https://bryceresort.com/mountain-info/conditions",
      camsUrl: "https://www.resortcams.com/webcams/bryce-resort/",
      official: { kind: "bryce", url: "https://bryceresort.com/mountain-info/conditions" },
      cams: [rc("bryceresort", "Base area, rotating", "https://www.resortcams.com/webcams/bryce-resort/")],
    },
    {
      id: "beech",
      group: "south",
      name: "Beech Mountain",
      place: "Beech Mountain, NC",
      ots: "north-carolina/ski-beech-mountain-resort",
      site: "beechmountainresort.com",
      reportUrl: "https://www.beechmountainresort.com/mountain/winter-trail-map/",
      camsUrl: "https://www.beechmountainresort.com/mountain/webcams/",
      official: { kind: "beech", url: "https://www.beechmountainresort.com/mountain/winter-trail-map/" },
      cams: [
        rc("beechsummit", "5,506′ summit", "https://www.resortcams.com/webcams/beech-mountain-summit/"),
        rc("beechbase", "Base", "https://www.resortcams.com/webcams/beech-base-cam/"),
      ],
    },
    {
      id: "sugar",
      group: "south",
      name: "Sugar Mountain",
      place: "Sugar Mountain, NC",
      ots: "north-carolina/sugar-mountain-resort",
      site: "skisugar.com",
      reportUrl: "https://skisugar.com/trailmap/",
      camsUrl: "https://skisugar.com/cams/",
      official: { kind: "sugar", url: "https://skisugar.com/trailmap/" },
      cams: [
        castr("summit", "da100dd0d3b211f089454b7c25f2965f", "Summit"),
        castr("base", "fe980e10d22b11f0affbc9f04d80c8bf", "Base"),
        castr("easystreet", "7603aa40cecb11f093049346b8bbe416", "Easy Street"),
        castr("grandfather", "f373e500cfbe11f0b06b595bb3be6c70", "Grandfather view"),
        castr("activity", "fbb6bff0d3b311f08758231ac7e26e0b", "Tubing and ice skating"),
        castr("omas", "c3cb3b10cfbd11f094eff94566b39e7c", "Oma’s"),
        castr("tubingbirch", "6589b2c0d39b11f08758231ac7e26e0b", "Big Birch"),
        castr("country", "6e6c0df06f2e11f1862cc590260dd311", "Oma’s top lift"),
      ],
    },
    {
      id: "bachelor",
      group: "far",
      name: "Mt. Bachelor",
      place: "Bend, OR",
      ots: "oregon/mt-bachelor",
      site: "mtbachelor.com",
      reportUrl: "https://www.mtbachelor.com/the-mountain/mountain-report/",
      camsUrl: "https://www.mtbachelor.com/the-mountain/webcams/",
      official: null,
      cams: [],
    },
    {
      id: "chamonix",
      group: "far",
      name: "Chamonix",
      place: "Haute-Savoie, France",
      ots: "northern-alps/chamonix-mont-blanc",
      otsHost: "www.onthesnow.co.uk",
      site: "montblancnaturalresort.com",
      reportUrl: "https://www.montblancnaturalresort.com/en/info-live",
      camsUrl: "https://www.montblancnaturalresort.com/en/webcam",
      official: null,
      cams: [],
    },
  ];

  const pictureless = (c) => (c.kind === "stream" && !c.hls && !c.wetmet ? 1 : 0);
  const otsBase = (r) => `https://${r.otsHost || "www.onthesnow.com"}/${r.ots}`;
  const otsUrl = (r) => otsBase(r) + "/skireport";
  // OnTheSnow names some cameras "Chamonix - Brévent 2525m": drop the resort prefix.
  const camName = (r, n) => {
    const first = r.name.split(/[\s.]/)[0].toLowerCase();
    const m = /^(.+?)\s+-\s+(.+)$/.exec(n);
    const out = m && m[1].toLowerCase().startsWith(first) ? m[2] : n;
    return out.replace(/\s+live\s*stream$/i, "") || out;
  };

  /* Combine OnTheSnow's report with the resort's own page. The resort's own
     counts are usually fresher, so they win when they parsed. */
  function merge(resort, ots, official, today) {
    const o = ots || {};
    const has = (v) => typeof v === "number" && Number.isFinite(v);
    // A resort's own report more than three days old (last season's, say) is set aside.
    const age = official?.updatedAt && today ? (Date.parse(today + "T12:00:00Z") - Date.parse(official.updatedAt)) / 864e5 : 0;
    const stale = Number.isFinite(age) && age > 3;
    const f = official && !stale ? official : {};
    const pick = (a, b) => (has(a) ? a : has(b) ? b : null);
    const depth = (v) => (has(v) && v >= 0.05 ? v : null);
    const runsFromSite = has(f.runsOpen);
    const out = {
      id: resort.id,
      runsOpen: pick(f.runsOpen, o.runsOpen),
      runsTotal: pick(runsFromSite ? f.runsTotal : null, o.runsTotal),
      liftsOpen: pick(f.liftsOpen, o.liftsOpen),
      liftsTotal: pick(has(f.liftsOpen) ? f.liftsTotal : null, o.liftsTotal),
      snow24: pick(f.snow24, o.snow24),
      snow48: pick(null, o.snow48),
      snow72: pick(null, o.snow72),
      baseDepth: depth(o.baseDepth),
      midDepth: depth(o.midDepth),
      summitDepth: depth(o.summitDepth),
      baseText: f.baseText || null,
      tempHigh: pick(null, o.tempHigh),
      tempLow: pick(null, o.tempLow),
      sky: o.sky || null,
      night: !!o.night,
      openFlag: has(o.openFlag) ? o.openFlag : null,
      openingDate: o.openingDate || null,
      recent: o.recent || [],
      forecast: o.forecast || [],
      notes: f.notes || "",
      runsSource: runsFromSite
        ? { name: resort.site, when: f.updatedAt || f.updatedText || null, url: resort.reportUrl }
        : ots ? { name: "OnTheSnow", when: o.updatedAt, url: otsUrl(resort) } : null,
      snowSource: has(f.snow24)
        ? { name: resort.site, when: null, url: resort.reportUrl }
        : ots ? { name: "OnTheSnow", when: o.updatedAt, url: otsUrl(resort) } : null,
      otsUpdatedAt: o.updatedAt || null,
      staleSite: stale ? { name: resort.site, when: official.updatedAt, url: resort.reportUrl } : null,
      // Cameras that can show a picture come first; video-only players last.
      cams: [...resort.cams, ...(o.cams || []).map((c) => ({ ...c, name: camName(resort, c.name), kind: "snapshot", live: c.video || (!resort.cams.length && resort.camsUrl ? resort.camsUrl : otsBase(resort) + "/webcams") }))]
        .map((c, i) => [c, i]).sort(([a, i], [b, j]) => pictureless(a) - pictureless(b) || i - j).map(([c]) => c),
      errors: [],
    };
    // Open, closed, or opening on a date.
    const open = (has(out.runsOpen) && out.runsOpen > 0) || (!has(out.runsOpen) && out.openFlag === 1);
    if (open) out.status = { key: "open", label: "Open" };
    else if (out.openFlag === 4) out.status = { key: "weekends", label: "Weekends only" };
    else if (out.openingDate && today && out.openingDate > today) out.status = { key: "soon", label: "Opens", date: out.openingDate };
    else out.status = { key: "closed", label: "Closed" };
    return out;
  }

  const api = { RESORTS, GROUPS, merge, otsUrl };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SkiResorts = api;
})(typeof self !== "undefined" ? self : this);
