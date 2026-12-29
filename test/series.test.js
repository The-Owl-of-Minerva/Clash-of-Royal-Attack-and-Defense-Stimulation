'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const series=require('../coach/series');
const duel=require('../coach/duel');
const policy=require('../coach/policy');
const features=require('../coach/features');

const deck=['Hog Rider','Musketeer','Cannon','Fireball','The Log','Ice Golem','Ice Spirit','Skeletons'];
const state={hp:3052,elixir:3,step:0,order:[0,1,2,3,4,5,6,7]};
const wave={attack:'Hog Rider',delay:1,income:4};
function fixture(){
  // This deliberately simple network ranks higher-cost cards first, with ties
  // broken by hand order. Masking must happen before selecting the top score.
  const w=series.names.map(key=>[Number(key==='defense_cost')]);
  const stats={meanReturn:0,meanDamage:500,meanCost:8,survivalRate:.8,cleanRate:.5};
  return {format:'defense-sequence-v1',config:{algorithm:'double-dqn',hidden:[1],gamma:.95},
    featureVersion:features.version,featureNames:series.names.slice(),deck:deck.slice(),horizon:4,
    attacks:{train:['Giant'],validation:['Valkyrie'],test:['Skeletons','Hog Rider']},
    epochs:5,bestEpoch:3,layers:[{w,b:[0]},{w:[[1]],b:[0]}],
    test:{episodes:10,model:stats,random:stats,greedy:stats,pass:stats}};
}

test('76 static features describe the pre-action state and mask unaffordable moves',()=>{
  const model=series.validate(fixture());
  assert.equal(series.names.length,76);
  const list=series.choices(model,state,wave);
  assert.deepEqual(list.map(x=>x.legal),[true,false,false,true,false]);
  const cannon=series.best(list);
  assert.equal(cannon.id,'Cannon');
  assert.equal(cannon.damage,0);
  assert.equal(cannon.reward,.91);
  assert.equal(cannon.score,Math.fround(.3));
  assert.deepEqual(cannon.x.slice(0,60),features.encode('Hog Rider','Cannon',wave));
  assert.deepEqual(cannon.x.slice(60),[1,.3,1,.4,0,0,15/40,.2,1,1,1,1,0,0,0,0]);
  assert.equal(list[1].score,null);
  assert.throws(()=>series.advance(state,wave,list[1]));
  assert.equal(series.best(series.choices(model,{...state,elixir:4},wave)).action,1);
  assert.equal(series.best(series.choices(model,{...state,elixir:0},wave)).action,0);
  const masked=series.choices(model,{...state,elixir:8},{attack:'Skeletons',delay:0,income:2});
  assert.equal(masked[1].reason,'需复核');
  assert.equal(series.best(masked).action,2);
});

test('replenish to cap, replace played card in its original slot, and never draw after passing',()=>{
  const model=fixture(),s={...state,elixir:9};
  const list=series.choices(model,s,wave);
  assert.equal(list[0].x[65],.3);
  assert.deepEqual(series.advance(s,wave,list[3]),{hp:3052,elixir:10,step:1,order:[0,1,4,3,5,6,7,2]});
  assert.deepEqual(series.advance(s,wave,list[0]),{hp:1150,elixir:10,step:1,order:s.order});
  assert.deepEqual(s.order,[0,1,2,3,4,5,6,7]);
  const fragile={...s,hp:40};
  const pass=series.choices(model,fragile,wave)[0];
  assert.equal(pass.damage,40);
  assert.equal(pass.reward,policy.utility(40,0)-1);
  const terminal=series.advance(fragile,wave,pass);
  assert.equal(terminal.hp,0);
  assert.equal(terminal.elixir,9);
  assert.throws(()=>series.advance(terminal,wave,pass));
  assert.throws(()=>series.advance({...s,step:4},wave,pass));
});

test('sampling draws only held-out attacks and rejects an empty feasible domain without a retry loop',()=>{
  const m=fixture();
  const task=series.exercise(m,()=>0);
  assert.equal(task.start.hp,3052);
  assert.equal(task.start.elixir,4);
  assert.equal(new Set(task.start.order).size,8);
  assert.deepEqual(task.waves.map(x=>x.income),[1,1,1,0]);
  assert.ok(task.waves.every(x=>x.attack==='Skeletons'&&x.delay===0));
  m.attacks.test=['Goblin Barrel'];
  assert.throws(()=>series.exercise(m,()=>0),/至少四张/);
  m.attacks.test=['Fireball'];
  assert.throws(()=>series.exercise(m),/无法计算/);
});

test('foreign, malformed and nonnumeric weights cannot enter the four-wave trainer',()=>{
  for(const edit of [
    m=>{m.format='defense-policy-v1';},m=>{m.config.gamma=NaN;},m=>{m.horizon=5;},
    m=>{m.featureNames[60]='cash';},m=>{m.deck[0]='Mirror';},m=>{m.deck[0]=m.deck[1];},
    m=>{m.attacks.train.push('Hog Rider');},m=>{m.attacks.test=[];},m=>{m.config.hidden[0]=8192;},
    m=>{m.layers[1].b[0]=Infinity;},m=>{m.layers[0].w[5][0]='1';},m=>{m.test.model.meanCost=-1;}
  ]){
    const m=fixture();edit(m);assert.throws(()=>series.validate(m));
  }
});

function page(bundled=fixture(),intensive){
  const fields={};
  const panel={
    querySelector:q=>fields[q.split('"')[1]],
    set innerHTML(html){
      for(const [,key] of html.matchAll(/data-seq="(\w+)"/g))fields[key]={setAttribute(k,v){this[k]=v;}};
    }
  };
  const sandbox={Duel:duel,DefenseFeatures:features,DefensePolicy:policy,DefenseSequenceExample:bundled,DefenseSequenceIntensive:intensive,
    Math:Object.assign(Object.create(Math),{random:()=>0})};
  vm.runInNewContext(fs.readFileSync(require.resolve('../coach/series'),'utf8'),sandbox);
  const mount=()=>sandbox.DefenseSeries.mount(panel);
  mount();
  const click=dataset=>fields.quiz.onclick({target:{closest:()=>({dataset})}});
  const upload=async data=>{
    fields.file.files=[{size:data.length,text:async()=>data}];await fields.file.onchange();
  };
  return {fields,click,upload,mount};
}

test('the quiz hides the Q choice until a decision, preserves progress, grades four passes and can replay',async()=>{
  const {fields:n,click,upload,mount}=page();
  assert.match(n.quiz.innerHTML,/第 1 波/);
  assert.doesNotMatch(n.quiz.innerHTML,/模型首选|Q 值/);
  for(let round=1;round<=4;round++){
    click({pick:'0'});
    const answer=n.quiz.innerHTML;
    assert.match(answer,/模型首选/);
    assert.match(answer,new RegExp('第 '+round+' 波'));
    click({pick:'1'});mount();
    assert.equal(n.quiz.innerHTML,answer);
    if(round<4)click({op:'next'});
  }
  assert.match(n.record.innerHTML,/整组无伤/);
  assert.match(n.record.innerHTML,/\+3\.71/);
  assert.doesNotMatch(n.quiz.innerHTML,/data-op="next"/);
  click({op:'retry'});
  assert.match(n.quiz.innerHTML,/第 1 波/);
  assert.doesNotMatch(n.quiz.innerHTML,/模型首选/);
  await upload('invalid');
  assert.match(n.note.textContent,/未更换/);
  const custom=fixture();custom.attacks.test=['Hog Rider'];
  await upload(JSON.stringify(custom));
  assert.match(n.model.innerHTML,/自训/);
  assert.match(n.quiz.innerHTML,/野猪骑士/);
  click({pick:'0'});click({op:'next'});click({pick:'0'});
  assert.match(n.record.innerHTML,/第 2 波耗尽塔血/);
  const prior=n.quiz.innerHTML;
  custom.attacks.test=['Fireball'];
  await upload(JSON.stringify(custom));
  assert.match(n.note.textContent,/未更换/);
  assert.equal(n.quiz.innerHTML,prior);
  n.reset.onclick();
  assert.match(n.model.innerHTML,/内置/);
});

test('the bundled model works in both practice pools without altering held-out metrics',()=>{
  const m=series.validate(require('../coach/sequence-example'));
  const report=structuredClone(m.test);
  for(const scope of ['test','all']){
    const s=series.exercise(m,()=>0,scope);
    const expected=scope==='test'?m.attacks.test[0]:m.attacks.train[0];
    assert.equal(s.waves[0].attack,expected);
    const ai=series.best(series.choices(m,s.start,s.waves[0]));
    assert.ok(ai.legal&&Number.isFinite(ai.score));
  }
  assert.deepEqual(m.test,report);
  const {fields:n,click}=page();
  assert.equal(n.test['aria-pressed'],'true');
  assert.match(n.quiz.innerHTML,/留出组/);
  const label=n.model.innerHTML;
  n.all.onclick();
  assert.equal(n.all['aria-pressed'],'true');
  assert.match(n.quiz.innerHTML,/训练组/);
  click({op:'new'});
  assert.match(n.quiz.innerHTML,/训练组/);
  n.test.onclick();
  assert.match(n.quiz.innerHTML,/留出组/);
  assert.equal(n.model.innerHTML,label);
});

test('two bundled DQNs compare the same hand only after play and never grade a custom deck',async()=>{
  const standard=series.validate(require('../coach/sequence-example'));
  const intensive=series.validate(require('../coach/sequence-intensive'));
  assert.equal(intensive.bankDigest,standard.bankDigest);
  assert.deepEqual(intensive.attacks,standard.attacks);
  assert.deepEqual(intensive.deck,standard.deck);
  const {fields:n,click,upload}=page(standard,intensive);
  assert.match(n.model.innerHTML,/加练模型/);
  assert.doesNotMatch(n.quiz.innerHTML,/标准模型|加练模型/);
  click({pick:'0'});
  assert.match(n.quiz.innerHTML,/标准模型/);
  assert.match(n.quiz.innerHTML,/加练模型/);
  await upload(JSON.stringify(fixture()));
  click({pick:'0'});
  assert.doesNotMatch(n.quiz.innerHTML,/标准模型|加练模型/);
});
