const test = require('node:test');
const assert = require('node:assert/strict');
const {getPageData,renderPage} = require('./pageData');
test('legal pages are public full-text documents without auth or backend requests', async () => {
  for (const path of ['/privacy', '/terms']) {
    const data = await getPageData(path, new URLSearchParams(), {fetcher: () => { throw new Error('Legal pages must not depend on the backend'); }});
    assert.equal(data.path, path);
    assert.ok(!data.privatePage);
    const html = renderPage('<html><head></head><body><div id="root"></div></body></html>', data);
    assert.match(html, /Updated [A-Za-z]+ \d{1,2}, \d{4}/);
    assert.match(html, /<section><h2>/);
    assert.match(html, /Feedback/);
    assert.match(html, new RegExp(`rel="canonical" href="https://reelbot.movie${path}"`));
    assert.ok(!html.includes('noindex'));
  }
});
test('homepage includes public policy links before JavaScript runs', async () => {
  const data = await getPageData('/', new URLSearchParams(), {fetcher: async () => response({results: []})});
  const html = renderPage('<html><head></head><body><div id="root"></div></body></html>', data);
  assert.match(html, /href="\/privacy">Privacy Policy/);
  assert.match(html, /href="\/terms">Terms of Service/);
});
const movie = {id:157336,title:'Interstellar',canonical_slug:'interstellar-2014',release_year:2014,release_date:'2014-11-05',runtime:169,description:'A journey through space.',genre_names:['Science Fiction'],director:'Christopher Nolan'};
const response = (value,status=200)=>({ok:status===200,status,json:async()=>value});
const context = {fetcher:async()=>response(movie)};
test('numeric movie aliases permanently redirect to the canonical slug',async()=>{
  for(const route of ['/movie/157336','/movies/157336','/movies/157336/interstellar']) assert.equal((await getPageData(route,new URLSearchParams(),context)).redirect,'/movies/interstellar-2014');
});
test('movie HTML has unique canonical, social metadata, useful content and schema',async()=>{
  const data=await getPageData('/movies/interstellar-2014',new URLSearchParams(),context);
  const html=renderPage('<html><head><title>Home</title><link rel="canonical" href="https://reelbot.movie/"><meta property="og:title" content="Home"></head><body><div id="root"><section>Home</section></div></body></html>',data);
  assert.match(html, /Interstellar \(2014\)/);assert.match(html, /PT169M/);assert.match(html, /A journey through space/);
  assert.equal((html.match(/rel="canonical"/g)||[]).length,1);assert.equal((html.match(/property="og:title"/g)||[]).length,1);
  assert.match(html, /href="https:\/\/reelbot.movie\/movies\/interstellar-2014"/);
});
test('404 and upstream failures cannot become an indexable homepage',async()=>{
  assert.equal((await getPageData('/unknown')).status,404);
  assert.equal((await getPageData('/collections/missing')).status,404);
  assert.equal((await getPageData('/movies/missing',new URLSearchParams(),{fetcher:async()=>response({},404)})).status,404);
  await assert.rejects(()=>getPageData('/movies/interstellar-2014',new URLSearchParams(),{fetcher:async()=>response({},503)}));
});
test('all collections and their films are crawlable, including beyond the first twelve',async()=>{
  const collections=Array.from({length:20},(_,i)=>({slug:`collection-${i}`,title:`Collection ${i}`,description:'Description',movies:['interstellar-2014']}));
  const index=await getPageData('/collections',new URLSearchParams(),{collections});
  assert.match(index.content,/\/collections\/collection-19/);
  const page=await getPageData('/collections/collection-19',new URLSearchParams(),{collections,movies:{'interstellar-2014':movie}});
  assert.match(page.content,/\/movies\/interstellar-2014/);
});
test('private, search and filtered pages are noindex while paginated browse is self canonical',async()=>{
  for(const path of ['/search','/account','/my-movies','/reset-password','/admin']) assert.equal((await getPageData(path)).robots,'noindex,follow');
  const feed={fetcher:async()=>response({results:[],total_pages:3})};
  assert.equal((await getPageData('/browse',new URLSearchParams('page=2'),feed)).path,'/browse?page=2');
  assert.equal((await getPageData('/browse',new URLSearchParams('genre=28'),feed)).robots,'noindex,follow');
});
test('untrusted movie strings cannot inject HTML or close JSON-LD scripts',()=>{
  const html=renderPage('<html><head></head><body><div id="root"></div></body></html>',{path:'/',title:'<script>x</script>',heading:'<img src=x>',description:'"quoted"',schema:[{name:'</script><script>bad</script>'}]});
  assert.ok(!html.includes('<script>bad'));assert.match(html,/&lt;img/);assert.match(html,/\\u003c\/script>/);
});
test('home and how-it-works expose the same product explanation before hydration',async()=>{
  const copy=require('../src/productCopy');
  let calls=0;
  const home=await getPageData('/',new URLSearchParams(),{fetcher:async()=>{calls++;return response({results:[]});}});
  assert.equal(home.title,copy.title);assert.equal(home.description,copy.description);
  assert.match(home.content,/Get a movie recommendation/);assert.equal(calls,1);
  assert.deepEqual(home.schema.map(s=>s['@type']),['Organization','WebSite','WebApplication']);
  const how=await getPageData('/how-reelbot-works',new URLSearchParams(),{fetcher:()=>{throw new Error('Must not fetch');}});
  assert.match(how.content,/Is ReelBot an AI movie picker/);assert.match(how.content,/Your current request comes first/);
  assert.ok(!how.content.includes('remember'));
});
test('shared choice URLs are not indexed and do not cause recommendation or detail requests on server',async()=>{
  const page=await getPageData('/movie-night',new URLSearchParams('movies=1,2,3&choice=2'),{fetcher:()=>{throw new Error('Must not fetch');}});
  assert.equal(page.robots,'noindex,follow');
});
test('HTML uses slim metadata with cast links and upstream retry semantics',async()=>{
let endpoint;const data=await getPageData('/movies/interstellar-2014',new URLSearchParams(),{fetcher:async url=>{endpoint=url;return response({...movie,top_cast_credits:[{name:'Matthew McConaughey',canonical_path:'/person/10297'}]});}});assert.match(endpoint,/view=metadata$/);assert.match(data.content,/href="\/person\/10297"/);
await assert.rejects(()=>getPageData('/movies/interstellar-2014',new URLSearchParams(),{fetcher:async()=>({ok:false,status:429,headers:{get:()=> '6'}})}),error=>error.status===429&&error.retryAfter==='6');
});

test('person page documents use the metadata budget while preserving filmography',async()=>{
 let endpoint;
 const data=await getPageData('/people/christopher-nolan',new URLSearchParams(),{fetcher:async url=>{endpoint=url;return response({id:525,name:'Christopher Nolan',canonical_slug:'christopher-nolan',biography:'Director',movie_credits:[{id:272,title:'Batman Begins',canonical_slug:'batman-begins-2005'}]});}});
 assert.match(endpoint,/\/people\/resolve\/christopher-nolan\?view=metadata$/);
 assert.match(data.content,/Batman Begins/);assert.equal(data.robots,undefined);
});

test('public title templates stay compact for long movies, people and collections',async()=>{
 const {movieTitle,personTitle,collectionTitle}=require('../src/seoTitles');
 const manifest=require('../src/generatedCollectionMovies.json');
 for(const m of Object.values(manifest)) assert.ok(movieTitle(m.title,m.release_year || m.release_date?.slice(0,4)).length<=60,m.title);
 for(const c of require('./collections').readCollections()) assert.ok(collectionTitle(c.title).length<=60,c.title);
 assert.ok(personTitle('An Extremely Long Person Name That Exceeds The Normal Search Title Space').length<=60);
 const longMovie={...movie,title:'The Assassination of Jesse James by the Coward Robert Ford',canonical_slug:'long-film-2007',release_year:2007};
 const data=await getPageData('/movies/long-film-2007',new URLSearchParams(),{fetcher:async()=>response(longMovie)});
 assert.equal(data.title,movieTitle(longMovie.title,2007));assert.equal(data.heading,longMovie.title);assert.ok(data.title.length<=60);
});

test('known collection slugs use verified IDs instead of repeating title search',async()=>{
 const catalog=require('../src/generatedCollectionMovies.json');let requested;
 const film=catalog['dial-code-santa-claus-1990'];
 const page=await getPageData('/movies/dial-code-santa-claus-1990',new URLSearchParams(),{movies:catalog,fetcher:async url=>{requested=url;return response(film);}});
 assert.match(requested,/\/movies\/46959\?view=metadata$/);assert.equal(page.heading,'Dial Code Santa Claus');
});


test('short metadata throttling retries within one deadline without delaying successful reads',async()=>{
 let calls=0;const signals=[];
 const page=await getPageData('/movies/interstellar-2014',new URLSearchParams(),{fetcher:async(url,options)=>{
  calls++;signals.push(options.signal);
  return calls===1 ? {status:429,ok:false,headers:{get:()=> '0'}} : response(movie);
 }});
 assert.equal(page.heading,'Interstellar');assert.equal(calls,2);assert.equal(signals[0],signals[1]);
 calls=0;await getPageData('/movies/interstellar-2014',new URLSearchParams(),{fetcher:async()=>{calls++;return response(movie);}});assert.equal(calls,1);
});
test('persistent or long metadata throttling remains bounded and preserves retry status',async()=>{
 for(const [retryAfter,expectedCalls] of [['0',3],['60',1]]){
  let calls=0;
  await assert.rejects(getPageData('/people/fixture',new URLSearchParams(),{fetcher:async()=>{
   calls++;return {status:429,ok:false,headers:{get:()=>retryAfter}};
  }}),error=>error.status===429 && error.retryAfter===retryAfter);
  assert.equal(calls,expectedCalls);
 }
});

test('homepage editorial links and cache expiration match the client campaign', async () => {
  const collections = require('./collections').readCollections();
  const { getFeaturedCollections, OCTOBER_START, OCTOBER_END, CHRISTMAS_START, CHRISTMAS_END } = require('../src/featuredCollections');
  const fetcher = async () => ({ ok: true, json: async () => ({results:[]}) });
  for (const now of [OCTOBER_START - 1, OCTOBER_START, OCTOBER_END - 500, OCTOBER_END, CHRISTMAS_START - 500, CHRISTMAS_START, CHRISTMAS_END - 500, CHRISTMAS_END]) {
    const data = await getPageData('/', new URLSearchParams(), { collections, fetcher, now });
    const featured = getFeaturedCollections(collections, now);
    assert.ok(data.content.includes(featured.heading));
    for (const c of featured.collections) assert.ok(data.content.includes(`/collections/${c.slug}`));
    const orderedLinks = [...data.content.matchAll(/href="\/collections\/([^"/]+)"/g)].map(match=>match[1]);
    assert.deepEqual(orderedLinks,featured.collections.map(c=>c.slug));
    assert.equal((data.content.match(/<li>/g) || []).length, 3);
    if ([OCTOBER_END - 500, OCTOBER_START - 1, CHRISTMAS_START - 500, CHRISTMAS_END - 500].includes(now)) assert.equal(data.cacheMaxAgeSeconds, 0);
    if (now < OCTOBER_END && now >= OCTOBER_START) assert.ok(data.cacheMaxAgeSeconds + data.cacheStaleSeconds <= Math.floor((OCTOBER_END - now) / 1000));
    if (now === OCTOBER_END) assert.ok(!data.content.includes('/collections/best-halloween-movies'));
  }
});

test('homepage Christmas cache cannot outlive either boundary and static fallbacks stay evergreen', async () => {
  const collections = require('./collections').readCollections();
  const fetcher = async () => ({ ok: true, json: async () => ({ results: [] }) });
  const page = (now, featuredMode) => getPageData('/', new URLSearchParams(), { collections, fetcher, now, featuredMode });
  for (const timestamp of ['2026-11-21T02:00:00Z', '2027-01-01T02:00:00Z']) {
    const data = await page(Date.parse(timestamp));
    assert.equal(data.cacheMaxAgeSeconds + data.cacheStaleSeconds, 3 * 60 * 60);
  }
  const activeNow = await page(Date.parse('2026-11-22T01:24:00Z'));
  const dec = await page(Date.parse('2026-12-16T17:00:00Z'));
  const jan = await page(Date.parse('2027-01-01T05:00:00Z'));
  const fallback = await page(Date.parse('2026-12-16T17:00:00Z'), 'evergreen');
  assert.equal(activeNow.content, dec.content);
  assert.match(dec.content, /Christmas movie night/);
  assert.doesNotMatch(dec.content, /christmas-horror-movies/);
  assert.doesNotMatch(jan.content, /Christmas movie night/);
  assert.equal(fallback.content, jan.content);
});

test('only exact canonical public Movie HTML emits the verified TMDB numeric identifier',async()=>{
  const config={fetcher:async()=>response(movie)};
  const data=await getPageData('/movies/interstellar-2014',new URLSearchParams(),config);
  assert.deepEqual(data.schema.find(item=>item['@type']==='Movie').identifier,{'@type':'PropertyValue',propertyID:'TMDB',value:157336});
  const redirected=await getPageData('/movies/157336',new URLSearchParams(),config);
  assert.deepEqual(redirected,{redirect:'/movies/interstellar-2014'});
  const params=new URLSearchParams({pick:JSON.stringify({v:1,id:157336,why:'Private fixture'})});
  const shared=await getPageData('/movies/interstellar-2014',params,config);
  assert.equal(shared.privatePage,true);
  assert.equal(shared.schema,undefined);
});

test('person document carries only its public filmography and escapes JSON script delimiters', async () => {
 const path='/people/thomas-kail';
 const bio='Public $, $& and </script><span>bio</span>';
 const profile={id:7,name:'Thomas Kail',biography:bio,canonical_slug:'thomas-kail',internal:'private',movie_credits:[{id:8,title:'Hamilton',canonical_slug:'hamilton-2020',roles:['Director'],private:'skip'}]};
 const data=await getPageData(path,new URLSearchParams(),{fetcher:async()=>response(profile)});
 const html=renderPage('<html><head></head><body><div id="root"></div></body></html>',data);
 const json=JSON.parse(html.match(/id="reelbot-person-snapshot">([^<]*)<\/script>/)[1]);
 assert.equal(json.path,path);
 assert.equal(json.person.biography,bio);
 assert.deepEqual(json.person.movie_credits[0].roles,['Director']);
 assert.ok(!('private' in json.person.movie_credits[0]) && !('internal' in json.person));
});

test('an undated film keeps its exact numeric URL and rejects wrong identity',async()=>{
  const film={id:1772811,title:'Seeker',canonical_slug:'seeker',release_date:'',release_year:null};
  const paths=[];
  const config={fetcher:async endpoint=>{paths.push(new URL(endpoint).pathname);return response(film);}};
  const page=await getPageData('/movies/1772811/seeker',new URLSearchParams(),config);
  assert.equal(page.path,'/movies/1772811/seeker');
  assert.equal(page.redirect,undefined);
  assert.equal(page.schema.find(s=>s['@type']==='Movie').identifier.value,1772811);
  assert.deepEqual(paths,['/movies/1772811']);
  const alias=await getPageData('/movie/1772811',new URLSearchParams(),config);
  assert.equal(alias.redirect,'/movies/1772811/seeker');
  await assert.rejects(()=>getPageData('/movies/1772811/seeker',new URLSearchParams(),{fetcher:async()=>response({...film,id:42})}),/identity/);
  assert.equal((await getPageData('/movies/1772811/seeker',new URLSearchParams(),{fetcher:async()=>response({},404)})).status,404);
});
