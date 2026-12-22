// Build + dossier tests for the make.fun entry. Run: node tests/build.test.mjs
// Verifies: deterministic builds (dossier.json included), the vendored kit
// library is byte-identical to the official kit, the dossier parses, the
// screenshots sit inside the gate caps, and the game stays offline.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
// starter/vendor/makefun-game.ts in the official kit (kit.json entry).
const KIT_VENDOR_SHA256 = "dc67187521b24025ff952f8c231485a6eb92d6d71d29edd2a08154ffb4376129";

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? "PASS" : "FAIL") + "  " + name + (detail ? " — " + detail : ""));
  if (!ok) failures++;
}
function walkFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}
function snapshot(dir) {
  return walkFiles(dir)
    .map((f) => relative(dir, f) + ":" + createHash("sha256").update(readFileSync(f)).digest("hex"))
    .join("\n");
}
function build() {
  execFileSync(process.execPath, ["main.ts"], {
    cwd: ROOT,
    env: { ...process.env, MAKEFUN_OUTPUT_DIR: "out" },
    stdio: "pipe",
  });
}

// 1. Build twice from a clean out/, compare byte-for-byte (dossier included).
rmSync(join(ROOT, "out"), { recursive: true, force: true });
build();
const first = snapshot(join(ROOT, "out"));
build();
const second = snapshot(join(ROOT, "out"));
check("build is deterministic (two runs, identical out/ incl. dossier.json)", first === second);

// 2. Expected outputs exist.
for (const rel of ["out/dossier.json", "out/game/index.html", "out/game/style.css"]) {
  let ok = false;
  try { ok = statSync(join(ROOT, rel)).size > 0; } catch { ok = false; }
  check("output exists: " + rel, ok);
}

// 3. Vendored kit library is byte-identical to the official kit file.
const vendorHash = createHash("sha256").update(readFileSync(join(ROOT, "vendor/makefun-game.ts"))).digest("hex");
check("vendor/makefun-game.ts hash equals kit.json entry", vendorHash === KIT_VENDOR_SHA256, vendorHash.slice(0, 16) + "…");

// 4. main.ts wires the vendor dossier builder with the gate caps.
const mainTs = readFileSync(join(ROOT, "main.ts"), "utf8");
check("main.ts imports buildDossier from the vendor library", /from ["']\.\/vendor\/makefun-game\.ts["']/.test(mainTs) && mainTs.includes("buildDossier"));
check("main.ts uses MAKEFUN_OUTPUT_DIR with /output default", mainTs.includes("MAKEFUN_OUTPUT_DIR") && /["']\/output["']/.test(mainTs));
for (const cap of ["163840", "262144", "993", "50331648", "1000"]) {
  check("main.ts sets gate cap " + cap, mainTs.includes(cap));
}
check("main.ts handles DossierError with a refusal report", mainTs.includes("DossierError") && mainTs.includes("refusalReport"));

// 5. dossier.json parses and carries the game + 4 images.
const dossier = JSON.parse(readFileSync(join(ROOT, "out/dossier.json"), "utf8"));
check("dossier.json parses with makefun/dossier/v1 schema", dossier.schema === "makefun/dossier/v1");
check("dossier carries 4 screenshot images", Array.isArray(dossier.images) && dossier.images.length === 4);
check("dossier text describes the game sources", typeof dossier.text === "string" && dossier.text.includes("game/index.html"));
const dossierBytes = statSync(join(ROOT, "out/dossier.json")).size;
check("dossier.json within kit dossier_max_bytes (1572864)", dossierBytes <= 1572864, dossierBytes + " bytes");

// 6. Screenshots within gate caps: count, bytes, dimensions.
const shots = walkFiles(join(ROOT, "screenshots"));
check("screenshot count within cap (max 4)", shots.length >= 3 && shots.length <= 4, shots.length + " screenshots");
for (const shot of shots) {
  const name = relative(ROOT, shot);
  const bytes = statSync(shot).size;
  check(name + " ≤ 262144 bytes", bytes <= 262144, bytes + " bytes");
  const head = readFileSync(shot).subarray(0, 24);
  const isPng = head[0] === 0x89 && head[1] === 0x50;
  if (isPng) {
    const width = head.readUInt32BE(16), height = head.readUInt32BE(20);
    const longSide = Math.max(width, height), shortSide = Math.min(width, height);
    check(name + " dimensions within caps (long ≤1280, short ≥480)", longSide <= 1280 && shortSide >= 480, width + "x" + height);
  }
}

// 7. Game sources reference no external URLs and make no network calls.
const urlPattern = /https?:\/\/([^\s"'<>)\\]+)/g;
const external = [];
let networkCalls = [];
for (const file of walkFiles(join(ROOT, "game"))) {
  if (!/\.(html|css|js|mjs|json)$/.test(file)) continue;
  const text = readFileSync(file, "utf8");
  for (const m of text.matchAll(urlPattern)) {
    if (m[1].split("/")[0] !== "www.w3.org") external.push(relative(ROOT, file) + ": " + m[0]);
  }
  if (/\.(js|mjs)$/.test(file) && /\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon/.test(text)) {
    networkCalls.push(relative(ROOT, file));
  }
}
check("game sources reference no external URLs", external.length === 0, external.join("; "));
check("game scripts make no network calls", networkCalls.length === 0, networkCalls.join("; "));

// 8. Output game tree is a faithful copy of game/.
check("out/game matches game/ byte-for-byte",
  snapshot(join(ROOT, "out/game")) === snapshot(join(ROOT, "game")));

console.log(failures === 0 ? "\nAll build tests passed." : "\n" + failures + " test(s) FAILED.");
process.exit(failures === 0 ? 0 : 1);
