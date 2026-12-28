#!/usr/bin/env node
/**
 * Build the delivery disc folder.
 *
 *   node scripts/build-disc.mjs                 # → dist/Aybek-DISC-v7
 *   node scripts/build-disc.mjs --out D:\DISC   # somewhere else
 *   node scripts/build-disc.mjs --no-source     # leave the source zip out
 *
 * What it produces
 *   dist/Aybek-DISC-v7/
 *     AUTORUN.INF  START-HERE.bat  README-FIRST-FA.txt  CHECKLIST-FA.txt
 *     RAHNAMA-FA.html
 *     MANIFEST-SHA256          one hash per file, `sha256sum -c` compatible
 *     MANIFEST.txt             what is on the disc, how big, what is missing
 *     HOSPITAL/                the built application — `node server.js`, no npm
 *     SOURCE/                  the sources as a zip, for whoever maintains it
 *     TOOLS/                   the ISO and DVD scripts, node installer slot
 *     DOCS/                    the guides
 *
 * Why the application is prebuilt: the hospital computers have no internet and
 * no developer to run npm install. `next build` with `output: "standalone"` copies
 * the server plus only the modules it imports, so the disc works with a plain
 * Node.js install. No SQLite database, demo account or patient record is shipped.
 * The first start provisions one administrator with a unique random password.
 *
 * Everything is written fresh each run; nothing is appended to an old disc folder.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";

const root = process.cwd();
const argv = process.argv.slice(2);
const argOf = (flag, fallback) => {
  const i = argv.indexOf(flag);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : fallback;
};
const out = path.resolve(root, argOf("--out", path.join("dist", "Aybek-DISC-v7")));
const withSource = !argv.includes("--no-source");
const VERSION = "7";

const say = (m) => console.log(`  ${m}`);
const ok = (m) => console.log(`  [ok]   ${m}`);
const warn = (m) => console.log(`  [!]    ${m}`);
const die = (m) => {
  console.error(`  [x]    ${m}`);
  process.exit(1);
};

const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
const rel = (p) => path.relative(out, p).split(path.sep).join("/");

/* --------------------------------------------------------------- 0. preflight */
console.log("");
console.log("  AYBEK HOSPITAL — BUILD DELIVERY DISC");
console.log("  ------------------------------------");

const standalone = path.join(root, ".next", "standalone");
if (!fs.existsSync(path.join(standalone, "server.js"))) {
  die("No standalone build. Run `npm run build` first (next.config.ts sets output: \"standalone\").");
}
// Read catalogue metadata only. New discs never include a live/demo database.
const hmsSource = fs.readFileSync(path.join(root, "lib", "hms", "db.ts"), "utf8");
const schemaMatch = hmsSource.match(/const SCHEMA = \`([\s\S]*?)\`;\s*let ready = false;/);
if (!schemaMatch || !schemaMatch[1].includes("CREATE TABLE IF NOT EXISTS hms_users")) {
  die("Could not extract the current HMS schema for the secure offline first-run helper.");
}
let catalogueStats;
try {
  const generated = JSON.parse(fs.readFileSync(path.join(root, "data", "disease-regimens.json"), "utf8"));
  catalogueStats = {
    conditions: Number(generated.totals?.diseases ?? 0),
    chapters: Number(generated.totals?.chapters ?? 0),
    prescriptions: Number(generated.totals?.prescriptionExamples ?? 0),
    formulary: Number(generated.totals?.formularyMedicines ?? 0),
  };
  if (!catalogueStats.conditions || !catalogueStats.chapters || !catalogueStats.prescriptions || !catalogueStats.formulary) {
    die("Generated catalogue metadata is incomplete. Run npm run hms:regimens first.");
  }
} catch (error) {
  die(`Could not read the generated catalogue metadata: ${error.message}`);
}
const hmsSchemaSql = schemaMatch[1];
ok(`catalogue metadata: ${catalogueStats.conditions} conditions · ${catalogueStats.prescriptions} synthetic examples described in JSON; no records will be shipped`);
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const copyDir = (from, to, skip = () => false) => {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name);
    const dst = path.join(to, entry.name);
    if (skip(src, entry)) continue;
    if (entry.isDirectory()) copyDir(src, dst, skip);
    else if (entry.isSymbolicLink()) continue;
    else fs.copyFileSync(src, dst);
  }
};

/* ------------------------------------------------------- 1. HOSPITAL/ (the app) */
say("Copying the built application (no npm needed on site)…");
const hospital = path.join(out, "HOSPITAL");
copyDir(standalone, hospital, (src, entry) => {
  // .next/cache is a build cache, and any real database or signing key must never
  // .next/cache is a build cache. No database or signing key may travel on a disc.
  if (src.endsWith(path.join(".next", "cache"))) return true;
  if (entry.name === "data") return true;
  return false;
});
// the standalone output does not include these two; Next documents copying them
copyDir(path.join(root, ".next", "static"), path.join(hospital, ".next", "static"));
if (fs.existsSync(path.join(root, "public"))) copyDir(path.join(root, "public"), path.join(hospital, "public"));

const hospitalData = path.join(hospital, "data");
fs.mkdirSync(hospitalData, { recursive: true });
// Preserve non-sensitive reference/catalogue files, never ship databases or private keys.
copyDir(path.join(root, "data"), hospitalData, (src, entry) =>
  entry.isDirectory() ? false :
    /\.(?:db|sqlite|sqlite3)$/i.test(entry.name) ||
    /^(?:license\.key|slotly\.db(?:-wal|-shm|-journal)?|demo-hospital\.db)$/i.test(entry.name)
);
const bootstrapTemplate = fs.readFileSync(path.join(root, "scripts", "bootstrap-hms-admin-disc.template.mjs"), "utf8");
if (!bootstrapTemplate.includes("/*__HMS_SCHEMA_SQL__*/")) die("Standalone first-run template is missing its HMS schema marker.");
const bootstrapSource = bootstrapTemplate.replace("/*__HMS_SCHEMA_SQL__*/", JSON.stringify(hmsSchemaSql));
fs.writeFileSync(path.join(hospital, "bootstrap-admin.mjs"), bootstrapSource, "utf8");
ok(`HOSPITAL/ prepared with secure first-run administrator bootstrap and no shipped database (${mb(dirSize(hospital))})`);

const startBat = [
  "@echo off",
  "rem Aybek Hospital - secure first-run setup and local-only start",
  "setlocal",
  'cd /d "%~dp0"',
  "where node >nul 2>&1",
  "if errorlevel 1 (echo Node.js 22 or newer is required. Install it from TOOLS and retry.& pause & exit /b 1)",
  'if not exist "data" mkdir "data"',
  "echo First-run security check. New installations create one administrator.",
  "echo Existing patient records are preserved. Legacy demo accounts require explicit confirmation to disable.",
  "node bootstrap-admin.mjs",
  "if errorlevel 1 (echo Setup was not completed. No demo database was copied.& pause & exit /b 1)",
  "echo.",
  "echo Hospital is starting locally: http://127.0.0.1:3000/hms/login",
  "echo Direct LAN binding is disabled. LAN access requires a reviewed TLS reverse proxy.",
  "echo Keep this window open. Press Ctrl+C to stop.",
  "echo.",
  "set PORT=3000",
  "set HOSTNAME=127.0.0.1",
  "node server.js",
  "echo Hospital server stopped. Database: data\\slotly.db",
  "pause"
].join("\r\n");
fs.writeFileSync(path.join(hospital, "START-HOSPITAL.bat"), startBat, "utf8");

const firstReadme = [
  "AYBEK TEN-BED SPECIALY SURGICAL HOSPITAL",
  "شفاخانه ده بستر جراحی ایبک",
  `Version ${VERSION} — offline installation disc`,
  "",
  "INSTALL",
  "  1. Install Node.js 22 or newer if it is not already present.",
  "  2. Copy the complete HOSPITAL folder to C:\\Aybek-Hospital.",
  "  3. Double-click START-HOSPITAL.bat.",
  "  4. On a new empty database, enter the first administrator name and email.",
  "  5. A unique random password is displayed once. Save it securely.",
  "  6. Open http://127.0.0.1:3000/hms/login.",
  "",
  "EXISTING INSTALLATIONS",
  "  Existing databases are preserved. If built-in demo accounts are active,",
  "  the helper asks for DEACTIVATE-DEMO before disabling only those known",
  "  accounts and invalidating their sessions. Other staff and hospital records",
  "  are preserved.",
  "",
  "DATA AND SECURITY",
  "  No hospital database, demo users, synthetic patients, or licence signing key",
  "  is shipped on this disc. The application binds to 127.0.0.1 only.",
  "  LAN use requires a reviewed TLS reverse proxy and firewall restrictions.",
  "",
  "NOT A MEDICAL DEVICE",
  "  Independent clinical validation remains required."
].join("\r\n");
fs.writeFileSync(path.join(out, "README-FIRST-FA.txt"), firstReadme, "utf8");

/* ------------------------------------------------------------ 2. root artefacts */
const discSrc = path.join(root, "aybek-hms", "disc");
// START-HERE.bat is generated below, because the disc now ships a prebuilt
// application instead of a source tree that needed `npm install`.
for (const name of ["AUTORUN.INF", "CHECKLIST-FA.txt", "RAHNAMA-FA.html"]) {
  const from = path.join(discSrc, name);
  if (fs.existsSync(from)) {
    let text = fs.readFileSync(from, "utf8");
    text = text.replace(/AYBEK_HMS_V4/g, `AYBEK_HMS_V${VERSION}`).replace(/v4/gi, `v${VERSION}`);
    fs.writeFileSync(path.join(out, name), text, "utf8");
  } else {
    warn(`${name} missing from aybek-hms/disc — the disc will not auto-start on Windows`);
  }
}
const startHere = [
  "@echo off",
  "setlocal",
  "title Aybek Hospital - secure installation from disc",
  "cd /d \"%~dp0\"",
  "set TARGET=C:\\AybekHMS",
  "where node >nul 2>nul",
  "if errorlevel 1 goto nonode",
  "node -e \"process.exit(Number(process.versions.node.split(String.fromCharCode(46))[0]) >= 22 ? 0 : 1)\"",
  "if errorlevel 1 goto oldnode",
  "if exist \"%TARGET%\\server.js\" choice /C YN /M \"Update program files and preserve hospital records\"",
  "if errorlevel 2 goto cancelled",
  "robocopy \"%~dp0HOSPITAL\" \"%TARGET%\" /E /NFL /NDL /NJH /NJS /NP /XF slotly.db slotly.db-wal slotly.db-shm slotly.db-journal >nul",
  "if errorlevel 8 goto copyfail",
  "echo Installed. Existing database files were preserved.",
  "echo First start creates one administrator on an empty database.",
  "echo No demo database or public demo password is shipped.",
  "echo The application listens on 127.0.0.1 only.",
  "choice /C YN /M \"Start the hospital now\"",
  "if errorlevel 2 goto done",
  "cd /d \"%TARGET%\"",
  "call \"%TARGET%\\START-HOSPITAL.bat\"",
  "goto done",
  ":nonode",
  "echo Node.js 22 or newer is required. Install it from TOOLS and retry.",
  "pause",
  "exit /b 1",
  ":oldnode",
  "echo Node.js 22 or newer is required. Update Node.js and retry.",
  "pause",
  "exit /b 1",
  ":copyfail",
  "echo Could not copy files. Close open app windows and retry.",
  "pause",
  "exit /b 1",
  ":cancelled",
  "echo No changes were made.",
  "pause",
  "exit /b 0",
  ":done",
  "pause",
  "exit /b 0"
].join("\n");
fs.writeFileSync(path.join(out, "START-HERE.bat"), startHere.replace(/\n/g, "\r\n"), "utf8");

// the guide is a real file in the repo, so it can be edited without touching code
fs.mkdirSync(path.join(out, "DOCS"), { recursive: true });
const discInstallSource = path.join(root, "aybek-hms", "docs", "DISC-INSTALL.md");
if (fs.existsSync(discInstallSource)) fs.copyFileSync(discInstallSource, path.join(out, "DOCS", "DISC-INSTALL.md"));

ok("root files (AUTORUN.INF, generated START-HERE.bat, Dari readme and checklist)");

/* ---------------------------------------------------------------- 3. TOOLS/ */
say("Copying the tools…");
const tools = path.join(out, "TOOLS");
copyDir(path.join(discSrc, "TOOLS"), tools);
// the scripts in TOOLS are the source of truth for Windows; bump their volume
// name and example paths to this version so the disc and the image agree
for (const name of fs.readdirSync(tools)) {
  if (!name.endsWith(".ps1")) continue;
  const file = path.join(tools, name);
  const text = fs
    .readFileSync(file, "utf8")
    .replace(/AYBEK_HMS_V4/g, `AYBEK_HMS_V${VERSION}`)
    .replace(/Aybek-Hospital-HMS-v4\.iso/g, `Aybek-Hospital-HMS-v${VERSION}.iso`);
  fs.writeFileSync(file, text, "utf8");
}
fs.writeFileSync(
  path.join(tools, "MAKE-ISO-ON-THIS-COMPUTER.txt"),
  `BUILDING THE .iso FROM THIS FOLDER

Windows (recommended, nothing to install):
    powershell -ExecutionPolicy Bypass -File TOOLS\\MAKE-ISO.ps1
  The image is written next to this disc folder as Aybek-Hospital-HMS-v${VERSION}.iso.
  To burn it straight away:
    powershell -ExecutionPolicy Bypass -File TOOLS\\MAKE-ISO.ps1 -Burn -Drive E:

Any computer with Node.js:
    npm run release:iso

CHECK BEFORE BURNING
  The disc must contain MANIFEST-SHA256. To check a copy of the disc later:
    Windows:  certutil -hashfile <file> SHA256
    Linux:    sha256sum -c MANIFEST-SHA256
`,
  "utf8"
);
ok(`TOOLS/ (${fs.readdirSync(tools).length} files)`);
if (!fs.readdirSync(tools).some((f) => /node.*\.(msi|exe|zip)$/i.test(f))) {
  warn("no Node.js installer in TOOLS/ — the disc still installs if Node is already present");
}

/* ---------------------------------------------------------------- 4. DOCS/ */
say("Copying the guides…");
const docs = path.join(out, "DOCS");
fs.mkdirSync(docs, { recursive: true });
for (const name of ["README.md", "SESSION-HANDOFF.md", "ONE-CLICK-START.bat"]) {
  const from = path.join(root, "aybek-hms", name);
  if (fs.existsSync(from)) fs.copyFileSync(from, path.join(docs, name));
}
const docsDir = path.join(root, "aybek-hms", "docs");
if (fs.existsSync(docsDir)) copyDir(docsDir, path.join(docs, "guides"));
if (fs.existsSync(path.join(root, "docs"))) copyDir(path.join(root, "docs"), path.join(docs, "technical"));
if (fs.existsSync(path.join(root, "README.md"))) fs.copyFileSync(path.join(root, "README.md"), path.join(docs, "PROJECT-README.md"));
ok(`DOCS/ (${fs.readdirSync(docs).length} entries)`);

/* -------------------------------------------------------------- 5. SOURCE/ */
if (withSource) {
  say("Packing the sources…");
  const sourceDir = path.join(out, "SOURCE");
  fs.mkdirSync(sourceDir, { recursive: true });
  const zipPath = path.join(sourceDir, `Aybek-Hospital-HMS-v${VERSION}-source.zip`);
  const listed = spawnSync("git", ["ls-files", "-z"], { cwd: root, encoding: "buffer", maxBuffer: 64 * 1024 * 1024 });
  const files = (listed.stdout ?? Buffer.alloc(0))
    .toString("utf8")
    .split("\0")
    .filter(Boolean)
    // release archives of the bundled ASH application are 48 MB of binaries and
    // have nothing to do with this disc
    .filter((f) => !f.startsWith("releases/") && !f.startsWith("node_modules/") && !/\.(iso|db)$/i.test(f));

  // `zip -@` takes the list on stdin; Windows ships bsdtar, which takes -T
  const zipped = spawnSync(
    "zip",
    ["-q", "-X", "-9", zipPath.startsWith("/") ? zipPath : path.basename(zipPath), "-@"],
    { cwd: root, input: files.join("\n"), encoding: "utf8" }
  );
  if (zipped.status !== 0 || !fs.existsSync(zipPath)) {
    const listFile = path.join(out, ".source-list.txt");
    fs.writeFileSync(listFile, files.join("\n"));
    const tarred = spawnSync("tar", ["-a", "-c", "-f", zipPath, "-T", listFile], { cwd: root, encoding: "utf8" });
    fs.rmSync(listFile, { force: true });
    if (tarred.status !== 0 || !fs.existsSync(zipPath)) {
      warn("could not pack the sources (no zip or tar) — the disc is still usable");
      fs.rmSync(sourceDir, { recursive: true, force: true });
    }
  }
  if (fs.existsSync(zipPath)) ok(`SOURCE/ ${path.basename(zipPath)} (${files.length} files, ${mb(fs.statSync(zipPath).size)})`);
}

/* ------------------------------------------------------------ 6. MANIFEST */
say("Writing the manifests…");

// one record per file, sha256sum-compatible, sorted so two builds compare cleanly
const allFiles = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else allFiles.push(full);
  }
})(out);

const hash = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const manifestLines = [];
let totalBytes = 0;
for (const file of allFiles) {
  const size = fs.statSync(file).size;
  totalBytes += size;
  manifestLines.push(`${hash(file)}  ${rel(file)}`);
}
fs.writeFileSync(path.join(out, "MANIFEST-SHA256"), `${manifestLines.join("\n")}\n`, "utf8");

const byFolder = {};
for (const file of allFiles) {
  const top = rel(file).split("/")[0];
  const key = top.includes("/") ? "(root)" : top;
  byFolder[key] = byFolder[key] ?? { files: 0, bytes: 0 };
  byFolder[key].files += 1;
  byFolder[key].bytes += fs.statSync(file).size;
}

const buildTime = new Date().toISOString().replace("T", " ").slice(0, 19);
const manifestTxt = [
  "AYBEK TEN-BED SPECIALY SURGICAL HOSPITAL",
  `Delivery disc v${VERSION} — built ${buildTime} UTC`,
  "",
  "CONTENTS                          FILES        SIZE",
  ...Object.entries(byFolder).sort(([a],[b]) => a.localeCompare(b)).map(([k,v]) => `  ${k.padEnd(28)}${String(v.files).padStart(6)}${mb(v.bytes).padStart(13)}`),
  `  ${"TOTAL".padEnd(28)}${String(allFiles.length).padStart(6)}${mb(totalBytes).padStart(13)}`,
  "",
  "CLINICAL CATALOGUE REFERENCE",
  `  conditions in catalogue    ${catalogueStats.conditions}` ,
  `  chapters                   ${catalogueStats.chapters}` ,
  `  synthetic examples in JSON ${catalogueStats.prescriptions}` ,
  `  formulary reference        ${catalogueStats.formulary}` ,
  "",
  "DATA AND SECURITY",
  "  No hospital database, demo users, synthetic patients, or licence signing key",
  "  is shipped on this disc. First start provisions one administrator. Existing",
  "  databases are preserved. Direct LAN binding is disabled.",
  "",
  "VERIFY A COPY OF THIS DISC",
  "  Linux / macOS     sha256sum -c MANIFEST-SHA256",
  "  Windows           powershell -Command \"Get-FileHash -Algorithm SHA256 <file>\"",
  "",
  "This disc is not a medical device. Independent clinical validation remains required.",
].join("\n");
fs.writeFileSync(path.join(out, "MANIFEST.txt"), manifestTxt.replace(/\n/g, "\r\n"), "utf8");

/* ------------------------------------------------------------- 7. summary */
const finalSize = dirSize(out);
console.log("");
ok(`${allFiles.length} files, ${mb(finalSize)} → ${out}`);
say(`ISO next:  npm run release:iso     (or TOOLS/MAKE-ISO.ps1 on Windows)`);
if (finalSize > 4_000_000_000) warn("larger than a single-layer DVD (4.7 GB) — use a dual layer disc");
else if (finalSize > 700_000_000) say("this disc needs a DVD (it is larger than a 700 MB CD)");
console.log("");

function dirSize(dir) {
  let bytes = 0;
  const walk = (d) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else bytes += fs.statSync(full).size;
    }
  };
  walk(dir);
  return bytes;
}
