import { describe, expect, it } from "vitest";

import { pairingUrl } from "./pairingUrl";

describe("the QR target", () => {
  it("points at the website's /pair page with the code and kiosk", () => {
    expect(pairingUrl("https://site.example", "", 1, "abc")).toBe(
      "https://site.example/pair?token=abc&kiosk=1",
    );
  });

  it("falls back to the download URL's origin when WEBSITE_URL is unset", () => {
    // An un-migrated host must still produce a working link rather than a
    // blank QR nobody can act on.
    expect(pairingUrl("", "https://site.example/download", 2, "xyz")).toBe(
      "https://site.example/pair?token=xyz&kiosk=2",
    );
  });

  it("tolerates trailing slashes rather than emitting a double slash", () => {
    expect(pairingUrl("https://site.example/", "", 1, "abc")).toBe(
      "https://site.example/pair?token=abc&kiosk=1",
    );
    expect(pairingUrl("", "https://site.example/download/", 1, "abc")).toBe(
      "https://site.example/pair?token=abc&kiosk=1",
    );
  });

  it("is https, never a custom scheme a phone without the app cannot open", () => {
    expect(pairingUrl("https://site.example", "", 1, "abc")).toMatch(/^https:\/\//);
  });

  it("escapes the code rather than building a malformed URL", () => {
    expect(pairingUrl("https://site.example", "", 1, "a b&c=d")).toBe(
      "https://site.example/pair?token=a+b%26c%3Dd&kiosk=1",
    );
  });

  it("returns empty when nothing is configured, so callers can omit the QR", () => {
    expect(pairingUrl("", "", 1, "abc")).toBe("");
  });
});
