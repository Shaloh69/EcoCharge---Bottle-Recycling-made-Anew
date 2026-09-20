// Copies the idle video from the repo's brand/ folder into public/ so Next can
// serve it. It runs before `dev` and before `build`.
//
// Why a copy and not a checked-in duplicate: the three files are ~16 MB, and
// they already live in git once under brand/video/ (the pipeline that makes
// them is brand/tools/idle_video.py). A second copy in public/ would double
// that on every change, so public/brand/video/ is git-ignored and rebuilt
// here. The deploy tars public/brand, so the copy ships with the build.
//
// It copies only when the source is newer, so a rebuild is not 16 MB of I/O.
import { cpSync, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "..", "..", "..", "brand", "video");
const dest = join(here, "..", "public", "brand", "video");
const FILES = [
  "idle-welcome.webm",
  "idle-welcome.mp4",
  "idle-welcome-poster.webp",
  "idle-welcome.json",
  "idle-welcome.en.vtt",
];

if (!existsSync(src)) {
  // Not fatal: the idle screen falls back to its silent pages without the
  // video, and a build on a machine without brand/ must not die here.
  console.warn(`[brand-video] ${src} not found — skipping`);
  process.exit(0);
}

mkdirSync(dest, { recursive: true });
let copied = 0;

for (const f of FILES) {
  const from = join(src, f);
  const to = join(dest, f);

  if (!existsSync(from)) {
    console.warn(`[brand-video] missing ${f}`);
    continue;
  }
  if (existsSync(to) && statSync(to).mtimeMs >= statSync(from).mtimeMs) continue;
  cpSync(from, to);
  copied += 1;
}
console.log(`[brand-video] ${copied} file(s) copied into public/brand/video`);
