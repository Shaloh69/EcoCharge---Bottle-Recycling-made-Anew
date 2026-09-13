import { describe, expect, it } from "vitest";

import { EventChannel } from "./sseService";

const noClose = () => {};

describe("EventChannel — long-poll replacement for SSE over quick tunnels", () => {
  it("asks for a snapshot on the first poll", () => {
    const ch = new EventChannel();
    ch.push({ type: "ports" });
    expect(ch.collect(-1)).toEqual({ seq: 1, events: [], reset: true });
  });

  it("returns only the events after the client's sequence number", () => {
    const ch = new EventChannel();
    ch.push({ n: 1 });
    ch.push({ n: 2 });
    ch.push({ n: 3 });
    expect(ch.collect(1)).toEqual({ seq: 3, events: [{ n: 2 }, { n: 3 }], reset: false });
    expect(ch.collect(3)).toEqual({ seq: 3, events: [], reset: false });
  });

  it("detects an API restart: the client is ahead of the server", () => {
    const ch = new EventChannel(); // fresh process, seq 0
    ch.push({ n: 1 });
    expect(ch.collect(5000).reset).toBe(true);
  });

  it("detects a client that fell behind the buffer", () => {
    const ch = new EventChannel();
    for (let i = 0; i < 150; i++) ch.push({ n: i }); // buffer keeps the last 100
    expect(ch.collect(10).reset).toBe(true);
    expect(ch.collect(60).reset).toBe(false);
  });

  it("holds an empty poll open and releases it the moment an event arrives", async () => {
    const ch = new EventChannel();
    ch.push({ n: 1 });
    const started = Date.now();
    const pending = ch.wait(1, noClose, 5_000);
    setTimeout(() => ch.push({ type: "bottleInBin", confirmed: true }), 30);
    const r = await pending;
    expect(r.events).toEqual([{ type: "bottleInBin", confirmed: true }]);
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it("returns empty after the hold time when nothing happens", async () => {
    const ch = new EventChannel();
    ch.push({ n: 1 });
    const r = await ch.wait(1, noClose, 40);
    expect(r).toEqual({ seq: 1, events: [], reset: false });
  });

  it("answers immediately when events are already waiting", async () => {
    const ch = new EventChannel();
    ch.push({ n: 1 });
    ch.push({ n: 2 });
    const r = await ch.wait(1, noClose, 5_000);
    expect(r.events).toEqual([{ n: 2 }]);
  });

  it("drops a waiter whose client disconnected, so it is never resolved into a dead socket", async () => {
    const ch = new EventChannel();
    ch.push({ n: 1 });
    let cleanup: () => void = () => {};
    let resolved = false;
    void ch.wait(1, (fn) => (cleanup = fn), 5_000).then(() => (resolved = true));
    cleanup(); // client went away
    ch.push({ n: 2 });
    await new Promise((r) => setTimeout(r, 20));
    expect(resolved).toBe(false);
  });

  it("records poll activity so broadcasts can tell whether anyone is listening", () => {
    const ch = new EventChannel();
    expect(ch.lastPollAt).toBe(0);
    void ch.wait(-1, noClose, 10);
    expect(ch.lastPollAt).toBeGreaterThan(0);
  });
});
