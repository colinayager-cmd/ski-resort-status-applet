// Run your own copy of SnowStoke in a web browser, outside the Claude desktop app.
//   node tools/build-preview.js   first: saves today's conditions, webcam pictures, trail maps and news (about 2 minutes)
//   node tools/serve.js           then open http://localhost:8080 (Ctrl+C stops it). Add a number for another port.
//   node tools/serve.js --public  the public web page instead, after  node tools/build-public.js  has built it.
// Run build-preview.js again whenever you want fresh numbers, then reload the page. The page is served
// to this computer only, and nothing here needs installing beyond Node.js.
const http = require("http");
const fs = require("fs");
const path = require("path");
const PUBLIC = process.argv.includes("--public");
const APP = path.resolve(__dirname, "..", PUBLIC ? "public" : ".");
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon",
};
const first = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a))) || 8080;

const server = http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(new URL(req.url, "http://localhost").pathname); } catch (e) { res.writeHead(400).end(); return; }
  const file = path.join(APP, p === "/" ? "index.html" : p);
  const rel = path.relative(APP, file);
  // Only the app's own files: nothing outside its folder, no hidden files, no unknown kinds of file.
  if (rel.startsWith("..") || path.isAbsolute(rel) || /(^|[\\/])\./.test(rel) || !TYPES[path.extname(file).toLowerCase()]) {
    res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
    return;
  }
  fs.readFile(file, (err, body) => {
    if (err) { res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found"); return; }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file).toLowerCase()], "Cache-Control": "no-store" }).end(body);
  });
});

function start(port) {
  server.once("error", (e) => {
    if (e.code === "EADDRINUSE" && port < first + 10) start(port + 1);
    else { console.error(`SnowStoke couldn't start: ${e.message}`); process.exit(1); }
  });
  server.listen(port, "127.0.0.1", () => {
    console.log(`SnowStoke${PUBLIC ? "'s public page" : ""} is running. Open http://localhost:${port} in your web browser.`);
    console.log("Leave this window open while you use it. Press Ctrl+C here to stop.");
    if (PUBLIC && !fs.existsSync(path.join(APP, "data.json"))) {
      console.log("\nThe public page isn't built yet. In another terminal window, in this same folder, run");
      console.log("node tools/build-public.js  and reload the page when it finishes.");
    } else if (!PUBLIC && !fs.existsSync(path.join(APP, "preview", "data.json"))) {
      console.log("\nNo conditions are saved yet, so the page will be mostly empty. In another terminal window, in this");
      console.log("same folder, run  node tools/build-preview.js  and reload the page when it finishes.");
    }
  });
}
start(first);
