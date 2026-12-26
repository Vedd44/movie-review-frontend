// The public page already includes movie facts for this exact URL. Use only
// those facts, never another title or an inferred watch offer.
const moviePath = /^\/movies\/(?:[1-9]\d*\/)?[a-zA-Z0-9%-]+\/?$/;
const normalize = (path) => path.replace(/\/$/, "");
const clean = (value) => typeof value === "string" ? value.trim() : "";

export function readMoviePageSnapshot(doc, origin, path) {
  if (!moviePath.test(path)) return null;
  for (const tag of doc.querySelectorAll('script[type="application/ld+json"][data-reelbot-schema]')) {
    try {
      const data = JSON.parse(tag.textContent);
      if (data?.["@type"] !== "Movie" || !clean(data.name)) continue;
      const url = new URL(data.url);
      if (url.origin !== origin || normalize(url.pathname) !== normalize(path) || url.search || url.hash) continue;
      const [, hours, minutes] = clean(data.duration).match(/^PT(?:(\d+)H)?(?:(\d+)M)?$/) || [];
      const runtime = Number(hours || 0) * 60 + Number(minutes || 0);
      const movieId = data.identifier?.["@type"] === "PropertyValue" && data.identifier?.propertyID === "TMDB" &&
        Number.isSafeInteger(data.identifier.value) && data.identifier.value > 0 ? data.identifier.value : null;
      const routeId = normalize(path).match(/^\/movies\/([1-9]\d*)(?:\/|$)/)?.[1];
      if (routeId && Number(routeId) !== movieId) continue;
      return {
        ...(movieId ? { movieId } : {}),
        title: clean(data.name),
        description: clean(data.description),
        facts: [clean(data.datePublished).match(/^\d{4}/)?.[0], runtime ? `${runtime} min` : "", clean(data.contentRating), ...(Array.isArray(data.genre) ? data.genre.map(clean) : [])].filter(Boolean),
        director: clean(data.director?.name),
        cast: (Array.isArray(data.actor) ? data.actor : []).map((person) => clean(person?.name)).filter(Boolean).slice(0, 5),
      };
    } catch (_) {
      // Ignore malformed or unrelated structured data.
    }
  }
  return null;
}

const initialPath = typeof window === "undefined" ? "" : window.location.pathname;
const initialOrigin = typeof window === "undefined" ? "" : window.location.origin;
const initialSnapshot = initialPath ? readMoviePageSnapshot(document, initialOrigin, initialPath) : null;

export function getInitialMoviePageSnapshot(path) {
  return normalize(path) === normalize(initialPath) ? initialSnapshot : null;
}

export async function fetchMoviePageSnapshot(path, signal) {
  if (!moviePath.test(path) || signal?.aborted) return null;
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, 3000);
  try {
    const res = await fetch(path, { credentials: "omit", redirect: "error", signal: controller.signal });
    if (!res.ok || !(res.headers.get("content-type") || "").includes("text/html")) return null;
    const html = await res.text();
    if (controller.signal.aborted) return null;
    const template = document.createElement("template");
    template.innerHTML = html;
    return readMoviePageSnapshot(template.content, initialOrigin, path);
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
