'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {sweep,calculate}=require('../coach/duel.js');

test('the displayed tenths map to exact starts on the engine clock without drift',()=>{
  const {points}=sweep('Hog Rider','Cannon',{delay:2.1});
  assert.equal(points.length,41);
  for(let i=0;i<=40;i++){
    const p=points[i],delay=i/10;
    assert.equal(p.delay,delay);
    assert.equal(p.effectiveDelay,delay);
    const r=calculate('Hog Rider','Cannon',{delay,trace:true});
    assert.equal(r.events.find(([,s])=>s.startsWith('守方生效'))[0],delay);
    assert.deepEqual({...r,events:[]},p);
  }
  // Preserve API users of 0.05 s steps. A request between two ticks starts on the next one.
  assert.equal(calculate('Hog Rider','Cannon',{delay:0.25}).effectiveDelay,0.25);
  assert.equal(calculate('Hog Rider','Cannon',{delay:0.251}).effectiveDelay,0.3);
  assert.equal(calculate('Hog Rider','Cannon',{delay:0.1+0.2}).effectiveDelay,0.3);
});

test('first lock and first damage are separate, even for zero and sub-tenth timestamps',()=>{
  const {points,changes,windows}=sweep('Hog Rider','Cannon');
  assert.deepEqual(windows,[{start:0,end:10}]);assert.deepEqual(changes,[11,29]);
  assert.equal(points[10].damage,0);assert.equal(points[11].damage,317);
  assert.equal(points[10].defenseAttacks,4);assert.equal(points[11].defenseAttacks,3);
  assert.equal(points[10].lastDefenseAttack,4.9);
  assert.equal(points[10].buildingLock,1.15);
  assert.equal(points[28].buildingLock,2.8);assert.equal(points[29].buildingLock,null);
  assert.equal(points[29].firstTowerLock,2.8);assert.equal(points[29].firstTowerHit,3.4);
  assert.match(points[29].notes.join(' '),/已经锁塔/);
  const barrel=sweep('Goblin Barrel','The Log');
  assert.equal(barrel.points[6].damage,0);assert.equal(barrel.points[7].damage,375);
  assert.equal(barrel.points[6].firstTowerLock,0);assert.equal(barrel.points[6].firstTowerHit,null);
  assert.equal(barrel.points[7].firstTowerHit,0.6);
  assert.equal(calculate('Goblin Drill','Valkyrie').firstTowerHit,0);
});

test('exhaustive sweep retains disjoint windows and never equates a partial result with safe timing',()=>{
  const {windows,points}=sweep('Goblins','Heal Spirit');
  assert.deepEqual(windows,[{start:0,end:9},{start:12,end:25}]);
  assert.deepEqual(points.slice(9,13).map(p=>p.damage),[0,125,125,0]);
  assert.deepEqual(sweep('Skeleton Army','Electro Spirit').windows,[{start:15,end:37}]);
  const ball=sweep('Balloon','Musketeer');
  assert.deepEqual(ball.windows,[{start:0,end:0}]);
  assert.equal(ball.points[1].status,'partial');
  assert.equal(ball.points[4].other,240);
  assert.equal(ball.points[4].hits,0);
  assert.deepEqual(sweep('Hog Rider','Cannon',{pull:false}).windows,[]);
});

test('do not credit late deployments or tower-only clears, or create fictitious timed duels',()=>{
  const bomber=sweep('Bomber','Skeletons');
  assert.equal(bomber.base.damage,0);
  assert.equal(bomber.points[19].successful,false);
  assert.equal(bomber.points[20].effectiveDelay,2);
  assert.equal(bomber.points[21].effectiveDelay,null);
  assert.deepEqual(bomber.windows,[]);
  for(const [a,d] of [['Cannon','Rocket'],['Rocket','Cannon'],['Mirror','Cannon'],['Prince','Clone'],['Knight',null]]){
    assert.equal(sweep(a,d).points.length,0);
  }
  assert.equal(sweep('Mirror','Cannon',{attackSource:'Hog Rider'}).points.length,41);
});
