'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const examples=require('../coach/examples');

function load(){
  const nodes={};
  const context={
    document:{getElementById:id=>nodes[id]??={setAttribute(){}}},
    localStorage:{getItem:()=>null},
    Duel:require('../coach/duel'),
    DefenseRobustness:require('../coach/robustness'),
    DefensePolicy:require('../coach/policy'),
    DefenseExamples:examples,
    DefenseEvidence:{mount:()=>({sync(){}})}
  };
  vm.runInNewContext(fs.readFileSync(require.resolve('../coach/duel-ui'),'utf8'),context);
  context.DuelUI.mount();
  return async model=>{
    const raw=JSON.stringify(model);
    nodes.duelFile.files=[{size:Buffer.byteLength(raw),text:async()=>raw}];
    await nodes.duelFile.onchange();
    assert.match(nodes.duelModelNote.textContent,/已载入/);
    return nodes;
  };
}

test('training summary handles optional fields without interpolating imported strings',async()=>{
  const upload=load(),p=structuredClone(examples.bandit);
  delete p.config.schedule;
  delete p.config.replay;
  const n=await upload(p);
  assert.match(n.duelModelCard.innerHTML,/导入文件自报/);
  assert.ok(n.duelModelCard.innerHTML.includes('选用第 '+p.bestEpoch+' 轮'));
  assert.doesNotMatch(n.duelModelCard.innerHTML,/加练|余弦|undefined/);
  p.config.replay=0.25;
  p.config.schedule='cosine';
  await upload(p);
  assert.match(n.duelModelCard.innerHTML,/加练 .*25%.*余弦/);
  p.config.schedule=p.config.replay='<img onerror="alert(1)">';
  await upload(p);
  assert.doesNotMatch(n.duelModelCard.innerHTML,/<img|加练|余弦/);
});

test('the cost and damage of switching are calculated from rule outcomes, not predictions',async()=>{
  const upload=load(),p=structuredClone(examples.bandit);
  // Equal scores select pass. The default Cannon defense prevents six 317 HP hits.
  p.format='defense-policy-v1';p.config.head='reward';
  const last=p.layers.at(-1);
  last.w.forEach(row=>row.fill(0));
  last.b[0]=2;
  const n=await upload(p);
  assert.match(n.duelChoices.innerHTML,/不出牌/);
  assert.match(n.duelChoices.innerHTML,/预测回报 2\.000/);
  assert.match(n.duelInsight.textContent,/改选加农炮，预计少掉 1902 点塔血，多花 3 费/);
  const gain=0.91+Math.sqrt(1902/3052);
  assert.ok(n.duelInsight.textContent.includes('回报提高 '+gain.toFixed(3)));
});
