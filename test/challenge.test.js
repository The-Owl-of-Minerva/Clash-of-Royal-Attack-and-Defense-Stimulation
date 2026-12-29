'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const duel=require('../coach/duel');
const challenge=require('../coach/challenge');

test('blind questions have four active cards and one pass, matching all 63 resolved attacks',()=>{
  let seed=2026;
  const rng=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/2**32);
  const draw=challenge.createRound(rng),attacks=new Set();
  for(let i=0;i<63;i++){
    const q=draw();
    attacks.add(q.attack.id);
    assert.equal(q.options.length,5);
    assert.equal(q.options[4].id,null);
    assert.equal(new Set(q.options.map(a=>a.id)).size,5);
    for(const item of q.options){
      const r=duel.calculate(q.attack.id,item.id,{delay:q.delay,pull:q.pull,towers:q.towers});
      assert.ok(['clear','leak'].includes(r.status));
      if(item.id)assert.equal(r.effectiveDelay,q.delay);
      assert.equal(item.damage,r.damage);
      assert.equal(item.cost,r.defense?.cost??0);
    }
    const repeat=challenge.retry(q,rng);
    assert.deepEqual({...repeat,options:new Set(repeat.options)},{...q,options:new Set(q.options)});
    assert.equal(repeat.options[4].id,null);
    const best=challenge.best(q);
    for(const item of q.options)assert.ok(item.damage>best.damage||item.damage===best.damage&&item.cost>=best.cost);
  }
  assert.equal(attacks.size,63);
});

test('equal-cost ties, no-play decisions and 0.1 second checks are graded consistently',()=>{
  const q={attack:duel.get('Hog Rider'),delay:1,pull:true,options:[
    {name:'加农炮',id:'Cannon',cost:3,damage:0},
    {cost:3,damage:0},{cost:4,damage:0},{cost:1,damage:317},
    {name:'不出牌',id:null,cost:0,damage:1902}
  ]};
  assert.equal(challenge.compare(q.options[0],q.options[1]),0);
  assert.match(challenge.insight(q,0),/选对了.*无伤赚 1 费.*晚 0.1 秒生效.*317/);
  assert.match(challenge.insight(q,2),/能省 1 费/);
  assert.match(challenge.insight(q,3),/少掉 317/);
  q.options[4].damage=0;
  assert.match(challenge.insight(q,4),/选对了.*公主塔就能解/);
});

function session(size=2){
  const nodes={},handlers={};
  const document={getElementById:id=>nodes[id]??=( {focus(){}} ),
    addEventListener:(type,callback)=>handlers[type]=callback};
  let time=0,interval;
  const context={Duel:duel,document,window:{scrollTo(){}},performance:{now:()=>time},
    setInterval:callback=>interval=callback,clearInterval:()=>interval=undefined};
  vm.runInNewContext(fs.readFileSync(require.resolve('../coach/challenge'),'utf8'),context);
  const api=context.DefenseChallenge;
  api.mount();
  nodes.chSize={value:String(size)};
  nodes.chSeconds={value:'2'};
  nodes.chStart.onclick();
  const key=key=>handlers.keydown({key});
  return {nodes,api,key,advance:ms=>time+=ms,tick:()=>interval?.()};
}

test('a paused clock retains remaining time, late clicks are timeouts, review has no clock',()=>{
  const {nodes:n,api,key,advance,tick}=session();
  const first=n.chTitle.textContent;
  assert.doesNotMatch(n.chHand.innerHTML,/塔伤|最优/);
  advance(1200);
  api.pause();
  advance(6000);
  key('1');
  assert.equal(n.chHand.hidden,true);
  n.chResume.onclick();
  assert.equal(n.chClock.textContent,'0.8 秒');
  advance(800);
  key('1');
  assert.match(n.chFeedback.innerHTML,/超时/);
  assert.match(n.chHand.innerHTML,/最优/);
  key('n');
  const second=n.chTitle.textContent;
  advance(2000);
  tick();
  key('n');
  assert.match(n.chDetails.textContent,/超时 2 题/);
  n.chReview.onclick();
  assert.equal(n.chClock.textContent,'不限时');
  assert.ok([first,second].includes(n.chTitle.textContent));
  assert.doesNotMatch(n.chHand.innerHTML,/塔伤|最优/);
  n.chEnd.onclick();
  assert.match(n.chReview.textContent,/（2）/);
  n.chReview.onclick();
  advance(60000);
  key('0');
  assert.doesNotMatch(n.chFeedback.innerHTML,/超时/);
  key('n');
  key('2');
  key('n');
  assert.equal(n.chClock.textContent,'已完成 2 / 2');
  assert.match(n.chDetails.textContent,/超时 0 题/);
});

test('40-hand sprint grades all choices, separates damage and overspending and ends on time',()=>{
  const {nodes:n,key,advance,tick}=session(40);
  const attacks=new Set();
  let leaks=0,extraDamage=0,costly=0,extraCost=0;
  for(let i=0;i<40;i++){
    attacks.add(n.chTitle.textContent);
    if(i===39){advance(2000);tick();}
    else {
      key('1');
      const options=[...n.chHand.innerHTML.matchAll(/· (\d+) 费<\/strong><small>.*?塔伤 (\d+)/g)]
        .map(m=>({cost:Number(m[1]),damage:Number(m[2])}));
      assert.equal(options.length,5);
      const choice=options[0],target=options.slice().sort(challenge.compare)[0];
      if(choice.damage>target.damage){leaks++;extraDamage+=choice.damage-target.damage;}
      else if(choice.cost>target.cost){costly++;extraCost+=choice.cost-target.cost;}
    }
    key('n');
  }
  assert.equal(attacks.size,40);
  assert.equal(n.chClock.textContent,'已完成 40 / 40');
  assert.match(n.chDetails.textContent,/超时 1 题/);
  if(leaks)assert.ok(n.chFeedback.innerHTML.includes('有 '+leaks+' 题可以少掉塔血，合计 '+extraDamage+' 点'));
  if(costly)assert.ok(n.chFeedback.innerHTML.includes('有 '+costly+' 题可以在相同塔伤下省费，合计 '+extraCost+' 费'));
  assert.ok(n.chReview.textContent.includes('（'+(leaks+costly+1)+'）'));
});
