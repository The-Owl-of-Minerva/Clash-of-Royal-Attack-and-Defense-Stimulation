// Check portable inference independently against the held-out hands from training.
'use strict';
const fs=require('node:fs');
const {createHash}=require('node:crypto');
const {createInterface}=require('node:readline');
const {validate,predict,limit,utility}=require('../coach/policy');
const {encode}=require('../coach/features');
async function verify(file,data){
  if(fs.statSync(file).size>limit)throw Error('模型文件过大');
  const model=validate(JSON.parse(fs.readFileSync(file,'utf8')));
  const heldOut=new Set(model.attacks.test);
  const input=fs.createReadStream(data);
  const hash=createHash('sha256');
  input.on('data',chunk=>hash.update(chunk));
  let count=0,damage=0,zero=0,spent=0,threatened=0,clean=0,reward=0;
  for await (const line of createInterface({input,crlfDelay:Infinity})){
    const sample=JSON.parse(line);
    if(!heldOut.has(sample.a))continue;
    let best=null;
    for(const action of sample.actions){
      const x=encode(sample.a,action.id,sample);
      if(!x.every((v,i)=>Math.abs(v-action.x[i])<1e-9))throw Error('特征与当前计算器不一致');
      const score=predict(model,x);
      if(!best||score>best.score)best={score,damage:action.damage,cost:action.cost};
    }
    count++;damage+=best.damage;zero+=Number(best.damage===0);
    spent+=best.cost;
    reward+=Math.fround(utility(best.damage,best.cost));
    if(sample.actions[0].damage>0){
      threatened++;
      if(!best.damage&&best.cost>0&&best.cost<sample.attackCost)clean++;
    }
  }
  if(hash.digest('hex')!==model.dataDigest)throw Error('数据版本不符');
  const metrics={zeroRate:zero/count,meanDamage:damage/count,meanCost:spent/count,
    cleanTradeRate:threatened?clean/threatened:null,meanReward:reward/count};
  if(!count||count!==model.contexts.test||threatened!==model.test.threatened||
     Object.entries(metrics).some(([key,value])=>{
       const stored=model.test.model[key];
       return value===null?stored!==null:!Number.isFinite(stored)||Math.abs(stored-value)>1e-8;
     }))throw Error('导出的模型与评估结果不一致');
  return {count,threatened,...metrics};
}
if(require.main===module){
  if(process.argv.length!==4)throw Error('node scripts/verify-policy.js policy.json data.jsonl');
  verify(...process.argv.slice(2)).then(result=>console.log(result)).catch(e=>{console.error(e.message);process.exitCode=1;});
}
module.exports=verify;
