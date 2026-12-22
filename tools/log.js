// Add lines to today's entry in updates.js, the "What's new" log the app shows.
//   node tools/log.js "Added the owner of …" "Fixed …"
//   node tools/log.js --date 2026-12-21 "…"
//   node tools/log.js --checked                  record that today's check ran (even with nothing to log)
// Write each line for the person using the app: what changed for them, in plain words.
const fs = require("fs");
const path = require("path");
const FILE = path.resolve(__dirname, "..", "updates.js");

function load() {
  const text = fs.readFileSync(FILE, "utf8");
  const m = /const U = (\{[\s\S]*\});\n  if \(typeof module/.exec(text);
  if (!m) throw new Error("updates.js is not in the expected format");
  return JSON.parse(m[1]);
}
function save(u) {
  fs.writeFileSync(FILE, `/* SnowStoke update log: what Claude's daily updates changed, newest first. Edit with tools/log.js. */
(function (root) {
  "use strict";
  const U = ${JSON.stringify(u, null, 1)};
  if (typeof module === "object" && module.exports) module.exports = U;
  else root.SnowUpdates = U;
})(typeof self !== "undefined" ? self : this);
`);
}
module.exports = { load, save, FILE };

if (require.main === module) {
  let args = process.argv.slice(2);
  let date = new Date().toISOString().slice(0, 10);
  if (args[0] === "--checked") {
    const u = load();
    u.checked = new Date().toISOString();
    save(u);
    console.log("checked", u.checked);
    process.exit(0);
  }
  if (args[0] === "--date") { date = args[1]; args = args.slice(2); }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !args.length) {
    console.log('usage: node tools/log.js [--date YYYY-MM-DD] "line" ...');
    process.exit(1);
  }
  const u = load();
  let e = u.log.find((x) => x.date === date);
  if (!e) { e = { date, items: [] }; u.log.push(e); }
  for (const a of args) if (!e.items.includes(a)) e.items.push(a);
  u.log.sort((a, b) => b.date.localeCompare(a.date));
  u.log = u.log.slice(0, 120);
  save(u);
  console.log(JSON.stringify(e, null, 1));
}
