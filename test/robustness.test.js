'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {sweep}=require('../coach/duel');
const {analyze}=require('../coach/robustness');

const grid=fn=>Array.from({length:41},(_,i)=>{
  const damage=fn(i);
  return {damage,delay:i/10,effectiveDelay:i/10,status:damage===null?'partial':damage?'leak':'clear'};
});

test('a zero-damage point may be fragile under 0.2 s of timing error',()=>{
  const {points}=sweep('Hog Rider','Cannon');
  const {current,best}=analyze(points,10,2);
  assert.deepEqual(current,{tick:10,start:8,end:12,n:5,zero:3,zeroRate:0.6,mean:126.8,worst:317});
  assert.deepEqual(best,{tick:8,start:6,end:10,n:5,zero:5,zeroRate:1,mean:0,worst:0});
  assert.equal(analyze(points,10,0).best.tick,10);
  assert.equal(analyze(points,11,0).best.tick,10);
  assert.equal(analyze(sweep('Goblins','Heal Spirit').points,11,2).best.tick,14);
});

test('edge cursors use each available point once and cannot win with a truncated window',()=>{
  const points=grid(i=>i===0||i===40?0:30);
  for(const [tick,nearest] of [[0,2],[40,38]]){
    const {current,best}=analyze(points,tick,2);
    assert.equal(current.n,3);
    assert.equal(current.zeroRate,1/3);
    assert.equal(current.mean,20);
    assert.equal(best.tick,nearest);
    assert.equal(best.n,5);
    assert.equal(best.zeroRate,1/5);
  }
});

test('prefer zero share, lower worst, lower mean, smaller adjustment, then earlier',()=>{
  // Exactly two full neighborhoods, centered at ticks 5 and 15.
  function pick(left,right,tick=10){
    const points=grid(i=>left[i-4]??right[i-14]??null);
    return analyze(points,tick,1).best.tick;
  }
  assert.equal(pick([0,0,3000],[0,1,1]),5);
  assert.equal(pick([0,1,100],[0,90,90]),15);
  assert.equal(pick([0,90,100],[0,10,100]),15);
  assert.equal(pick([0,10,100],[0,10,100],11),15);
  assert.equal(pick([0,10,100],[0,10,100]),5);
});

test('unsupported, invalid or inactive points invalidate the entire surrounding window',()=>{
  assert.equal(analyze(sweep('Balloon','Musketeer').points,0,1).current,null);
  const late=analyze(sweep('Bomber','Skeletons').points,20,1);
  assert.equal(late.current,null);
  assert.equal(late.best.tick,19);
  assert.deepEqual(analyze(sweep('Rocket','Cannon').points,30,5),{current:null,best:null});
  assert.deepEqual(analyze(grid(()=>null),20,2),{current:null,best:null});
  for(const bad of [{status:'partial'},{status:'context'},{damage:NaN},{damage:-1},
    {damage:1},{effectiveDelay:null},{effectiveDelay:Infinity},{delay:0.8}]){
    const points=grid(()=>0);
    Object.assign(points[9],bad);
    assert.equal(analyze(points,10,1).current,null);
    assert.equal(analyze(points,10,1).best.tick,11);
  }
});

test('invalid coordinates and incomplete sweeps are rejected',()=>{
  assert.throws(()=>analyze(null,0,0),TypeError);
  assert.throws(()=>analyze([{}],0,0),RangeError);
  for(const bad of [-1,0.1,NaN,41,'1',null,undefined])assert.throws(()=>analyze([],bad,0),RangeError);
  for(const bad of [-1,0.1,NaN,6,'1',null,undefined])assert.throws(()=>analyze([],0,bad),RangeError);
});

test('the README timing diagram is reproducible from the current calculator',()=>{
  const file=require('node:fs').readFileSync(require('node:path').resolve(__dirname,'../docs/timing.svg'),'utf8');
  assert.equal(file,require('../scripts/timing-figure')());
});
