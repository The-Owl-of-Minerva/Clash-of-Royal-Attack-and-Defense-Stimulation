'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { cards, sources, chapters, items, groups } = require('../coach/lessons.js');
const { decks, costs } = require('../coach/cycle.js');
const { metrics } = require('../coach/replay.js');
const bundle = require('../scripts/bundle.js');

test('20 exercises, complete review notes, one recommendation and an actual four-card hand', () => {
  assert.equal(items.length,20);
  assert.equal(new Set(items.map(q=>q.id)).size,20);
  for(let i=0;i<groups.length;i++) assert.equal(items.filter(q=>q.group===i).length,4);
  for(const item of items){
    assert.ok(item.scene && item.prompt && item.cue && item.ledger && item.drill);
    assert.equal(item.hand.length,4);
    assert.equal(new Set(item.hand).size,4);
    for(const k of item.hand){
      assert.ok(decks.hog.includes(cards[k][0]));
      assert.equal(costs[cards[k][0]],cards[k][1]);
    }
    assert.ok(item.budget>=0 && item.budget<=10);
    assert.equal(item.options.length,3);
    assert.ok(Number.isInteger(item.key) && item.key>=0 && item.key<3);
    assert.ok(item.options.every(([a,b])=>a && b));
    assert.ok(item.refs.length>0);
    for(const source of item.refs) assert.equal(new URL(sources[source][2]).protocol,'https:');
    if(item.chapter) assert.ok(chapters[item.chapter]>0);
  }
});

test('a positive trade with spell damage or death damage is not a clean defense', () => {
  const row={defended:true,enemyCost:7,ownCost:5,damage:{main:0,spell:144,other:0}};
  const r=metrics(row);
  assert.equal(r.success,false);
  assert.equal(r.delta,2);
  assert.equal(r.damage,144);
  assert.equal(metrics({...row,damage:{main:0,spell:0,other:240}}).success,false);
});

test('unobserved HP or spend remains unknown unless another condition already rules out success', () => {
  for(const defended of [null,false,true]) for(const enemyCost of [null,0,5,7])
  for(const ownCost of [null,0,5,7]) for(const main of [null,0,317])
  for(const spell of [null,0,144]) for(const other of [null,0,240]){
    const row={defended,enemyCost,ownCost,damage:{main,spell,other}};
    const m=metrics(row);
    const dmg=[main,spell,other];
    const spendKnown=ownCost!==null && enemyCost!==null;
    const violation=defended===false || dmg.some(v=>v>0) || (spendKnown && ownCost>=enemyCost);
    const missing=defended===null || dmg.includes(null) || !spendKnown;
    assert.equal(m.success,violation?false:missing?null:true);
    assert.equal(m.damage,dmg.includes(null)?null:main+spell+other);
    assert.equal(m.delta,spendKnown?enemyCost-ownCost:null);
  }
});

test('published file is reproducible and does not require online scripts or external styles', () => {
  const file = fs.readFileSync(path.resolve(__dirname,'../dist/DefenseCoach.html'),'utf8');
  assert.equal(file,bundle());
  assert.doesNotMatch(file,/<script[^>]*src=|<link rel="stylesheet"|\bfetch\s*\(|\bXMLHttpRequest\b/i);
  assert.equal((file.match(/<script>/g)||[]).length,10);
  assert.equal((file.match(/<style>/g)||[]).length,4);
});

// Exercise only the document bindings used by the judgment panel. This is not a video decoder test.
function load(storage) {
  const html=bundle(), nodes={}, tabs=[];
  const node=()=>({hidden:false,style:{},dataset:{},focus(){},showModal(){this.open=true;},close(){this.open=false;},scrollIntoView(){},setAttribute(k,v){this[k]=v;}});
  for(const [,id] of html.split('<script>')[0].matchAll(/ id="([^"]+)"/g)) {
    assert.equal(nodes[id],undefined);
    nodes[id]=node();
  }
  for(const [,tab] of html.matchAll(/data-tab="(\w+)"/g)) tabs.push({...node(),dataset:{tab}});
  const document={getElementById:id=>{
    assert.ok(nodes[id],'missing element '+id);
    return nodes[id];
  },querySelectorAll:()=>tabs,addEventListener(){}};
  const downloads=[];
  document.body={appendChild(){}};
  document.createElement=()=>({click(){downloads.push({name:this.download,blob:this.href});},remove(){}});
  const g={document,localStorage:storage,scrollTo(){},Blob,URL:{createObjectURL:b=>b,revokeObjectURL(){}},setTimeout:f=>f()};
  g.window=g;
  const context=vm.createContext(g);
  for(const [,script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) vm.runInContext(script,context);
  const choose=index=>nodes.options.onclick({target:{closest:()=>({dataset:{index}})}});
  return {nodes,choose,tabs,downloads,ui:g.DuelUI};
}

test('offline edition honors blind practice, shuffled answers, first scores and retries',()=>{
  const store={getItem(){return this.value;},setItem(k,v){this.value=v;}};
  const {nodes,choose}=load(store);
  nodes.blind.checked=true;
  nodes.blind.onchange();
  choose(items[0].key);
  assert.equal(store.value,undefined);
  nodes.reveal.onclick();
  choose((items[0].key+1)%3);
  assert.match(nodes.feedback.innerHTML,/再看一次/);
  nodes.mistakes.onclick();
  nodes.reveal.onclick();
  choose(items[0].key);
  assert.deepEqual(JSON.parse(store.value).D01,{first:false,last:true});
  assert.ok(nodes.mistakes.disabled);
  assert.ok(load(store).nodes.case.innerHTML.includes(items[1].title));
});

test('all explanations are reachable when file storage is blocked',()=>{
  const {nodes,choose}=load({getItem(){throw Error();},setItem(){throw Error();}});
  for(const item of items) {
    assert.ok(nodes.case.innerHTML.includes(item.title));
    choose(item.key);
    assert.ok(nodes.feedback.innerHTML.includes(item.ledger));
    assert.doesNotMatch(nodes.feedback.innerHTML,/undefined/);
    nodes.next.onclick();
  }
  assert.equal(nodes.progressNum.textContent,'20 / 20');
  assert.equal(nodes.memory.hidden,false);
});

test('single-file page supports search, switching roles, late defenses, ranking, custom decks and old tabs',()=>{
  const storage=new Map();
  const {nodes:n,tabs}=load({getItem:key=>storage.get(key),setItem:(key,v)=>storage.set(key,v)});
  const click=(name,dataset)=>n['duel'+name].onclick({target:{closest:()=>({dataset})}});
  assert.match(n.duelHeadline.innerHTML,/预计无伤，赚 1 费/);
  n.duelAttack.onclick();
  assert.ok(n.duelPicker.open);
  n.duelSearch.value='飞桶';
  n.duelSearch.oninput();
  assert.match(n.duelOptions.innerHTML,/Goblin Barrel/);
  click('Options',{id:'Goblin Barrel'});
  assert.equal(n.duelPicker.open,false);
  n.duelDefense.onclick();
  click('Options',{id:'The Log'});
  assert.match(n.duelStats.innerHTML,/3 − 2 费/);
  n.duelDelay.value='1';n.duelDelay.oninput();
  assert.match(n.duelStats.innerHTML,/375/);
  n.duelSwap.onclick();
  assert.match(n.duelStats.innerHTML,/35/);
  n.duelReset.onclick();
  click('Deck',{slot:'2'});click('Options',{id:'Tesla'});
  assert.match(n.duelDeck.innerHTML,/特斯拉/);
  assert.equal(JSON.parse(storage.get('defense-coach.single.deck.v1'))[2],'Tesla');
  n.duelAll.onclick();
  assert.equal((n.duelRanking.innerHTML.match(/data-id=/g)||[]).length,124);
  click('Ranking',{id:'Mirror'});
  assert.match(n.duelHeadline.innerHTML,/补充/);
  click('Extras',{source:'defense'});
  click('Options',{id:'Knight'});
  assert.match(n.duelTrace.innerHTML,/镜像 · 骑士/);
  tabs.find(b=>b.dataset.tab==='drill').onclick();
  assert.equal(n.duelPanel.hidden,true);assert.equal(n.drillPanel.hidden,false);
  tabs.find(b=>b.dataset.tab==='duel').onclick();
  assert.equal(n.duelPanel.hidden,false);
});

test('browser CSV respects the active deck, the unplayed baseline and null cells',async()=>{
  const {nodes:n,downloads}=load({getItem:()=>null});
  await n.duelExport.onclick();
  assert.equal(downloads[0].name,'Defense-Comparison.csv');
  const rows=(await downloads[0].blob.text()).trim().split('\r\n');
  assert.equal(rows.length,9);
  assert.match(rows[0],/damage_no_play/);
  assert.match(rows[3],/"野猪骑士","加农炮","4","3"/);
  assert.match(rows[3],/"clear","0","[1-9]/);
  n.duelAll.onclick();
  await n.duelExport.onclick();
  const all=(await downloads[1].blob.text()).trim().split('\r\n');
  assert.equal(all.length,125);
  assert.ok(all.some(row=>row.includes('"context",,')));
});

test('timing steps, graph, export, replay handoff and invalid input stay synchronized',()=>{
  const {nodes:n,downloads,ui,tabs}=load({getItem:()=>null});
  const jump=(el,tick)=>el.onclick({target:{closest:()=>({dataset:{tick:String(tick)}})}});
  assert.equal(n.duelSec.value,'0.0');
  assert.equal(n.duelEarlier.disabled,true);
  assert.equal((n.duelBars.innerHTML.match(/data-tick=/g)||[]).length,41);
  assert.match(n.duelWindows.innerHTML,/0.0–1.0 秒/);
  n.duelAfter.onclick();
  assert.equal(n.duelDelay.value,'1.1');
  assert.match(n.duelStats.innerHTML,/317/);
  assert.match(n.duelFindings.innerHTML,/4 次变为 3 次/);
  n.duelBefore.onclick();
  assert.equal(n.duelSec.value,'1.0');
  assert.match(n.duelHeadline.innerHTML,/无伤/);
  n.duelLater.onclick();
  assert.equal(n.duelSec.value,'1.1');
  n.duelEarlier.onclick();
  assert.equal(n.duelDelay.value,'1.0');
  jump(n.duelBars,29);
  assert.match(n.duelStats.innerHTML,/951/);
  jump(n.duelNeighbors,28);
  assert.equal(n.duelSec.value,'2.8');
  jump(n.duelWindows,10);
  assert.equal(n.duelSec.value,'1.0');
  n.duelSec.value='3.96';n.duelSec.onchange();
  assert.equal(n.duelDelay.value,'4.0');
  assert.equal(n.duelLater.disabled,true);
  n.duelSec.value='4.1';n.duelSec.onchange();
  assert.equal(n.duelSec.value,'4.0');
  n.duelSweepExport.onclick();
  assert.equal(downloads[0].name,'Defense-Timing.csv');
  tabs.find(b=>b.dataset.tab==='drill').onclick();
  assert.equal(ui.applyDelay(0.7),true);
  assert.equal(n.duelPanel.hidden,false);
  assert.equal(n.duelDelay.value,'0.7');
  assert.equal(ui.applyDelay(Infinity),false);
  assert.equal(n.duelSec.value,'0.7');
  assert.match(n.duelTimingNote.textContent,/录像/);
  n.duelPull.checked=false;n.duelPull.onchange();
  assert.match(n.duelWindows.innerHTML,/未能无伤/);
  n.duelAttack.onclick();
  n.duelOptions.onclick({target:{closest:()=>({dataset:{id:'Fireball'}})}});
  assert.equal(n.duelTiming.hidden,true);
  assert.equal(n.duelNeighbors.hidden,true);
  assert.match(n.duelTimingOff.textContent,/直接法术/);
  return downloads[0].blob.text().then(csv=>{
    const rows=csv.trim().split('\r\n');
    assert.equal(rows.length,42);
    assert.match(rows[0],/first_tower_hit_s/);
    assert.match(rows[1],/"0.0"/);
    assert.match(rows[12],/"1.1".*"317"/);
    assert.match(rows[41],/"4.0"/);
  });
});

test('offline coach loads either example, imports JSON, rejects invalid replacements and recomputes recommendations',async()=>{
  const {nodes:n,downloads}=load({getItem:()=>null});
  assert.match(n.duelChoices.innerHTML,/模型首选/);
  assert.match(n.duelModelCard.innerHTML,/单步强化学习/);
  n.duelModel.value='supervised';n.duelModel.onchange();
  assert.match(n.duelModelCard.innerHTML,/监督学习/);
  n.duelSavePolicy.onclick();
  const raw=await downloads[0].blob.text();
  assert.equal(downloads[0].name,'policy.json');
  assert.equal(JSON.parse(raw).config.algorithm,'supervised');
  const upload=async text=>{
    n.duelFile.files=[{size:text.length,text:async()=>text}];await n.duelFile.onchange();
  };
  await upload(raw);
  assert.equal(n.duelModel.value,'custom');
  assert.match(n.duelModelNote.textContent,/自训模型/);
  const prior=n.duelChoices.innerHTML;
  await upload('{"layers":[]}');
  assert.match(n.duelModelNote.textContent,/未更换/);assert.equal(n.duelChoices.innerHTML,prior);
  await upload('bad json');
  assert.match(n.duelModelNote.textContent,/未更换/);
  n.duelFile.files=[{size:6*1024*1024}];await n.duelFile.onchange();
  assert.match(n.duelModelNote.textContent,/5 MiB/);
  n.duelChoices.onclick({target:{closest:()=>({dataset:{id:'Cannon'}})}});
  assert.match(n.duelDefense.innerHTML,/加农炮/);
  n.duelGap.value='5';n.duelGap.onchange();
  assert.equal(n.duelChoices.innerHTML,'');assert.match(n.duelInsight.textContent,/3.5 格/);
  n.duelReset.onclick();assert.match(n.duelChoices.innerHTML,/规则对照/);
});
