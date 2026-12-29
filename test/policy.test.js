'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {validate,predict,compare,utility}=require('../coach/policy');
const {encode}=require('../coach/features');
const examples=require('../coach/examples');
const {calculate}=require('../coach/duel');
const cardIds=['Hog Rider','Musketeer','Cannon','Ice Spirit','Fireball','The Log','Ice Golem','Skeletons'];

function experiment(model,a,opts={}){
  return compare(model,a,opts,calculate(a,null,opts),cardIds.map(id=>({id,r:calculate(a,id,opts)})));
}

test('bundled models use the same held-out groups and differ in the feedback protocol',()=>{
  const {bandit,supervised}=examples;
  assert.deepEqual(bandit.attacks,supervised.attacks);
  assert.equal(bandit.dataDigest,supervised.dataDigest);
  for(const [method,policy] of Object.entries(examples)){
    assert.equal(validate(policy).config.algorithm,method);
    const {ranked}=experiment(policy,'Hog Rider');
    assert.ok(ranked.some(r=>r.id===null));
    const candidate=ranked.find(q=>q.id==='Cannon');
    assert.equal(candidate.score,predict(policy,encode('Hog Rider','Cannon')));
    assert.equal(candidate.reference,utility(candidate.damage,3));
    assert.ok(ranked.every((q,i)=>Number.isFinite(q.score)&&(!i||q.score<=ranked[i-1].score)));
  }
});

test('unsupported conditions are disclosed and unavailable actions excluded',()=>{
  const p=examples.bandit;
  for(const id of ['Mirror','Clone','Cannon','Fireball'])assert.ok(experiment(p,id).reason);
  for(const conditions of [{gap:5},{charged:true},{compact:false},{approach:1}]){
    assert.ok(experiment(p,'Hog Rider',conditions).reason);
  }
  const a='Hog Rider',base=calculate(a,null);
  const ids=['Mirror','Cannon','Tornado','Clone'];
  const rows=ids.map(id=>({id,r:calculate(a,id)}));
  const r=compare(p,a,{},base,rows);
  assert.equal(r.excluded,3);
  assert.equal(r.ranked.length,2);
  const changed=rows.map(q=>({...q,r:{...q.r,damage:3052}}));
  const again=compare(p,a,{},base,changed);
  assert.deepEqual(r.ranked.map(q=>q.score),again.ranked.map(q=>q.score));
});

test('incompatible, non-finite or oversized policy weights cannot be used',()=>{
  for(const edit of [
    p=>{p.format='legacy';},p=>{p.featureNames.reverse();},
    p=>{p.layers[0].w.pop();},p=>{p.layers[1].b[0]=Infinity;},
    p=>{p.layers[0].b=Array(257).fill(1);},p=>{p.attacks.test.push(p.attacks.train[0]);},
    p=>{p.test.model.zeroRate='not numeric';},p=>{p.config.algorithm='<html>';},
  ]){
    const p=structuredClone(examples.bandit);
    edit(p);
    assert.throws(()=>validate(p));
  }
});
