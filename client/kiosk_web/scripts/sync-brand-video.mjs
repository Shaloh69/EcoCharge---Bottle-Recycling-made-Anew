// Copies the idle video and the event voice lines from the repo's brand/
// folder into public/ so Next can serve them. Runs before `dev` and `build`.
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
const brand = join(here, "..", "..", "..", "brand");
const pub = join(here, "..", "public", "brand");
/** [source folder, published folder, files]. A missing file is warned about, not fatal. */
const GROUPS = [
  [
    join(brand, "video"),
    join(pub, "video"),
    [
      "idle-welcome.webm",
      "idle-welcome.mp4",
      "idle-welcome-poster.webp",
      "idle-welcome.json",
      "idle-welcome.en.vtt",
    ],
  ],
  [
    join(brand, "audio"),
    join(pub, "audio"),
    // The generated lines (*-male, the Arabic-accented voice) are copied when
    // they exist; the kiosk is simply silent for a line whose file is not
    // there yet. There is no Buer "hello" - only the easter egg says it.
    [
      "welcome.webm",
      "welcome.m4a",
      "choose.webm",
      "choose.m4a",
      "goodbye.webm",
      "goodbye.m4a",
      "hello-male.webm",
      "intro-male.webm",
      "welcome-male.webm",
      "choose-male.webm",
      "goodbye-male.webm",
      "event-lines.json",
    ],
  ],
];

let copied = 0;

for (const [src, dest, files] of GROUPS) {
  if (!existsSync(src)) {
    // Not fatal: the page falls back to silence, and a build on a machine
    // without brand/ must not die here.
    console.warn(`[brand-assets] ${src} not found — skipping`);
    continue;
  }
  mkdirSync(dest, { recursive: true });
  for (const f of files) {
    const from = join(src, f);
    const to = join(dest, f);

    if (!existsSync(from)) continue;
    if (existsSync(to) && statSync(to).mtimeMs >= statSync(from).mtimeMs)
      continue;
    cpSync(from, to);
    copied += 1;
  }
}
console.log(`[brand-assets] ${copied} file(s) copied into public/brand`);
