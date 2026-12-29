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
  assert.equal((file.match(/<script>/g)||[]).length,4);
  assert.equal((file.match(/<style>/g)||[]).length,3);
});

// Exercise only the document bindings used by the judgment panel. This is not a video decoder test.
function load(storage) {
  const html=bundle(), nodes={}, tabs=[];
  const node=()=>({hidden:false,style:{},dataset:{},scrollIntoView(){},setAttribute(k,v){this[k]=v;}});
  for(const [,id] of html.split('<script>')[0].matchAll(/ id="([^"]+)"/g)) {
    assert.equal(nodes[id],undefined);
    nodes[id]=node();
  }
  for(const [,tab] of html.matchAll(/data-tab="(\w+)"/g)) tabs.push({...node(),dataset:{tab}});
  const document={getElementById:id=>{
    assert.ok(nodes[id],'missing element '+id);
    return nodes[id];
  },querySelectorAll:()=>tabs,addEventListener(){}};
  const g={document,localStorage:storage,scrollTo(){}};
  g.window=g;
  const context=vm.createContext(g);
  for(const [,script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) vm.runInContext(script,context);
  const choose=index=>nodes.options.onclick({target:{closest:()=>({dataset:{index}})}});
  return {nodes,choose};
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
