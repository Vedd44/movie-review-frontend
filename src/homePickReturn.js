// A single in-memory history bookmark, scoped to this tab, route entry and
// account. No prompt, filmography, shared URL or new persistent storage.
let bookmark = null;

export function isPlainPickLinkClick(event) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

export function rememberHomePickReturn({ entryKey, identity, primaryId, href, linkIndex, viewportTop }) {
  if (!entryKey || !identity || !Number(primaryId) || !/^\/movies\/[a-z0-9%/-]+$/i.test(href) || !Number.isFinite(viewportTop)) return;
  bookmark = { entryKey, identity, primaryId: Number(primaryId), href, linkIndex, viewportTop };
}

export function getHomePickReturn(entryKey, identity, primaryId) {
  return bookmark?.entryKey === entryKey && bookmark.identity === identity &&
    bookmark.primaryId === Number(primaryId) ? bookmark : null;
}

export function canGoBackToHomePick(locationState, identity) {
  return Boolean(bookmark && locationState?.source === "reelbot_pick" &&
    bookmark.entryKey === locationState.homePickEntryKey && bookmark.identity === identity);
}

export function consumeHomePickReturn(entryKey) {
  if (bookmark?.entryKey === entryKey) bookmark = null;
}
