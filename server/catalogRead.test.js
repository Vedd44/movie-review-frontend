const test=require('node:test'), assert=require('node:assert/strict');
const {createCatalogRead}=require('./catalogRead');
test('bounded exact public re-use expires and does not cache stale responses or editions', async()=>{
  let now=0,loads=0;
  const read=createCatalogRead({now:()=>now,ttl:30,limit:2,maxChars:100});
  const at=(key,id,opts={})=>read(key,async()=>{loads++;return {body:{id,canonical_slug:'psycho-'+id},...opts};});
  const original='/movies/539?view=metadata', remake='/movies/11252?view=metadata';
  assert.equal((await at(original,539)).body.id,539);
  assert.equal((await at(remake,11252)).body.id,11252);
  assert.equal((await at(original,999)).body.id,539);assert.equal(loads,2);
  now=30;
  await at(original,539,{stale:true});await at(original,539,{noStore:true});await at(original,539);
  assert.equal(loads,5);
  await at('/movies/resolve/psycho-1960?view=metadata',11252);
  await at('/movies/resolve/psycho-1960?view=metadata',539);
  assert.equal(loads,7,'unverified aliases do not poison cache');
  await at('/movies/resolve/psycho-539?view=metadata',539);
  await at(remake,11252);assert.equal(loads,9,'map eviction is bounded');
});
