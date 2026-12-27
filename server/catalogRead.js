// Coalesce public metadata reads before they reach Render. No HTML, private
// share data, negative responses or throttling responses are retained.
const PUBLIC_META = /^\/(movies|people|person)\/(?:resolve\/([a-z0-9-]{1,180})|([1-9]\d{0,14}))\?view=metadata$/;
function createCatalogRead({now=Date.now, ttl=30_000, limit=96, maxChars=48_000}={}) {
  const inFlight = new Map();
  const ready = new Map();
  return async function read(endpoint, load) {
    const match = PUBLIC_META.exec(endpoint);
    if (!match) return load();
    const hit = ready.get(endpoint);
    if (hit && hit.until > now()) return hit.value;
    if (hit) ready.delete(endpoint);
    if (inFlight.has(endpoint)) return inFlight.get(endpoint);
    if (inFlight.size >= limit) return load();
    const pending = Promise.resolve().then(load).then(value => {
      const body = value?.body;
      const exact = Number.isSafeInteger(body?.id) && body.id > 0 && /^[a-z0-9][a-z0-9-]*$/.test(body.canonical_slug || '') &&
        (match[3] ? body.id === Number(match[3]) : body.canonical_slug === match[2]);
      if (!value?.stale && !value?.noStore && exact && JSON.stringify(body).length <= maxChars) {
        ready.set(endpoint,{value,until:now()+ttl});
        while (ready.size > limit) ready.delete(ready.keys().next().value);
      }
      return value;
    }).finally(()=>inFlight.delete(endpoint));
    inFlight.set(endpoint,pending);
    return pending;
  };
}
module.exports={createCatalogRead};
