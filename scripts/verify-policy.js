// Check portable inference independently against the held-out hands from training.
'use strict';
const fs=require('node:fs');
const {createHash}=require('node:crypto');
const {createInterface}=require('node:readline');
const {validate,predict,limit}=require('../coach/policy');
const {encode}=require('../coach/features');
async function verify(file,data){
  if(fs.statSync(file).size>limit)throw Error('模型文件过大');
  const model=validate(JSON.parse(fs.readFileSync(file,'utf8')));
  const heldOut=new Set(model.attacks.test);
  const input=fs.createReadStream(data);
  const hash=createHash('sha256');
  input.on('data',chunk=>hash.update(chunk));
  let count=0,damage=0,zero=0;
  for await (const line of createInterface({input,crlfDelay:Infinity})){
    const sample=JSON.parse(line);
    if(!heldOut.has(sample.a))continue;
    let best=null;
    for(const action of sample.actions){
      const x=encode(sample.a,action.id,sample);
      if(!x.every((v,i)=>Math.abs(v-action.x[i])<1e-9))throw Error('特征与当前计算器不一致');
      const score=predict(model,x);
      if(!best||score>best.score)best={score,damage:action.damage};
    }
    count++;damage+=best.damage;zero+=Number(best.damage===0);
  }
  if(hash.digest('hex')!==model.dataDigest)throw Error('数据版本不符');
  if(!count||count!==model.contexts.test||Math.abs(model.test.model.meanDamage-damage/count)>1e-8||
     Math.abs(model.test.model.zeroRate-zero/count)>1e-8)throw Error('导出的模型与评估结果不一致');
  return {count,zeroRate:zero/count,meanDamage:damage/count};
}
if(require.main===module){
  if(process.argv.length!==4)throw Error('node scripts/verify-policy.js policy.json data.jsonl');
  verify(...process.argv.slice(2)).then(result=>console.log(result)).catch(e=>{console.error(e.message);process.exitCode=1;});
}
module.exports=verify;
