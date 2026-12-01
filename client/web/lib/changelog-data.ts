/**
 * Real, dated entries sourced from actual project history (memory.md / git
 * log) — never invented. Single source of truth for both /changelog and
 * /update-required, so the two pages can't silently drift apart. Update by
 * checking real history, not by guessing what "should" have shipped. Per
 * docs/planning/02-design-mandate.md SS6.
 */
export interface ChangelogEntry {
  date: string;
  title: string;
  items: string[];
}

export const CHANGELOG_ENTRIES: ChangelogEntry[] = [
  {
    date: "2026-11-11",
    title: "Meet Buer in full, and the kiosk asks \"Are you still there?\" before it ends your visit",
    items: [
      "The app's welcome page, start-up screen and \"time to update\" screen now show Buer standing there in full instead of just her face in a circle.",
      "At the kiosk, if you stop touching the screen in the middle of a visit, it now waits 3 minutes (it used to be 2) and then asks \"Are you still there?\" with a 30-second countdown. Tap \"I'm still here\" to carry on. If nobody answers, the visit ends so the next person doesn't get your account.",
    ],
  },
  {
    date: "2026-10-30",
    title: "A gentler belt, a clearer \"please take your bottle\", and a new points table",
    items: [
      "When you put a bottle in, the belt now moves it forward for just half a second and then stops, and stays stopped while the kiosk checks it. It used to keep nudging it along.",
      "If the bottle is accepted, it drops into the bin as before. If it isn't, the screen says \"PLEASE GET THE BOTTLE\" and the belt stays still - nothing is pulled back out at you. Take your bottle off the belt and you can try again.",
      "The kiosk keeps looking at the belt after that, and only lets the next bottle in once nothing is left on it.",
      "The kiosk's bottle recognition was updated again and now knows a 350 mL bottle as its own size.",
      "Points per bottle now follow the new table: 190 mL = 0.5, 237-290 mL = 1, 350-500 mL = 3, 1000 mL = 5, 1500-1750 mL = 8, 2000 mL = 10. The change: a 350 mL bottle now earns 3 points instead of 1. One point is still one minute of charging.",
    ],
  },
  {
    date: "2026-10-21",
    title: "The kiosk now knows more bottle sizes, and turns away what isn't a plastic bottle",
    items: [
      "The kiosk's bottle recognition was retrained. It now tells 237 mL, 290 mL and 1.75 L bottles apart from the other sizes, so each one is measured as its own size.",
      "Things that are not PET plastic bottles are now recognised as such and turned away at the kiosk, with no credits.",
      "Credits for each bottle size work the same as before.",
    ],
  },
  {
    date: "2026-10-15",
    title: "The bin-full gauge reads the bin properly",
    items: [
      "The two sensors that watch the bin were moved to look across it at different heights. The gauge now reads empty, about half full, or full, instead of staying at 0% on a half-full bin.",
      "A bottle dropping past a sensor no longer makes the gauge jump: the level has to hold for a few seconds before the kiosk believes it.",
      "When the bin reads full, the kiosk stops accepting bottles until it is emptied, as before.",
    ],
  },
  {
    date: "2026-10-14",
    title: "The app no longer gets stuck on \"can't reach EcoCharge\"",
    items: [
      "Fixed: if the EcoCharge server restarted while the app was open, the app kept trying the old address and showed \"We can't reach EcoCharge right now\" until you closed it completely and opened it again.",
      "Now the app looks up the new address by itself and tries again, so a server restart no longer needs you to do anything.",
    ],
  },
  {
    date: "2026-10-12",
    title: "Guest accounts now last 3 days",
    items: [
      "A guest account you don't use for 3 days now closes, and its credits are lost. It used to be 30 days. Every time you sign in to it, the 3 days start again.",
      "Want to keep your credits? Save the guest account to the app (number + PIN) before the 3 days are up. The kiosk and the app both say \"3 days\" now.",
    ],
  },
  {
    date: "2026-10-10",
    title: "No phone? Recycle as a guest, then save it to the app",
    items: [
      "Phone dead or not with you? Tap \"Continue as Guest\" on the kiosk. \"No PIN code yet?\" gives you your own guest number and a 6-digit PIN - write them down or take a photo, because the PIN is shown only once.",
      "A guest account is yours alone: its own credits, which you can recycle into and charge from just like a normal account. Next time, type the number and PIN to pick up where you left off.",
      "Save it for good in the app: right after you sign up, the app asks \"Have a guest account?\", and you can also find it later on Home and on your Credits. Enter the number and PIN and every credit moves into your account.",
      "Already signed in as a guest at the kiosk? Tap \"Save to it\", scan the code with the app, and the kiosk asks before it moves your credits.",
      "A guest account you don't use for 30 days closes, and its credits are lost. There is no way to recover a forgotten PIN, so save it to the app when you can.",
      "Your credit history now says what each line was for, such as \"Bottle recycled\", \"Charging\" or \"Saved from a guest account\".",
      "The app now finds the EcoCharge server by itself when it starts, so a server restart no longer means downloading a new app.",
    ],
  },
  {
    date: "2026-10-01",
    title: "Points by bottle size, and the app connects again",
    items: [
      "Every bottle now earns points by its size: 0.5 for a small 190 mL bottle, 1 for 237-290 mL, 3 for 500 mL, 5 for 1 L, 8 for 1.5-1.75 L and 10 for a 2 L bottle.",
      "One point is one minute of charging. The kiosk shows the full table before you start.",
      "Half points now show properly in the app: a balance of 2.5 reads 2.5 min, not 2.",
      "Points you already had are kept as they are, and each one is now worth one minute.",
      "Fixes the app being unable to sign in or load your balance after our server moved to a new address. Update to this version to connect again.",
      "The \"No app yet?\" code on the kiosk now opens this website, where you can read about EcoCharge and get the app.",
    ],
  },
  {
    date: "2026-09-24",
    title: "See and stop your charging from your phone",
    items: [
      "The home screen now shows every port you are charging on, with the time left counting down live.",
      "You can stop any of them early with the Stop button. The app asks first, and the port switches off right away. Time you haven't used isn't given back as credits.",
      "Tap a charging port to open its full countdown.",
    ],
  },
  {
    date: "2026-09-24",
    title: "Clearer messages when something goes wrong",
    items: [
      "If sign-in or sign-up fails, the app now tells you what to do in one plain sentence. It used to show a block of technical text.",
      "If your phone blocks the camera, the scan screen now says EcoCharge needs the camera and offers Try Again, instead of \"An unexpected error occurred.\"",
      "In dark mode, the \"Register\", \"Sign In\" and \"Skip\" links on the welcome screens are readable again.",
      "The filters on your credits and deposits now use EcoCharge green.",
    ],
  },
  {
    date: "2026-09-24",
    title: "A redesigned app, a dark mode you can choose, and Buer keeping you company",
    items: [
      "Every screen has been redesigned: sign-in, home, scanning a kiosk, charging, your credits, your deposits, the kiosk list and your profile.",
      "Dark mode follows your phone's setting, and you can now override it: Profile → Account Settings → Appearance lets you pick System, Light or Dark. Your choice is remembered after the app closes.",
      "Buer, the EcoCharge mascot, greets you on the home screen. She also steps in when there is nothing to show yet, with a button that takes you to the next useful step.",
      "Your credit and deposit lists can now be filtered (earned or used, accepted or rejected) and are grouped by day.",
      "If the kiosk list cannot load, the app now says so and gives you a Try Again button, instead of claiming there are no kiosks.",
      "The charging countdown is now a ring that shrinks as your time runs down.",
    ],
  },
  {
    date: "2026-09-23",
    title: "The app is now called EcoCharge — a fresh install, with a real icon and a real signature",
    items: [
      "The app finally carries its own name and icon everywhere you see it — the app switcher, the home screen, the install prompt — instead of the placeholder \"Flutter App\" name and icon it launched with.",
      "This is a new app identity on your phone, not an update: Android sees a name change like this as a different app. You'll need to install this version fresh; your account and credits live on the server, not on your phone, so nothing is lost.",
      "Every release from here on is signed with a real, permanent signing key instead of a temporary development one, so future updates can install over this one without asking you to reinstall again.",
      "The mascot now appears as her real character art instead of a placeholder emoji.",
    ],
  },
  {
    date: "2026-09-18",
    title: "Scan to start — the kiosk now links to your account, and guest mode is gone",
    items: [
      "You start a session by scanning the QR code on the kiosk with the EcoCharge app. Every bottle you deposit and every minute you charge is now credited to your own account.",
      "Guest mode has been removed. Guest credits went into a shared pool and could never be moved to an account you registered afterwards — so they were, in practice, thrown away.",
      "Scanning the kiosk code with your phone's plain camera now opens a page that tells you what you scanned and where to get the app, instead of showing unreadable text.",
      "This app version is required: older installs cannot read the new kiosk code and will ask you to update.",
      "You can charge on more than one port at the same time from a single phone.",
    ],
  },
  {
    date: "2026-09-17",
    title: "Three languages on the kiosk, and a bin gauge that admits when it cannot see",
    items: [
      "The kiosk speaks English, Tagalog and Bisaya (Cebuano), reviewed by native speakers rather than left as machine output. It resets to English between people, so nobody inherits the last person's language.",
      "The bin-full gauge now says “sensor not responding” when the sensor is not responding, instead of confidently showing an empty bin.",
      "Staff can calibrate the bin from the admin console by emptying it and pressing a button, rather than typing distances.",
      "The deposit-refused and nearly-full thresholds are now genuinely the ones set in Settings — two hard-coded copies were quietly ignoring them.",
    ],
  },
  {
    date: "2026-09-13",
    title: "Charging measured properly, and a billing bug that would have sold you 15 seconds",
    items: [
      "Charging ports are measured as true RMS over whole mains cycles. The previous method read one arbitrary point of a 60 Hz wave, which made every voltage and current figure meaningless.",
      "Fixed a real billing bug: a session started that day would have given roughly 15 seconds per credit, because the length was worked out from a reading taken before the port was even switched on.",
      "A credit now buys both a time allowance and an energy allowance, so a laptop uses credits faster than a phone. Currently measuring only, not enforcing.",
      "The system refuses to act on any sensor it has not confirmed is telling the truth.",
    ],
  },
  {
    date: "2026-08-11",
    title:
      "Self-hosted infrastructure, security hardening, and a real bug-fix pass across every surface",
    items: [
      "Moved off third-party hosting entirely — the API, admin console, and AI detection service now run on infrastructure the team fully controls.",
      "Closed a real gap before making the admin console reachable outside the team's private network: added rate limiting to admin login.",
      "Added real automated test coverage for the first time — backend, AI detection service, and a full end-to-end integration suite.",
      "Fixed a bug where the admin dashboard's offline-kiosk alert banner had never actually fired, despite looking correct.",
      "Fixed a theming bug where switching the admin console to light mode silently had no effect on most of the interface.",
      "Added a real animated falling-leaves background to the kiosk's idle screen.",
      "Fixed three real bugs that were silently blocking the mobile app from building at all, including a broken avatar-upload path.",
      "Full documentation audit across the project, to keep the written plan honest against what's actually shipped.",
    ],
  },
  {
    date: "2026-08-10",
    title: "Component library rebuild, real AI training run, planning overhaul",
    items: [
      "Kiosk and Admin Console both moved off HeroUI — Admin Console now runs on Mantine, the Kiosk on shadcn/ui — as a full rebuild, not a re-theme.",
      "Fixed a banned default-font regression (Inter) on both apps; wired the real typography system instead.",
      "Kicked off a real model training run against an expanded, corrected training/validation split.",
      "Full project documentation and planning audit, so the plan actually matches the shipped system.",
    ],
  },
  {
    date: "2026-07-22",
    title: "Security hardening and guest-flow protections",
    items: [
      "Closed unauthenticated kiosk telemetry endpoints.",
      "Added a hard server-side cutoff so deposits stop once a bin is full, instead of risking a physical jam.",
      "Rate-limited guest session, deposit, and charging-start endpoints.",
      "Added automatic recovery for charging sessions left stranded by an offline kiosk.",
      "Removed a legacy backend prototype and other dead code.",
    ],
  },
];
