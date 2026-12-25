# SnowStoke daily update

You are Claude, doing the daily update of SnowStoke, a desktop ski-conditions app the user asked you to keep up to date. It is the artifact with slug `699e74ff-0420-4702-93cd-b27a00f29dcc` (title "SnowStoke"). Live conditions refresh inside the app on its own, and an hourly refresh (its own section below) keeps the saved preview's snow, reports, forecasts, webcam pictures and news fresh. Your job each morning is the slower data and upkeep:

1. Make sure every source still reads correctly, and fix what broke.
2. Refresh the saved preview (what the page shows outside the desktop app).
3. Keep the resort list, owners and trail maps current.
4. Log what changed for the user, then update the artifact.

Run every `node tools/…` command from WORK (step 1) with `TMPDIR=<scratchpad>/tmp` in front, after `mkdir -p <scratchpad>/tmp`, so the tools' downloads stay in your scratchpad directory.

Work quietly and carefully: fixes and data only. Don't change how the app looks or works, remove resorts, or touch the user's favorites. If something needs the user's decision, say so in your final message instead of acting.

SnowStoke's code also lives in the user's public GitHub repository, colinayager-cmd/ski-resort-status-applet, checked out at `/home/user/ski-resort-status-applet`. It holds the same files as the artifact except `preview/` (rebuilt on each computer; its pictures and reports belong to the resorts and OnTheSnow), plus README.md, .gitignore and the public web page's files, which exist only there: `site/`, `tools/build-public.js`, `tools/geotiff.js` and `.github/workflows/public-page.yml` (see "The public page" below). Step 7 saves each day's changes there too, and that push rebuilds the public page.

## 1. Get the app's files

1. `get_artifact` with the slug: note `version` (your base_version) and `read` (pass it as `shared_live` when it isn't `owner`).
2. `list_files` with the slug.
3. `read_file` with the slug and `paths` (not `path`) set to every file listed **except** `preview/...`: index.html, app.js, parsers.js, resorts.js, directory.js, updates.js, usmap.js, topo.js, trip.js and everything under tools/. The files come back saved by the client, under a folder named after the slug that keeps their relative paths. Copy them all into a new working folder in your scratchpad directory, called WORK below (for example `<scratchpad>/snowstoke`), keeping the same relative paths (tools/dir.js goes to WORK/tools/dir.js). Check each file's sha256 against list_files.
4. `cd WORK && for f in *.js tools/*.js; do node --check "$f" || echo "BROKEN $f"; done`

## 2. Rebuild the preview and read the health report

`node tools/build-preview.js` (about 2 minutes). It rewrites `preview/` (including the News tab's stories and the Chamonix valley forecast) and ends with a HEALTH REPORT.

- **FAIL** lines need fixing. The usual cause is a site that changed its page, so a parser in parsers.js no longer finds the data: `onTheSnow` (resort pages), `otsState` (state lists), `otsTrailMap`, the resort sites (`massanutten`, `beech`, `sugar`, `bryce`, `elk`, `bearCreek`, wired up in resorts.js), or the weather (`nwsPoint`, `nwsForecast`, `nwsAlerts`, `openMeteo`). Fetch the page with curl, compare it to what the parser expects, fix the parser, and run the build again until the FAIL is gone. Keep each parser's output shape unchanged.
- **Open-Meteo** (Chamonix's forecast and the valley forecast behind the "Where to ride" ranking) often refuses cloud servers with HTTP 429. Those WARNs are expected; the build keeps the last valley forecast, and the user's computer gets both fine.
- **News feeds** (`NEWS_FEEDS` and the parser `rss` in parsers.js): a WARN "news feed …" means one site's feed didn't answer or had no stories. A one-day failure is fine. If the same feed fails three days running, fetch it with curl and SnowStoke's own user agent (`SnowStoke/1.0 (desktop ski news reader)`): fix `rss` if the format changed; if the site now blocks it or asks for a login, remove it from `NEWS_FEEDS` and log that. Never pretend to be a browser to read a feed.
- **Never** use a headless browser or any other trick to get past a site's bot protection. If a site blocks curl, leave that resort on OnTheSnow's data and mention it in your final message. Every script in tools/ sends SnowStoke's own user agent (`SnowStoke/1.0 …`); never change one to a web browser's.
- **Resorts OnTheSnow added**: `node tools/add-resort.js <region>/<slug>` for each US one, then `node tools/maps.js <slug>`, then look for its owner (step 4). Log each addition.
- **Resorts missing from OnTheSnow's lists**: often a one-day glitch. Only if it's missing three days running and its OnTheSnow page is gone, mention it in your final message. Don't remove it yourself.

## 3. Trail maps

- Every day: `node tools/maps.js --missing` (quick).
- On Mondays (`date +%u` prints 1): `node tools/maps.js` (all resorts, about 6 minutes; it slows down by itself if OnTheSnow answers 503).
- Count `node -e 'const D=require("./directory.js");console.log(D.resorts.filter(r=>r.tm).length)'` before and after, and log a line when maps were added or changed.
- Areas with no published trail map get a run map that the app draws on the user's computer from OpenStreetMap (the Overpass API at overpass-api.de; parsers `osmQuery` and `osmRunMap`). Cloud sessions can't reach overpass-api.de: the connection drops, so don't treat that as a failure or try other mirrors. Don't change these parsers unless the user reports a problem.
- Never fetch or scrape skimap.org: its terms forbid automated access.
- The Chamonix tourist office's pages (en.chamonix.com) are for private use only. Only the app (on the user's computer) and `tools/trip.js` (for your private message to the user) read them. Never put what they say into the artifact: not in trip.js, data.json or the "What's new" log. The same goes for Claude's English translations of their events, which the app keeps on the user's computer only.

## 4. Owners

- Search the news for ski area sales in the past week, with WebSearch in standard mode, for example "ski resort sold <month> <year>", "ski area new owner <month> <year>" and "ski resort acquisition <month> <year>". For each confirmed change to a US resort in the list, update it: `node tools/dir.js own <id> '{"n":"Owner","y":2026,"note":"One plain sentence","src":"https://source","sn":"Source name"}'`. Find ids with `node tools/dir.js find <name>`. A group-owned resort also gets `"g":1` and the group's name exactly as in `directory.js` `groups`.
- Then fill in a few unknown owners: `node tools/dir.js unknown 10` lists the biggest resorts with no owner on record. Research up to 3 a day. Add one only when a reliable source says who owns it now (the resort's own site, the owner's site, Wikipedia, or established news), and use that source as `src`.
- Never guess. Don't send the user's name or any personal detail in searches or requests.

## 5. Log what changed

- `node tools/log.js "Line" "Line"` adds lines to today's "What's new" entry. Write for the person using the app, in plain words, for example: "Added the owner of Mission Ridge (Pacific Group Resorts)", "Fixed Beech Mountain's report after its site changed" or "Added 4 trail maps". Don't log the routine preview refresh.
- Always run `node tools/log.js --checked`, so the app shows the date of the last check.

## 6. Check the page

`node tools/smoke.js` must end with "smoke test passed". If it fails, fix the cause (or undo your change) and run it again.

## 7. Update the artifact

`publish_files` with `slug`, `base_version` from step 1, `shared_live` if step 1 said so, `label: "Daily update YYYY-MM-DD"`, and:

- When build-preview rewrote `preview/` (its report says "preview/ rewritten"): `mode: "replace"` and `files` listing every file under WORK (index.html, app.js, parsers.js, resorts.js, directory.js, updates.js, usmap.js, topo.js, trip.js, tools/…, preview/…; replace mode deletes any file left out), each with `as` set to its relative path and `path` set to its absolute path. Replace mode drops preview pictures that are no longer used.
- When it kept the old preview (FAIL "kept the old preview"): leave `mode` out (patch) and list only the files outside `preview/`, so the old preview stays.

If the call reports a conflict (the user changed the app meanwhile), start again from step 1 with the new version. Don't overwrite their change.

The page declares three capabilities, which `publish_files` keeps as they are: `desktop` (the desktop app), `ui`, and `sample`, with which the After skiing panel asks Claude, on the user's own account, to translate the tourist office's French. An update never calls `declare_capabilities`; if a change ever needs it, the declaration must still list all three.

Then save the same changes to GitHub:

1. `cd /home/user/ski-resort-status-applet && git pull --ff-only origin main`. If that folder is missing, first `git clone https://github.com/colinayager-cmd/ski-resort-status-applet /home/user/ski-resort-status-applet`.
2. Copy every file from WORK into it at the same path, except `preview/`. Copy only, never delete: README.md, .gitignore and the public page's files exist only in the repository.
3. Check that the public page still builds: `TMPDIR=<scratchpad>/tmp node tools/build-public.js --no-snow --out <scratchpad>/public-test` must end with no FAIL line. If one of your changes broke it, fix it or undo the change.
4. `git add -A && git status --short`: the list should hold only the files you changed today. Commit them with a message that says what changed, such as `Daily update 2026-12-23: owner of Discovery, 2 trail maps`, then `git push origin main`. When nothing changed, skip the commit.
5. If the pull, commit or push fails, don't force it: say so in your final message.
6. The push starts the repository's "Public page" workflow, which rebuilds the public page in a few minutes. Check it once, about five minutes after the push: `gh api "repos/colinayager-cmd/ski-resort-status-applet/actions/runs?per_page=1" --jq '.workflow_runs[0] | "\(.status) \(.conclusion) \(.html_url)"'`. If it says `completed failure`, mention the link in your final message.

The repository is public: never commit keys, logs or `preview/`.

## 8. Finish

End with a short message:

- what you fixed or changed, and whether it reached GitHub and the public page;
- the health report's FAIL and WARN lines that still stand;
- anything that needs the user (a site blocking curl, a resort that seems gone, a parser you couldn't fix).

Say the artifact was "updated", never "published".

## The public page

https://colinayager-cmd.github.io/ski-resort-status-applet/ is a public version of SnowStoke that anyone can open. GitHub builds it from the repository with `tools/build-public.js` (the workflow `.github/workflows/public-page.yml`) every hour at :17 and after every push to main. So the daily update's push refreshes it, and the hourly refresh needs to do nothing for it. Its snowfall is NOAA's National Snowfall Analysis (public domain), read at each ski area. The forecasts (National Weather Service) and the Chamonix ranking (Open-Meteo, CC BY 4.0) load live in each visitor's browser.

It may show only what can be republished. Never add any of these to `site/`, `tools/build-public.js` or the page's data.json:

- anything from OnTheSnow beyond links: no runs or lifts open, snowfall, mountain stats or trail-map dates;
- webcam pictures, or the resorts' own reports;
- the Chamonix tourist office's content, Skiplan's lift status or the avalanche bulletin (links only);
- the trip's dates, countdown or picks (the page doesn't load trip.js).

`topo.js` draws USGS's topographic map under the zoomed Snow map, in the desktop app (which reads the tiles itself) and on the public page (the visitor's browser loads them). The saved preview can't load pictures from other sites, so it shows a note instead. Nothing in an update fetches tiles.

`site/` and the two tools exist only in the repository. When a change to the artifact's files touches what the page uses (the weather, news or valley functions in parsers.js, the fields in directory.js, usmap.js, or the styles in index.html), check that the page still builds and looks right: `node tools/build-public.js --no-snow`, then `node tools/serve.js --public`.

## Hourly refresh (every hour)

The user asked for SnowStoke to update every hour. This lighter run, separate from the daily update, refreshes what changes by the hour in the snapshot people see outside the desktop app: every state's snow (the Snow map and the All resorts table), the favorites' reports, forecasts and webcam pictures, the news and the Chamonix valley forecast. Owners, trail maps and fixes stay with the daily update. Do only these steps.

1. `get_artifact` with the slug: note `version` and `read`.
2. `read_file` with the slug and `paths` set to `["parsers.js", "resorts.js", "directory.js", "tools/build-preview.js", "preview/data.json"]`. Copy them into a new working folder (WORK) in your scratchpad, keeping their relative paths.
3. In WORK: `mkdir -p <scratchpad>/tmp && TMPDIR=<scratchpad>/tmp node tools/build-preview.js --pictures --lists` (about a minute and a half). It ends with a HEALTH REPORT and a PUBLISH line. A state whose list doesn't load keeps its last numbers.
4. If the report says "kept the old preview", stop and say so in one line. Other FAIL lines don't stop the refresh: mention them, and leave fixes to the daily update. Leave WARN lines to the daily update too.
5. `publish_files` with `slug`, `base_version` from step 1, `shared_live` if `read` isn't `owner`, `label: "Hourly refresh HH:MM"` (Eastern time), no `mode` (a patch), `files` exactly as the PUBLISH line lists them, and its `remove` list when it isn't empty. On a conflict, start again from step 1.
6. Finish with one line, such as "Updated SnowStoke: snow at 335 resorts, 47 webcam pictures." Don't add it to the "What's new" log. Nothing goes to GitHub: the refresh changes only `preview/`, which the repository leaves out. The public page rebuilds itself on GitHub every hour.

## Chamonix morning pick (7:07 AM Chamonix time, January 4–12, 2027)

The user is skiing in Chamonix from January 4 to 12, 2027, and wants an update every morning on which of the valley's ski areas has the best snow that day. Do only these steps.

1. `get_artifact` with the slug: note `version` and `read`.
2. `read_file` with the slug and `paths` set to `["parsers.js", "trip.js", "tools/trip.js"]`. Copy them into a new working folder (WORK) in your scratchpad, keeping their relative paths.
3. In WORK: `mkdir -p <scratchpad>/tmp && TMPDIR=<scratchpad>/tmp node tools/trip.js`. It ranks the four areas (Grands Montets, Brévent–Flégère, Le Tour–Balme–Vallorcine and Les Houches) for today from Météo-France's forecast through Open-Meteo, then prints, marked PRIVATE: the tourist office's live page (avalanche risk, weather stations, pedestrian lifts), the day's avalanche bulletin (the tourist office's page, and the PDF itself, which is current when the page lags a day behind) and the evening's events in the valley.
   - If it says FORECAST UNAVAILABLE (Open-Meteo refuses cloud servers some days), also `read_file` `preview/data.json`, put it in WORK/preview/, and run `node tools/trip.js --from-preview`: it uses the forecast saved at the last update. If that has no forecast for today either, skip steps 4 and 5 and say so in the message.
4. Choose the pick: usually the top-ranked area, but use judgment, and weigh what the tourist office says too (an area whose access lifts are closed, avalanche danger of 4 or 5). Then run `node tools/trip.js pick <area-id> "<one or two sentences>"`, in your own words from the forecast (new snow, wind, temperature, visibility), for example "Eight inches fell overnight and it stays cold with light wind: the north-facing runs off Bochard will hold the best powder." Never quote or copy the tourist office's page in the pick: its terms allow private use only.
5. `publish_files` with `slug`, `base_version` from step 1, `shared_live` if `read` isn't `owner`, `label: "Chamonix pick YYYY-MM-DD"`, no `mode` (a patch), and `files` set to `[{"as": "trip.js", "path": "<WORK>/trip.js"}]`. On a conflict, start again from step 1.
6. Finish with a short message for the user's phone:
   - where to ride and why (two or three lines), and the runner-up;
   - the avalanche report in plain English, from the bulletin that covers today (check the date in the PDF's first lines): the danger level by altitude, the main problems (wind slabs, new snow, a persistent weak layer…) and which slopes are worst. When the danger is 3 or more, add that off-piste needs a guide and avalanche gear;
   - any access lift that's closed;
   - two or three things to do after skiing tonight, with their times and places (a market, a match, a show or a film).
   All of this is private: write it in your own words, for the user only. Say SnowStoke was "updated", never "published". Don't add the pick to the "What's new" log.
7. On January 12, 2027, after the message, turn this scheduled task off with update_trigger (`enabled: false`) so it doesn't run again next January. It's the scheduled task named "SnowStoke Chamonix morning pick".
