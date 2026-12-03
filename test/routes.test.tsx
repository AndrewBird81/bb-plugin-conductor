// @vitest-environment jsdom
import { renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { useEffect } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { PANEL_PATH, parseRoute, useGo } from "../app/hooks";

/**
 * What bb does between `toPluginPanel(path, { subPath })` and the panel's
 * `subPath` prop: split on `/`, drop empty segments and percent-encode each
 * one into the URL; the panel then gets the remainder still encoded.
 */
const throughBb = (subPath: string) =>
  subPath
    .split("/")
    .filter((s) => s.length > 0)
    .map((s) => encodeURIComponent(s))
    .join("/");

const KEYS = ["ABC-12", "sous#88", "owner/repo#7", "50% done", "a%2341", "with space", "~tilde?&=+"];

let cleanup: (() => void) | undefined;
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
});

/** The subPaths useGo hands bb for a ticket and its plan. */
function goSubPaths(key: string): { ticket: string; plan: string; planRound: string } {
  const Probe = () => {
    const go = useGo();
    useEffect(() => {
      go.ticket(2, key);
      go.plan(2, key);
      go.plan(2, key, 3);
    }, []);
    return null;
  };
  const slot = renderSlot({ component: Probe }, {}, {});
  cleanup = () => slot.lifecycle.unmount();
  const calls = slot.inspection.navigateCalls.filter((c) => c.method === "toPluginPanel");
  expect(calls.map((c) => (c as { path: string }).path)).toEqual([PANEL_PATH, PANEL_PATH, PANEL_PATH]);
  const [ticket, plan, planRound] = calls.map((c) => (c as { options: { subPath: string } }).options.subPath);
  return { ticket: ticket!, plan: plan!, planRound: planRound! };
}

describe("routes", () => {
  it.each(KEYS)("round-trips the ticket key %s through bb", (key) => {
    const sent = goSubPaths(key);
    expect(parseRoute(throughBb(sent.ticket))).toEqual({ kind: "ticket", boardId: 2, key });
    expect(parseRoute(throughBb(sent.plan))).toEqual({ kind: "plan", boardId: 2, key, round: null });
    expect(parseRoute(throughBb(sent.planRound))).toEqual({ kind: "plan", boardId: 2, key, round: 3 });
  });

  it("keeps a key with a slash in one segment", () => {
    expect(goSubPaths("owner/repo#7").plan).toBe("2/owner%2Frepo%237/plan");
  });

  it("reads a GitHub key the way bb delivers it", () => {
    expect(parseRoute("2/sous%252388/plan")).toEqual({ kind: "plan", boardId: 2, key: "sous#88", round: null });
    expect(parseRoute("2/sous%252388")).toEqual({ kind: "ticket", boardId: 2, key: "sous#88" });
  });

  it("reads a key bb did not encode", () => {
    expect(parseRoute("2/sous%2388/plan/1")).toEqual({ kind: "plan", boardId: 2, key: "sous#88", round: 1 });
    expect(parseRoute("1/ABC-101/plan/1")).toEqual({ kind: "plan", boardId: 1, key: "ABC-101", round: 1 });
  });

  it("keeps a malformed escape instead of throwing", () => {
    expect(parseRoute("2/100%")).toEqual({ kind: "ticket", boardId: 2, key: "100%" });
  });

  it("parses the other routes", () => {
    expect(parseRoute("")).toEqual({ kind: "home" });
    expect(parseRoute("new")).toEqual({ kind: "start" });
    expect(parseRoute("2")).toEqual({ kind: "board", boardId: 2 });
    expect(parseRoute("2/settings")).toEqual({ kind: "settings", boardId: 2 });
    expect(parseRoute("2/done")).toEqual({ kind: "done", boardId: 2 });
  });
});
