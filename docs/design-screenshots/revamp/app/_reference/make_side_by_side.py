"""Builds docs/design-screenshots/revamp/app/<screen>/side-by-side.png.

Four panels per screen at the same height: the template's own published
screenshot (light), ours (light), the template (dark), ours (dark). The
templates are danilo62x's MIT Flutter kits; their screenshots are downloaded
into _reference/flutter-<kit>/repo-screenshots/ from each repo's screenshots/
folder. Ours come from the Flutter web build at 412x915 (the Android
emulator for the older captures). Prefers a fresh
ours-1.3.1-<theme>.png (then 1.3.0) when present.
"""
import os
from PIL import Image, ImageDraw, ImageFont

APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REF = os.path.join(APP, "_reference")

# screen -> (kit, light file, dark file, what it is in the kit, our light, our dark)
PAIRS = {
    "splash": ("auth", "auth.png", "auth-9.png", "Onboarding hero (the kit has no splash)",
               ["ours-1.3.1-light.png", "ours-1.3.0-light.png", "ours-emulator-settled.png"], ["ours-1.3.1-dark.png", "ours-1.3.0-dark.png"]),
    "onboarding": ("auth", "auth.png", "auth-9.png", "Onboarding",
                   ["ours-1.3.1-light.png", "ours-1.3.0-light.png", "ours-slide1-mascot.png"], ["ours-1.3.1-dark.png", "ours-1.3.0-dark.png"]),
    "login": ("auth", "auth-2.png", "auth-10.png", "Login",
              ["ours-1.3.1-light.png", "ours-1.3.0-light.png", "ours-emulator.png"], ["ours-1.3.1-dark.png", "ours-1.3.0-dark.png"]),
    "register": ("auth", "auth-3.png", "auth-11.png", "Sign up",
                 ["ours-1.3.1-light.png", "ours-1.3.0-light.png", "ours-emulator.png"], ["ours-1.3.1-dark.png", "ours-1.3.0-dark.png"]),
    "home": ("fintech", "fintech.png", "fintech-9.png", "Wallet",
             ["ours-1.3.1-light.png", "ours-1.3.0-light.png", "ours-emulator-light-mascot.png"],
             ["ours-1.3.1-dark.png", "ours-1.3.0-dark.png", "ours-emulator-dark-mascot.png"]),
    "scan-kiosk": ("fintech", "fintech-5.png", "fintech-13.png", "Receive Pix (QR in a frame)",
                   ["ours-1.3.1-light.png", "ours-1.3.0-light.png", "ours-emulator-light.png"],
                   ["ours-1.3.1-dark.png", "ours-1.3.0-dark.png", "ours-emulator-dark.png"]),
    "charging": ("fitness", "fitness-3.png", "fitness-11.png", "Exercise player (circular countdown)",
                 ["ours-1.3.1-light.png", "ours-1.3.0-light.png", "ours-emulator-light.png"],
                 ["ours-1.3.1-dark.png", "ours-1.3.0-dark.png", "ours-emulator-dark.png"]),
    "credit-balance": ("fintech", "fintech-2.png", "fintech-10.png", "Transactions",
                       ["ours-1.3.1-light.png", "ours-1.3.0-light.png", "ours-emulator-light-empty-mascot.png"],
                       ["ours-1.3.1-dark.png", "ours-1.3.0-dark.png", "ours-emulator-dark-empty-mascot.png"]),
    "deposit-history": ("dashboard", "dashboard-3.png", "dashboard-12.png", "Orders (list + status filter + pills)",
                        ["ours-1.3.1-light.png", "ours-1.3.0-light.png", "ours-emulator-light-empty-mascot.png"],
                        ["ours-1.3.1-dark.png", "ours-1.3.0-dark.png", "ours-emulator-dark-empty-mascot.png"]),
    "kiosk-list": ("travel", "travel-3.png", "travel-11.png", "Hotels (location cards list)",
                   ["ours-1.3.1-light.png", "ours-1.3.0-light.png", "ours-emulator-light.png"],
                   ["ours-1.3.1-dark.png", "ours-1.3.0-dark.png", "ours-emulator-dark.png"]),
    "profile": ("fintech", "fintech-8.png", "fintech-16.png", "Profile",
                ["ours-1.3.1-light.png", "ours-1.3.0-light.png", "ours-emulator-light.png"],
                ["ours-1.3.1-dark.png", "ours-1.3.0-dark.png", "ours-emulator-dark.png"]),
    "update-required": ("auth", "auth-7.png", "auth-15.png", "Success (icon, title, body, one action)",
                        ["ours-1.3.1-light.png", "ours-1.3.0-light.png", "ours-emulator-light.png"],
                        ["ours-1.3.1-dark.png", "ours-1.3.0-dark.png", "ours-emulator-dark.png"]),
    "settings": ("dashboard", "dashboard-9.png", "dashboard-18.png", "Settings",
                 ["ours-1.3.1-light.png", "ours-1.3.0-light.png", "ours-emulator-light-system.png"],
                 ["ours-1.3.1-dark.png", "ours-1.3.0-dark.png", "ours-emulator-dark-override.png"]),
}

H = 900
LABEL = 44


def first_existing(folder, names):
    for n in names:
        p = os.path.join(folder, n)
        if os.path.exists(p):
            return p
    return None


def panel(path, caption):
    if path is None:
        im = Image.new("RGB", (415, H), (235, 235, 235))
        ImageDraw.Draw(im).text((20, H // 2), "no capture of ours in this theme", fill=(90, 90, 90))
    else:
        im = Image.open(path).convert("RGB")
        im = im.resize((round(im.width * H / im.height), H), Image.LANCZOS)
    out = Image.new("RGB", (im.width, H + LABEL), "white")
    out.paste(im, (0, LABEL))
    ImageDraw.Draw(out).text((8, 6), caption, fill="black")
    return out


def main():
    for screen, (kit, lf, df, what, ours_l, ours_d) in PAIRS.items():
        folder = os.path.join(APP, screen)
        kit_dir = os.path.join(REF, f"flutter-{kit}", "repo-screenshots")
        ol = first_existing(folder, ours_l)
        od = first_existing(folder, ours_d)
        panels = [
            panel(os.path.join(kit_dir, lf), f"TEMPLATE danilo62x/flutter-{kit} (MIT)\n{what} - light - {lf}"),
            panel(ol, f"OURS - {screen} - light\n{os.path.basename(ol) if ol else '-'}"),
            panel(os.path.join(kit_dir, df), f"TEMPLATE flutter-{kit} - dark\n{df}"),
            panel(od, f"OURS - {screen} - dark\n{os.path.basename(od) if od else '-'}"),
        ]
        gap = 16
        w = sum(p.width for p in panels) + gap * (len(panels) - 1)
        sheet = Image.new("RGB", (w, H + LABEL), (255, 255, 255))
        x = 0
        for p in panels:
            sheet.paste(p, (x, 0))
            x += p.width + gap
        target = os.path.join(folder, "side-by-side.png")
        sheet.save(target)
        print(screen, "->", os.path.relpath(target, APP), "| ours:",
              os.path.basename(ol) if ol else None, os.path.basename(od) if od else None)


if __name__ == "__main__":
    main()
