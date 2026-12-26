const fs = require('node:fs');
const path = require('node:path');
const { getPageData, renderPage } = require('../server/pageData');
const generated = path.join(process.cwd(), 'server/generated');
// Generated assets are immutable for the lifetime of this deployment.
const assetCache = new Map();
function generatedAsset(name, parse = (text) => text) {
  if (!assetCache.has(name)) {
    assetCache.set(name, parse(fs.readFileSync(path.join(generated, name), 'utf8')));
  }
  return assetCache.get(name);
}

module.exports = async (req, res) => {
  const shell = generatedAsset('shell.html');
  const params = new URL(req.url,'https://reelbot.movie').searchParams;
  const pagePath = String(req.query.path || '/');
  let usedStale = false;
  const fetcher = async (...args) => { const response = await fetch(...args); if (response.ok && response.headers.get('x-reelbot-catalog-cache') === 'STALE') usedStale = true; return response; };
  try {
    const data = await getPageData(pagePath,params,{
      loadCollections: () => generatedAsset('collections.json', JSON.parse),
      loadCollectionMovies: () => generatedAsset('movies.json', JSON.parse),
      loadMovieId: (slug) => {
        const ids = generatedAsset('movie-ids.json', JSON.parse);
        return Object.hasOwn(ids, slug) ? ids[slug] : undefined;
      },
      fetcher,
    });
    if (data.redirect) { res.setHeader('Location',data.redirect); res.setHeader('Cache-Control',usedStale ? 'no-store' : 'public, max-age=300'); return res.status(308).end(); }
    res.setHeader('Content-Type','text/html; charset=utf-8');
    const pageTTL = usedStale ? 60 : (data.cacheMaxAgeSeconds ?? (data.status === 404 ? 300 : /^\/movies\//.test(data.path) ? 21600 : 3600));
    res.setHeader('Cache-Control',data.privatePage ? 'private, no-store' : `public, max-age=0, s-maxage=${pageTTL}, stale-while-revalidate=${usedStale ? 0 : (data.cacheStaleSeconds ?? 86400)}`);
    if (data.robots?.startsWith('noindex')) res.setHeader('X-Robots-Tag','noindex, follow');
    return res.status(data.status || 200).send(renderPage(shell,data));
  } catch (error) {
    res.setHeader('Content-Type','text/html; charset=utf-8');
    res.setHeader('Cache-Control','no-store');
    const retryAfter = error.retryAfter || '60';
    res.setHeader('Retry-After',retryAfter);
    const retrySeconds = Number(retryAfter);
    const personBackoff = error.status === 429 && /^\/(?:person\/[1-9]\d*|people\/[a-z0-9-]+)$/.test(pagePath)
      && Number.isInteger(retrySeconds) && retrySeconds >= 0 && retrySeconds <= 86400
      ? { path: pagePath, retrySeconds } : null;
    return res.status(error.status === 429 ? 429 : 503).send(renderPage(shell,{path:pagePath,personBackoff,title:'Temporarily unavailable | ReelBot',heading:/^\/(?:person|people)\//.test(pagePath) ? 'Filmography is taking a moment' : 'Movie details are taking a moment',description:'Please try again shortly.',robots:'noindex,follow'}));
  }
};
