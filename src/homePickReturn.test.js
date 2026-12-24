import { canGoBackToHomePick, consumeHomePickReturn, getHomePickReturn, isPlainPickLinkClick, rememberHomePickReturn } from "./homePickReturn";

test("restores only the original history entry, active film and account", () => {
  const sample = { entryKey: "home-7", identity: "guest", primaryId: 2163, href: "/movies/breakdown-1997", linkIndex: 1, viewportTop: 406 };
  rememberHomePickReturn(sample);
  expect(getHomePickReturn("home-7", "guest", 2163)).toEqual(sample);
  expect(getHomePickReturn("home-8", "guest", 2163)).toBeNull();
  expect(getHomePickReturn("home-7", "different-user", 2163)).toBeNull();
  expect(getHomePickReturn("home-7", "guest", 1580)).toBeNull();
  const state = { source: "reelbot_pick", homePickEntryKey: "home-7" };
  expect(canGoBackToHomePick(state, "guest")).toBe(true);
  expect(canGoBackToHomePick(state, "another")).toBe(false);
  expect(canGoBackToHomePick({...state, source:"search"}, "guest")).toBe(false);
  consumeHomePickReturn("home-7");
  expect(canGoBackToHomePick(state, "guest")).toBe(false);
});

test("does not capture modified or middle clicks", () => {
  expect(isPlainPickLinkClick({button:0})).toBe(true);
  expect(isPlainPickLinkClick({button:1})).toBe(false);
  for (const modifier of ["metaKey","ctrlKey","shiftKey","altKey"]) {
    expect(isPlainPickLinkClick({button:0,[modifier]:true})).toBe(false);
  }
});
