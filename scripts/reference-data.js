'use strict';
// Build counterfactual labels from the same numerical model as the offline UI.
// Features only see card IDs and public conditions. Rewards are set by the learner.
const {parseArgs} = require('node:util');
const {open, mkdir} = require('node:fs/promises');
const {dirname} = require('node:path');
const {pipeline} = require('node:stream/promises');
const {cards, calculate, delaySteps} = require('../coach/duel.js');

function parse(argv) {
  const {values} = parseArgs({args:argv, options:{
    contexts:{type:'string',default:'6000'}, seed:{type:'string',default:'2026'},
    out:{type:'string'}, help:{type:'boolean',short:'h'}
  }});
  const integer = (key,min,max) => {
    const n=Number(values[key]);
    if(!/^\d+$/.test(values[key])||!Number.isSafeInteger(n)||n<min||n>max)
      throw Error('--'+key+' 需要 '+min+' 至 '+max+' 的整数');
    return n;
  };
  if(values.out!==undefined&&!values.out.trim())throw Error('--out 需要文件名');
  return {...values,contexts:integer('contexts',1,Number.MAX_SAFE_INTEGER),seed:integer('seed',0,0xffffffff)};
}

// Mulberry32 and Fisher-Yates give each context a deterministic random hand.
// Only a seed, never the requested dataset size, influences the random stream.
function sampler(seed) {
  const pick = n => {
    seed=(seed+0x6D2B79F5)>>>0;
    let t=Math.imul(seed^(seed>>>15),seed|1);
    t^=t+Math.imul(t^(t>>>7),t|61);
    return Math.floor(((t^(t>>>14))>>>0)/4294967296*n);
  };
  function shuffle(items) {
    const a=items.slice();
    for(let i=a.length-1;i>0;i--){
      const j=pick(i+1);
      [a[i],a[j]]=[a[j],a[i]];
    }
    return a;
  }
  return {pick,shuffle};
}

const usable = r => r.time!=null&&(r.status==='clear'||r.status==='leak');
function attacks() {
  const pool=[];
  for(const {id:a} of cards){
    // Without a defense the user's planned timing and pull never change the outcome.
    const eligible=[];
    for(const towers of [0,1,2]){
      const base=calculate(a,null,{towers});
      if(usable(base)){
        const last=Math.min(delaySteps,Math.floor(base.time*10+1e-8));
        const item={base,towers,last};
        for(let n=towers===1?6:1;n>0;n--)eligible.push(item);
      }
    }
    if(eligible.length)pool.push({a,eligible});
  }
  return pool;
}

function* records({seed,contexts},features=require('../coach/features.js')) {
  const {version,names,encode}=features;
  yield {format:'defense-data-v1',seed,contexts,version,names};
  const {pick,shuffle}=sampler(seed);
  const pool=attacks();
  if(!pool.length)throw Error('没有可用进攻情境');
  const defenders=cards.filter(c=>Number.isInteger(c.cost)).map(c=>c.id);
  const seen=new Set();
  let order=[];
  for(let i=0;i<contexts;i++){
    if(!order.length)order=shuffle(pool);
    const {a,eligible}=order.pop();
    let record=null;
    for(let attempt=0;!record&&attempt<100;attempt++){
      const {base,towers,last}=eligible[pick(eligible.length)];
      const conditions={delay:pick(last+1)/10,towers,pull:pick(4)!==0};
      const chosen=[{id:null,damage:base.damage,cost:0}];
      for(const id of shuffle(defenders)){
        const r=calculate(a,id,conditions);
        if(!usable(r)||r.effectiveDelay==null)continue;
        // Eligibility only. Never choose a hand by comparing damage or elixir.
        chosen.push({id,damage:r.damage,cost:r.defense.cost});
        if(chosen.length===5)break;
      }
      if(chosen.length!==5)continue;
      const hand=chosen.slice(1).map(c=>c.id).sort();
      const key=JSON.stringify([a,conditions,hand]);
      if(seen.has(key))continue;
      seen.add(key);
      const actions=chosen.map(({id,damage,cost})=>{
        const x=Array.from(encode(a,id,conditions));
        if(x.length!==names.length||!x.every(Number.isFinite))
          throw Error('特征向量无效 '+a+' / '+id);
        return {id,x,damage,cost};
      });
      record={a,attackCost:base.attack.cost,...conditions,actions};
    }
    if(!record)throw Error('无法抽到新的有效手牌 '+a);
    yield record;
  }
}

async function main() {
  const options=parse(process.argv.slice(2));
  if(options.help){
    process.stdout.write('node scripts/reference-data.js [--contexts 6000] [--seed 2026] [--out data.jsonl]\n'+
      '每个情境包含不出牌和四张不同的防守牌。省略 --out 时写入标准输出，已有文件不会被覆盖。\n');
    return;
  }
  const features=require('../coach/features.js');
  function* lines(){
    for(const row of records(options,features))yield JSON.stringify(row)+'\n';
  }
  let target=process.stdout;
  if(options.out){
    await mkdir(dirname(options.out),{recursive:true});
    const file=await open(options.out,'wx');
    target=file.createWriteStream();
  }
  await pipeline(lines(),target);
}

if(require.main===module)main().catch(error=>{
  if(error.code==='EPIPE')return;
  console.error(error.code==='EEXIST'?'输出文件已存在，请更换 --out 路径':error.message);
  process.exitCode=1;
});
module.exports={parse,records};
