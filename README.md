# SnowStoke

Ski conditions for every ski area in the US, plus Chamonix in France: runs and lifts open, snow in the last 24 hours, forecasts, webcam pictures, trail maps, who owns each resort, a snow map by state and the day's ski news.

SnowStoke was built with Claude. This repository holds its code, so anyone can run their own copy.

**On the web:** [colinayager-cmd.github.io/ski-resort-status-applet](https://colinayager-cmd.github.io/ski-resort-status-applet/) shows where it's snowing at every US ski area, each area's forecast, owner and links, the ski news and the Chamonix ranking. Anyone can open it, and it updates itself every hour. The full version below adds runs open, webcam pictures and trail maps, on your own computer.

## Run SnowStoke on your computer

The first time takes about 10 minutes, on a Mac or a Windows PC.

1. **Install Node.js.** Go to [nodejs.org](https://nodejs.org), download the version marked LTS and install it with the standard options.
2. **Download SnowStoke.** At the top of this page, click the green **Code** button, then **Download ZIP**. Unzip it: on a Mac, double-click the file; on Windows, right-click it and choose **Extract All**. You get a folder called `ski-resort-status-applet-main`. If there's a second folder with the same name inside it, use that one: the right folder has `index.html` in it.
3. **Open a terminal in that folder.**
   - **Mac:** open the **Terminal** app (press Cmd+Space and type Terminal). Type `cd` and a space, drag the folder onto the Terminal window, then press Return.
   - **Windows:** open the folder in File Explorer, click the address bar at the top, type `powershell` and press Enter.
4. **Save today's conditions.** Type this and press Return (Enter on Windows):

   ```
   node tools/build-preview.js
   ```

   It takes a minute or two. It downloads the snow reports, forecasts, webcam pictures, trail maps and news, then prints a health report. A few WARN or FAIL lines are normal: it carries on when a site doesn't answer.
5. **Start SnowStoke:**

   ```
   node tools/serve.js
   ```

6. **Open [http://localhost:8080](http://localhost:8080)** in your web browser. Keep the terminal window open while you use SnowStoke. To stop it, click the terminal window and press Ctrl+C.

### Next time

Open a terminal in the same folder (step 3) and run steps 4 to 6 again. SnowStoke shows the conditions from the last time you ran step 4, so run it whenever you want fresh numbers.

### What you'll see

- **Favorites**: the 15 resorts in `resorts.js`, each with runs and lifts open, new snow, the forecast, webcam pictures and the trail map.
- **All resorts**: every US ski area with its owner, runs open and snowfall. Filter by state or owner.
- **Snow map**: which states got the most snow. Click a state to see its resorts on a topographic map of its terrain (USGS's National Map). Where they sit close together (Lake Tahoe, Summit County…), a dashed box gathers them: click it to zoom in on those mountains.
- **News**: the latest stories from five ski news sites.
- **Chamonix**: the valley's four ski areas, ranked by where the snow is best each day, the avalanche report, and what's on after skiing each night, with every event's details in English (Claude translates the French, on your own Claude account).

A note at the top calls the page a saved preview and mentions the Claude desktop app. That part is about the original SnowStoke, which updates itself live; your copy shows what you saved in step 4.

Optional: with [ImageMagick](https://imagemagick.org) installed, step 4 shrinks the pictures so they load faster, and keeps the odd trail map that's too big to use as it comes.

### For personal use

The snow reports come from OnTheSnow and the resorts' own sites, the forecasts from the National Weather Service and Open-Meteo, and the news from the sites' public feeds. OnTheSnow allows personal use only, so run SnowStoke for yourself, and don't put it on a public website. The public page below leaves OnTheSnow's numbers out: its snowfall comes from NOAA.

## The public page

[colinayager-cmd.github.io/ski-resort-status-applet](https://colinayager-cmd.github.io/ski-resort-status-applet/) is a lighter SnowStoke that anyone can open, with nothing to install. To share it, send the link. A link to one resort works too, such as `https://colinayager-cmd.github.io/ski-resort-status-applet/#r/heavenly-mountain-resort`.

- **Snow map**: new snow at every ski area in the last 24 hours, the last 3 days and the season so far, from NOAA's National Snowfall Analysis. Click a state, then a mountain area, to zoom in on a topographic map of the terrain.
- **All resorts**: every ski area with its snowfall and owner, to sort, filter and search.
- **Each resort**: the National Weather Service's 7-day forecast and storm warnings, live; NOAA's snowfall by day; its owner; and links to its webcams, snow report, runs open and trail map.
- **News**: the latest headlines from four ski news sites. Each story opens on its own site.
- **Chamonix**: the valley's four ski areas ranked by the best snow, live from Météo-France's forecast.

It leaves out what can't be republished: OnTheSnow's reports (runs open, the snow the resorts report), webcam pictures, the Chamonix tourist office's pages and the avalanche bulletin (it links to them instead), and any trip plans.

GitHub builds it with `tools/build-public.js` (the workflow in `.github/workflows/public-page.yml`) every hour and after every change to this repository, so each daily update reaches it within minutes. To see it on your computer, run `node tools/build-public.js`, then `node tools/serve.js --public`, and open http://localhost:8080.

To run your own copy from a fork: in the fork's **Settings → Pages**, set the source to **GitHub Actions**, then run the **Public page** workflow from the **Actions** tab.

## How it's built

A single web page with no build step and nothing to install beyond Node.js.

| File | What it does |
|---|---|
| `index.html`, `app.js` | The page and everything it does |
| `parsers.js` | Reads OnTheSnow, the resorts' own sites, the weather services and the news feeds |
| `resorts.js` | The favorite resorts, with their webcams and report sources |
| `directory.js` | Every US ski area: its location, owner and trail map, with a source for each owner |
| `usmap.js` | The outline map behind the Snow map (US Census Bureau state outlines, via us-atlas) |
| `topo.js` | The topographic map under the zoomed Snow map: USGS's National Map tiles (public domain), warped to fit the outline map |
| `trip.js` | A Chamonix trip's dates and the daily pick of where to ride. Change the dates with `node tools/trip.js dates YYYY-MM-DD YYYY-MM-DD` |
| `updates.js` | The "What's new" log |
| `site/` | The public page: `index.html`, `site.js` and `site.css`. It borrows the app's look from `index.html` |
| `tools/build-public.js`, `tools/geotiff.js` | Build the public page: NOAA's snowfall at each ski area, the headlines and the directory |
| `tools/` | `build-preview.js` saves the conditions, `serve.js` runs the page on your computer (`--public` for the public page), `smoke.js` tests it, and `dir.js`, `add-resort.js`, `maps.js`, `log.js` and `trip.js` edit the data. `RUNBOOK.md` is the upkeep checklist Claude follows. |

Inside the Claude desktop app, SnowStoke reads live conditions straight from the sources. In a regular browser it shows what `tools/build-preview.js` saved in `preview/`, which this repository leaves out because each computer builds its own.
