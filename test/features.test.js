'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const duel=require('../coach/duel.js');
const {names,encode,version}=require('../coach/features.js');

function inspect(a,d,opts) {
  const values=encode(a,d,opts);
  return Object.fromEntries(names.map((name,i)=>[name,values[i]]));
}

test('every ordered card pair and no-play action gives the same bounded feature layout',()=>{
  assert.equal(version,'duel-v1');
  assert.equal(names.length,60);
  assert.equal(new Set(names).size,names.length);
  const before=JSON.stringify(duel.cards);
  for(const a of duel.cards)for(const d of [...duel.cards,null]){
    const values=encode(a.id,d?.id??null,{delay:4,towers:2,pull:true});
    assert.equal(values.length,names.length);
    assert.ok(Array.isArray(values)&&values.every(x=>Number.isFinite(x)&&Math.abs(x)<=1));
  }
  assert.equal(JSON.stringify(duel.cards),before);
  assert.throws(()=>encode('Removed','Knight'),RangeError);
  assert.throws(()=>encode('Knight','Removed'),RangeError);
  for(const opts of [{delay:NaN},{delay:-1},{delay:4.01},{towers:3},{pull:'false'}]){
    assert.throws(()=>encode('Knight',null,opts),RangeError);
  }
});

test('the browser can encode with only static card metadata, without engine outcomes',()=>{
  const {cards,initial,opening,tower}=duel;
  const context={Duel:{cards,initial,opening,tower}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../coach/features.js'),'utf8'),context);
  const browser=context.DefenseFeatures;
  assert.deepEqual([...browser.names],names);
  for(const [a,d] of [['Hog Rider','Cannon'],['Goblins','Heal Spirit'],['Fireball',null]]){
    const options={delay:1.2,towers:0,pull:false};
    assert.deepEqual([...browser.encode(a,d,options)],encode(a,d,options));
    assert.deepEqual(encode(a,d,{...options,damage:999,status:'leak'}),encode(a,d,options));
  }
});

test('eligibility captures air, ground-only spells, buildings, and late pulls',()=>{
  const pulled=inspect('Balloon','Cannon');
  assert.equal(pulled.can_strike,0);
  assert.equal(pulled.can_block,1);
  assert.ok(pulled.guard_time>0);
  assert.equal(inspect('Balloon','Cannon',{pull:false}).can_block,0);
  assert.equal(inspect('Balloon','Musketeer').can_strike,1);
  assert.equal(inspect('Balloon','Musketeer').can_block,0);
  assert.equal(inspect('Balloon','The Log').can_burst,0);
  assert.equal(inspect('Balloon','Zap').can_burst,1);
  const early=inspect('Hog Rider','Cannon',{delay:2.8});
  const late=inspect('Hog Rider','Cannon',{delay:2.9});
  assert.equal(early.can_block,1);assert.equal(late.can_block,0);
  assert.ok(early.lock_margin>late.lock_margin);
});

test('no-play bypasses timing and placement, while tower exposure, groups and cost are represented',()=>{
  assert.deepEqual(encode('Knight',null),encode('Knight',null,{delay:3.9,pull:false}));
  assert.equal(inspect('Hog Rider',null).no_play,1);
  assert.equal(inspect('Hog Rider','Cannon').cost_gap,0.1);
  assert.ok(inspect('Hog Rider','Cannon',{towers:2}).support_ratio>
    inspect('Hog Rider','Cannon',{towers:1}).support_ratio);
  assert.equal(inspect('X-Bow','Cannon').tower_coverage,0);
  assert.ok(inspect('Hog Rider','Goblin Gang').defense_count>
    inspect('Hog Rider','Goblins').defense_count);
  assert.ok(inspect('Guards','Arrows').attack_lead_shield>0);
  assert.equal(inspect('Guards','Arrows').spell,1);
});
