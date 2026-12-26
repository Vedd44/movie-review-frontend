const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const handler = require('../api/page');
const {sharedPickQuery} = require('../src/sharedPick');
const movie = {id:157336, title:'Interstellar', canonical_slug:'interstellar-2014', release_year:2014, description:'A journey through space'};
test('stale metadata shortens public HTML caching without weakening private and error semantics', async t => {
    const read = fs.readFileSync, originalFetch = global.fetch;
    t.after(() => { fs.readFileSync = read; global.fetch = originalFetch; });
    const reads = [];
    const requests = [];
    fs.readFileSync = (file, ...args) => {
        const name = String(file);
        if (name.endsWith('/shell.html')) { reads.push('shell'); return '<html><head></head><body><div id="root"></div></body></html>'; }
        if (name.endsWith('/collections.json')) {
            reads.push('collections');
            return JSON.stringify([{slug:'fixture-list',title:'Fixture List',description:'A fixture collection.',movies:['interstellar-2014']}]);
        }
        if (name.endsWith('/movies.json')) { reads.push('movies'); return JSON.stringify({'interstellar-2014':movie}); }
        if (name.endsWith('/movie-ids.json')) { reads.push('ids'); return JSON.stringify({'interstellar-2014':movie.id}); }
        return read.call(fs, file, ...args);
    };
    const invoke = async (route, cache, status = 200, query = '') => { global.fetch = async endpoint => { requests.push(new URL(endpoint).pathname + new URL(endpoint).search); return new Response(JSON.stringify(movie), {status, headers:{'x-reelbot-catalog-cache':cache, 'retry-after':'1'}}); }; const res = {headers:{}, setHeader(k,v){this.headers[k.toLowerCase()]=v;}, status(n){this.statusCode=n;return this;}, send(b){this.body=b;return this;}, end(){return this;}}; await handler({url:route+query, query:{path:route}}, res); return res; };
    const fresh = await invoke('/movies/interstellar-2014', 'HIT');
    assert.equal(fresh.statusCode, 200);
    assert.equal(fresh.headers['cache-control'], 'public, max-age=0, s-maxage=21600, stale-while-revalidate=86400');
    const stale = await invoke('/movies/interstellar-2014', 'STALE');
    assert.equal(stale.statusCode, 200);
    assert.match(stale.body, /Interstellar/);
    assert.equal(stale.headers['cache-control'], 'public, max-age=0, s-maxage=60, stale-while-revalidate=0');
    const privatePage = await invoke('/movies/interstellar-2014', 'STALE', 200, '?' + sharedPickQuery(movie, 'Good', 'Brief'));
    assert.equal(privatePage.headers['cache-control'], 'private, no-store');
    const redirect = await invoke('/movies/157336', 'STALE');
    assert.equal(redirect.statusCode, 308);
    assert.equal(redirect.headers['cache-control'], 'no-store');
    const freshRedirect = await invoke('/movies/157336', 'HIT');
    assert.equal(freshRedirect.headers['cache-control'], 'public, max-age=300');
    const failed = await invoke('/movies/interstellar-2014', 'STALE', 503);
    assert.equal(failed.statusCode, 503);
    assert.equal(failed.headers['cache-control'], 'no-store');
    assert.deepEqual(reads, ['shell','ids'], 'movie and private pages use the small cached ID map, not either collection asset');
    assert.equal(requests[0], '/movies/157336?view=metadata');
    assert.ok(requests.every(url => url === '/movies/157336?view=metadata'), 'curated movie uses exact ID; no title resolving');
    const library = await invoke('/collections', 'HIT');
    assert.match(library.body, /Fixture List/);
    await invoke('/collections/not-found', 'HIT');
    assert.deepEqual(reads, ['shell','ids','collections'], 'only a known collection detail needs film data');
    const collection = await invoke('/collections/fixture-list', 'HIT');
    assert.match(collection.body, /Interstellar/);
    await invoke('/collections/fixture-list', 'HIT');
    assert.deepEqual(reads, ['shell','ids','collections','movies'], 'warm requests reuse the immutable asset');

});