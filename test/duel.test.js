'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {cards,find,get,calculate:calc,tower}=require('../coach/duel.js');

test('roster and patch checks, including bilingual search and spell costs',()=>{
  assert.equal(cards.length,124);
  assert.equal(new Set(cards.map(c=>c.id)).size,124);
  assert.equal(new Set(cards.map(c=>c.name)).size,124);
  assert.deepEqual(cards.filter(c=>!c.cost).map(c=>c.id),['Mirror']);
  assert.equal(get('P.E.K.K.A').units[0].hit,867);
  assert.equal(get('Barbarian King').units[0].rate,1.4);
  assert.equal(get('Ram Rider').units[0].hp,1861);
  assert.equal(get('Void').spell.middle,335);
  assert.ok(find('飞桶').includes(get('Goblin Barrel')));
  assert.ok(find('mini pekka').includes(get('Mini P.E.K.K.A')));
  for(const c of cards){
    assert.ok(find(c.name).includes(c));
    assert.ok(c.cost===null||Number.isInteger(c.cost)&&c.cost>0);
    for(const p of c.units){
      assert.ok(p.hp>0 && p.hit>=0,c.id);
      assert.ok(p.lv12.hp>=p.hp,c.id);
      if(p.hit)assert.ok(p.lv12.hit>=p.hit,c.id);
    }
  }
  assert.throws(()=>calc('removed','Knight'),RangeError);
  assert.throws(()=>calc('Knight','Knight',{delay:NaN}),RangeError);
});

test('all ordered base pairs give a bounded result or explicit missing context',()=>{
  const before=JSON.stringify(cards),stats={};
  for(const a of cards)for(const d of cards){
    const r=calc(a.id,d.id);
    stats[r.status]=(stats[r.status]||0)+1;
    assert.ok(['clear','leak','partial','passive','context'].includes(r.status));
    const absent=['passive','context'].includes(r.status);
    assert.equal(r.damage===null,absent);
    assert.equal(r.delta,a.cost==null||d.cost==null?null:a.cost-d.cost);
    if(absent)assert.ok(r.notes.length);
    else assert.ok(Number.isInteger(r.damage)&&r.damage>=0&&r.damage<=tower.hp);
    assert.ok(r.time===null||r.time>=0&&r.time<=30);
    if(r.successful)assert.ok(r.damage===0&&r.left===0&&r.delta>0&&r.status==='clear');
    if(r.status==='partial')assert.ok(!r.successful&&r.notes.length);
  }
  assert.equal(Object.values(stats).reduce((s,n)=>s+n,0),15376);
  assert.equal(stats.context,492);
  assert.equal(JSON.stringify(cards),before);
  console.log('Base-pair coverage',stats);
});

test('a ground-only defense can pull an airborne building seeker without shooting it',()=>{
  const r=calc('Balloon','Cannon',{trace:true});
  assert.equal(r.preview.hit,0);
  assert.ok(!r.events.some(([,s])=>s.includes('加农炮 →')));
  assert.ok(r.events.some(([,s])=>s.includes('→ 加农炮')));
  assert.equal(calc('Balloon','The Log').damage,calc('Balloon',null).damage);
  assert.equal(calc('Balloon','Musketeer',{delay:0.5}).other,240);
  assert.equal(calc('Balloon','Musketeer',{delay:0.5}).hits,0);
});

test('tower help, timing, pull, proximity and a no-play control matter',()=>{
  const r=calc('Hog Rider','Cannon');
  assert.equal(r.delta,1);assert.equal(r.damage,0);assert.equal(r.successful,true);
  for(const changes of [{delay:2},{pull:false},{towers:0},{gap:0}]){
    assert.ok(calc('Hog Rider','Cannon',changes).damage>0,JSON.stringify(changes));
  }
  assert.equal(calc('Hog Rider',null).successful,false);
  assert.equal(calc('Hog Rider','Cannon',{trace:true}).damage,r.damage);
  assert.equal(calc('Hog Rider','Cannon',{towers:2}).damage,0);
  assert.ok(calc('Hog Rider','Cannon',{towers:2}).time<r.time);
});

test('center barrel, instant, late, partial and spread responses',()=>{
  const r=calc('Goblin Barrel','The Log');
  assert.equal(r.damage,0);assert.equal(r.preview.total,268);
  assert.equal(r.time,0);assert.equal(r.delta,1);
  assert.equal(calc('Goblin Barrel','The Log',{delay:1}).damage,375);
  assert.ok(calc('Goblin Barrel','The Log',{compact:false}).damage>0);
  assert.equal(calc('Goblin Barrel','Fire Spirit').status,'partial');
  assert.ok(calc('Goblin Barrel','Fire Spirit').damage>0);
  assert.ok(calc('Goblin Barrel','Zap').damage>0);
});

test('spells distinguish buildings, tower damage, wave count and shield overkill',()=>{
  const r=calc('Cannon','Earthquake');
  assert.equal(r.status,'passive');assert.equal(r.preview.total,858);
  assert.equal(calc('Earthquake','Cannon').damage,144);
  assert.equal(calc('Arrows','Knight').damage,75);
  assert.equal(calc('Rocket','Goblins').damage,342);
  assert.equal(calc('Fireball','Goblins').damage,159);
  assert.equal(calc('Lightning','Knight').damage,265);
  assert.equal(calc('Guards','Arrows',{towers:0}).left,243);
  assert.equal(calc('Guards','The Log',{towers:0}).left,243);
  assert.equal(calc('Goblins','Arrows',{towers:0}).damage,0);
  const events=calc('Skeleton Army','Vines',{trace:true}).events;
  assert.ok(events.some(([,s])=>s.includes('第 2 段命中 0')));
  assert.equal(calc('Giant','Fire Spirit').preview.hits,null);
});

test('mirror uses the preceding card and clone requires troops, not imaginary empty-field value',()=>{
  for(const id of ['Clone','Mirror']){
    assert.equal(calc(id,'Knight').damage,null);
    assert.equal(calc('Knight',id).status,'context');
  }
  const r=calc('Mirror','Mirror',{attackSource:'Hog Rider',defenseSource:'Cannon'});
  assert.equal(r.attack.cost,5);assert.equal(r.defense.cost,4);
  assert.equal(r.attack.units[0].hp,1863);
  assert.equal(r.defense.units[0].hit,221);
  assert.equal(calc('Knight','Clone',{defenseSource:'Cannon'}).status,'context');
  const clone=calc('Clone','Zap',{attackSource:'Minions'});
  assert.equal(clone.attack.units[0].hp,1);
  assert.equal(clone.status,'partial');assert.equal(clone.successful,false);
  const land=calc('Spirit Empress','Cannon',{attackGround:true});
  assert.equal(land.preview.hit,202);assert.equal(land.delta,0);
  assert.equal(calc('Spirit Empress','Cannon').preview.hit,0);
});

test('spawns, weapons and once-only effects cannot be confused with free clears',()=>{
  for(const id of ['Lava Hound','Golem','Elixir Golem','Skeleton Barrel','Battle Ram']){
    assert.ok(calc(id,'P.E.K.K.A',{trace:true}).events.some(([,s])=>s.includes('释放')),id);
  }
  assert.equal(calc('X-Bow',null).damage,tower.hp);
  assert.equal(calc('Princess',null).status,'partial');
  assert.equal(calc('Goblin Drill','Valkyrie').other,20);
  assert.equal(calc('Graveyard','The Log').status,'partial');
  assert.ok(calc('Ronin','Knight',{trace:true}).events.some(([,s])=>s.includes('格挡')));
});
