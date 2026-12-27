const fs = require('node:fs');
const path = require('node:path');
const { getPageData, renderPage, apiJson } = require('../server/pageData');
const {createCatalogRead} = require('../server/catalogRead');
// Classify the incoming document request without forwarding the UA or any IDs.
const documentHint = (headers = {}) => {
  const agent = typeof headers['user-agent'] === 'string' ? headers['user-agent'].slice(0,512) : '';
  if (/(?:bot\b|crawl|spider|slurp|facebookexternalhit|HeadlessChrome|preview)/i.test(agent)) return 'crawler';
  if (headers['sec-fetch-mode'] === 'navigate' || /Mozilla\//.test(agent)) return 'browser';
  return 'other';
};
const generated = path.join(process.cwd(), 'server/generated');
// Generated assets are immutable for the lifetime of this deployment.
const assetCache = new Map();
function generatedAsset(name, parse = (text) => text) {
  if (!assetCache.has(name)) {
    assetCache.set(name, parse(fs.readFileSync(path.join(generated, name), 'utf8')));
  }
  return assetCache.get(name);
}

function createPageHandler({catalogRead = createCatalogRead()} = {}) {
return async (req, res) => {
  const shell = generatedAsset('shell.html');
  const params = new URL(req.url,'https://reelbot.movie').searchParams;
  const pagePath = String(req.query.path || '/');
  let usedStale = false;
  let originNoStore = false;
  const hint = documentHint(req.headers);
  let attemptedCatalogRead = false;
  const fetcher = async (url, options) => {
    if (url.endsWith('?view=metadata')) {
      const phase = attemptedCatalogRead ? 'retry' : 'first';
      attemptedCatalogRead = true;
      options = {...options, headers:{...options?.headers, 'X-ReelBot-Catalog-Ingress': `document-${hint}-${phase}`}};
    }
    const response = await fetch(url, options);
    if (response.ok && response.headers.get('x-reelbot-catalog-cache') === 'STALE') usedStale = true;
    if (response.ok && /(?:^|,|\s)no-store(?:$|,|\s)/i.test(response.headers.get('cache-control') || '')) originNoStore = true;
    return response;
  };
  try {
    const data = await getPageData(pagePath,params,{
      loadCollections: () => generatedAsset('collections.json', JSON.parse),
      loadCollectionMovies: () => generatedAsset('movies.json', JSON.parse),
      loadMovieId: (slug) => {
        const ids = generatedAsset('movie-ids.json', JSON.parse);
        return Object.hasOwn(ids, slug) ? ids[slug] : undefined;
      },
      fetcher,
      readPublicCatalog: async endpoint => {
        const entry = await catalogRead(endpoint, async () => {
          const body = await apiJson(endpoint, fetcher);
          return {body,stale:usedStale,noStore:originNoStore};
        });
        usedStale ||= entry.stale;
        return entry.body;
      },
    });
    if (data.redirect) { res.setHeader('Location',data.redirect); res.setHeader('Cache-Control',usedStale ? 'no-store' : 'public, max-age=300'); return res.status(308).end(); }
    res.setHeader('Content-Type','text/html; charset=utf-8');
    const pageTTL = usedStale ? 60 : (data.cacheMaxAgeSeconds ?? (data.status === 404 ? 300 : /^\/movies\//.test(data.path) ? 21600 : 3600));
    if (data.catalogFallback) res.setHeader('Retry-After', data.retryAfter);
    res.setHeader('Cache-Control',data.catalogFallback ? 'no-store' : data.privatePage ? 'private, no-store' : `public, max-age=0, s-maxage=${pageTTL}, stale-while-revalidate=${usedStale ? 0 : (data.cacheStaleSeconds ?? 86400)}`);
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
}
module.exports = createPageHandler();
module.exports.createPageHandler = createPageHandler;
