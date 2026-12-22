// Load the page the way a viewer sees it (the saved preview) and check the main views work.
//   node tools/smoke.js            (uses Playwright's Chromium; prints problems, exit 1 if any)
const http = require("http");
const fs = require("fs");
const path = require("path");
const APP = path.resolve(__dirname, "..");
let chromium;
try { ({ chromium } = require("playwright")); } catch (e) {
  try { ({ chromium } = require(require("child_process").execSync("npm root -g").toString().trim() + "/playwright")); } catch (e2) { console.log("SKIP playwright isn't installed"); process.exit(0); }
}
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".jpg": "image/jpeg", ".md": "text/plain" };
const server = http.createServer((req, res) => {
  const p = path.join(APP, decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/+/, "") || "index.html");
  if (!p.startsWith(APP) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(p)] || "application/octet-stream" });
  fs.createReadStream(p).pipe(res);
});

server.listen(0, "127.0.0.1", async () => {
  const url = `http://127.0.0.1:${server.address().port}/index.html`;
  const problems = [];
  const browser = await chromium.launch();
  try {
    for (const width of [1240, 400]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      page.on("pageerror", (e) => problems.push(`${width}px page error: ${e.message}`));
      page.on("console", (m) => { if (m.type() === "error") problems.push(`${width}px console: ${m.text()}`); });
      await page.goto(url);
      await page.waitForTimeout(2500);
      const s = await page.evaluate(() => ({
        when: document.getElementById("when").textContent, tiles: document.querySelectorAll(".tile").length,
        detail: document.querySelector(".panel h2")?.textContent, days: document.querySelectorAll(".day").length,
        map: !!document.querySelector(".tmap"), wide: document.documentElement.scrollWidth > innerWidth + 1,
        mapImg: [...document.querySelectorAll(".tmap img")].some((i) => i.complete && i.naturalWidth > 0),
      }));
      if (!/Preview captured/.test(s.when)) problems.push(`${width}px header says "${s.when}" (preview data didn't load?)`);
      if (s.tiles < 1) problems.push(`${width}px no favorite tiles`);
      if (!s.detail) problems.push(`${width}px no resort detail`);
      if (!s.map) problems.push(`${width}px no trail map section`);
      else if (!s.mapImg) problems.push(`${width}px the selected favorite's trail map picture didn't load (preview/map-*.jpg)`);
      if (s.wide) problems.push(`${width}px page scrolls sideways`);
      await page.click("#tabAll");
      await page.waitForTimeout(600);
      const rows = await page.evaluate(() => document.querySelectorAll("#allTable tbody tr").length);
      if (rows < 100) problems.push(`${width}px All resorts shows ${rows} rows`);
      await page.fill("#q", "vail");
      await page.waitForTimeout(400);
      await page.keyboard.press("Enter");
      await page.waitForTimeout(600);
      const t = await page.evaluate(() => document.querySelector(".panel h2")?.textContent);
      if (!/vail/i.test(t || "")) problems.push(`${width}px search + Enter opened "${t}"`);
      // A small area with no published map gets the run map section instead.
      await page.click("#tabAll");
      await page.fill("#q", "arctic valley");
      await page.waitForTimeout(400);
      await page.keyboard.press("Enter");
      await page.waitForTimeout(600);
      const small = await page.evaluate(() => [document.querySelector(".panel h2")?.textContent, document.querySelector(".tmap h3")?.textContent].join(" / "));
      if (small !== "Arctic Valley / Run map") problems.push(`${width}px Arctic Valley shows "${small}"`);
      // The snow map, the news and Chamonix's valley ranking.
      await page.click("#tabSnow");
      await page.waitForTimeout(800);
      const snow = await page.evaluate(() => ({
        states: document.querySelectorAll("#snow .states path").length,
        rated: document.querySelectorAll("#snow .states path.z, #snow .states path.b0, #snow .states path.b1, #snow .states path.b2, #snow .states path.b3, #snow .states path.b4").length,
        scale: document.querySelectorAll("#snow .scale .steps li").length,
        top: document.querySelectorAll("#snow .toplist li").length, none: /No snow anywhere/.test(document.querySelector("#snow .toplist")?.textContent || ""),
        wide: document.documentElement.scrollWidth > innerWidth + 1 }));
      if (snow.states < 49 || snow.rated < 20) problems.push(`${width}px snow map has ${snow.states} states, ${snow.rated} of them with snow numbers (the preview's state lists didn't load?)`);
      if (snow.scale < 8) problems.push(`${width}px snow map's color scale has ${snow.scale} steps`);
      if (snow.top < 1 && !snow.none) problems.push(`${width}px snow map lists no states with snow`);
      if (snow.wide) problems.push(`${width}px snow map scrolls sideways`);
      // Point at a snowy state: a list of its ski areas appears; click it: they're listed beside the map.
      const spot = await page.evaluate(() => {
        const p = document.querySelector("#snow .states path.b4, #snow .states path.b3, #snow .states path.b2, #snow .states path.b1, #snow .states path.b0");
        if (!p) return null;
        p.scrollIntoView({ block: "center" });
        const r = p.getBoundingClientRect();
        for (let i = 1; i < 12; i++) for (let j = 1; j < 12; j++) { const x = r.left + (r.width * i) / 12, y = r.top + (r.height * j) / 12; if (document.elementFromPoint(x, y) === p) return { x, y, s: p.dataset.s }; }
        return null;
      });
      if (spot) {
        await page.mouse.move(spot.x, spot.y);
        await page.waitForTimeout(200);
        const tip = await page.evaluate(() => { const t = document.querySelector("#snow .tip"); return t && !t.hidden ? t.querySelectorAll(".tl li").length : 0; });
        if (tip < 1) problems.push(`${width}px pointing at ${spot.s} on the snow map shows no ski areas`);
        await page.mouse.click(spot.x, spot.y);
        await page.waitForTimeout(250);
        const pin = await page.evaluate(() => ({ items: document.querySelectorAll("#snow .sres li").length, outline: !!document.querySelector("#snow .hl .pin")?.getAttribute("d") }));
        if (pin.items < 1 || !pin.outline) problems.push(`${width}px clicking ${spot.s} on the snow map didn't list its ski areas`);
        // Clicking it also zooms the map in on the state, with a dot for each ski area.
        await page.waitForTimeout(700);
        const zoom = await page.evaluate(() => {
          const box = document.querySelector("#snow .mapbox"), m = box?._marks?.[box._marks.length - 1];
          const c = m && box.querySelector(`.rs circle[data-id="${CSS.escape(m.id)}"]`)?.getBoundingClientRect();
          return { zoomed: box?.classList.contains("zoomed"), dots: box?.querySelectorAll(".rs circle").length || 0, back: !box?.querySelector(".mback")?.hidden, dot: c && { x: c.left + c.width / 2, y: c.top + c.height / 2 } };
        });
        if (!zoom.zoomed || zoom.dots < 1 || !zoom.back) problems.push(`${width}px clicking ${spot.s} didn't zoom in on its ski areas (${JSON.stringify(zoom)})`);
        if (zoom.dot) {
          await page.mouse.move(zoom.dot.x, zoom.dot.y);
          await page.waitForTimeout(200);
          if (!(await page.evaluate(() => { const t = document.querySelector("#snow .tip"); return !!t && !t.hidden && /open it/.test(t.textContent); }))) problems.push(`${width}px pointing at a ski area's dot on the zoomed map shows nothing`);
        }
        await page.click("#snow .sphead .lnk");
        await page.waitForTimeout(700);
        if (await page.evaluate(() => document.querySelector("#snow .mapbox")?.classList.contains("zoomed"))) problems.push(`${width}px "All states" didn't zoom the snow map back out`);
        await page.mouse.move(2, 2);
      } else if (!snow.none) problems.push(`${width}px snow map has no state shaded for snow`);
      await page.click("#snowModes button[data-k=next7]");
      await page.waitForTimeout(400);
      if (!(await page.evaluate(() => /next 7 days/i.test(document.querySelector("#snow h2")?.textContent || "")))) problems.push(`${width}px the snow map's Next 7 days button didn't switch`);
      await page.click("#tabNews");
      await page.waitForTimeout(500);
      const news = await page.evaluate(() => ({ stories: document.querySelectorAll("#news .story").length, links: [...document.querySelectorAll("#news .story a")].every((a) => /^https?:\/\//.test(a.href)) }));
      if (news.stories < 5) problems.push(`${width}px News shows ${news.stories} stories`);
      if (!news.links) problems.push(`${width}px a news story has no web link`);
      await page.fill("#q", "chamonix");
      await page.waitForTimeout(400);
      await page.keyboard.press("Enter");
      await page.waitForTimeout(700);
      const valley = await page.evaluate(() => ({ panel: !!document.getElementById("valley"), areas: document.querySelectorAll("#valley .area").length, text: document.querySelector("#valley .src")?.textContent || "" }));
      if (!valley.panel) problems.push(`${width}px Chamonix has no valley ranking panel`);
      else if (valley.areas !== 4 && !/desktop app|Loading/.test(valley.text)) problems.push(`${width}px the valley ranking shows ${valley.areas} areas`);
      const cham = await page.evaluate(() => ({ aval: !!document.getElementById("aval"), levels: document.querySelectorAll("#aval .avscale li").length, after: !!document.getElementById("after"), cal: !!document.querySelector("#after a[href*='calendar-of-events']") }));
      if (!cham.aval || cham.levels !== 5) problems.push(`${width}px Chamonix's avalanche report is missing (${JSON.stringify(cham)})`);
      if (!cham.after || !cham.cal) problems.push(`${width}px Chamonix's after-skiing section is missing (${JSON.stringify(cham)})`);
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) problems.push(`${width}px Chamonix page scrolls sideways`);
      console.log(`${width}px`, JSON.stringify({ ...s, rows, searchOpened: t, small, snow, news, valley: { panel: valley.panel, areas: valley.areas }, cham }));
      await page.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  for (const p of problems) console.log("PROBLEM", p);
  console.log(problems.length ? `${problems.length} problem(s)` : "smoke test passed");
  process.exitCode = problems.length ? 1 : 0;
});
