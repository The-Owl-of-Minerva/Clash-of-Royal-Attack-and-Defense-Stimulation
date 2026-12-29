// Portable feed-forward policy. The page accepts only bounded, numeric JSON weights.
(function(root,factory){
  const node=typeof module!=='undefined'&&module.exports;
  const api=node?factory(require('./features'),require('./duel')):factory(root.DefenseFeatures,root.Duel);
  if(node)module.exports=api;
  else root.DefensePolicy=api;
})(globalThis,function(features,duel){
  'use strict';
  const limit=5*1024*1024;
  const check=(ok,reason)=>{if(!ok)throw new Error(reason);};
  const ids=new Set(duel.cards.map(c=>c.id));
  const positive=n=>Number.isSafeInteger(n)&&n>0;
  const number=n=>Number.isFinite(n)&&Math.abs(n)<10000;
  const vector=(arr,size)=>Array.isArray(arr)&&arr.length===size&&arr.every(number);
  function validate(p){
    const head=p?.config?.head??'reward';
    const compatible=(head==='reward'&&p?.format==='defense-policy-v1')||
      (head==='damage'&&p?.format==='defense-policy-v2');
    check(compatible&&p.reward==='clear-sqrt-cost-v1','请选择训练目录中的 policy.json。');
    check(p.featureVersion===features.version&&Array.isArray(p.featureNames)&&
      p.featureNames.length===features.names.length&&p.featureNames.every((name,i)=>name===features.names[i]),
      '特征版本或顺序不一致，请用同一版训练器重新导出。');
    check(['bandit','supervised'].includes(p.config?.algorithm)&&positive(p.bestEpoch)&&
      positive(p.epochs)&&p.bestEpoch<=p.epochs,'训练参数不完整。');
    check(Array.isArray(p.layers)&&p.layers.length>=2&&p.layers.length<=4,'模型需要 1 至 3 个隐藏层。');
    let width=features.names.length;
    for(const layer of p.layers){
      const size=layer?.b?.length;
      check(positive(size)&&size<=256&&vector(layer.b,size)&&Array.isArray(layer.w)&&
        layer.w.length===width&&layer.w.every(row=>vector(row,size)),'权重形状或数值无效。');
      width=size;
    }
    check(width===1,'输出层必须是标量。');
    const seen=new Set();
    for(const key of ['train','validation','test']){
      const list=p.attacks?.[key];
      check(positive(p.contexts?.[key])&&Array.isArray(list)&&list.length>0&&list.length<=ids.size,
        '缺少训练、验证或测试划分。');
      for(const card of list){
        check(ids.has(card)&&!seen.has(card),'进攻牌划分有重复或未知卡牌。');
        seen.add(card);
      }
    }
    check(p.test?.contexts===p.contexts.test&&[p.test.model,p.test.random,p.test.oracle].every(m=>
      m&&number(m.meanDamage)&&m.meanDamage>=0&&m.meanDamage<=3052&&number(m.zeroRate)&&
      m.zeroRate>=0&&m.zeroRate<=1&&number(m.meanReward)),'模型评估信息不完整。');
    return p;
  }

  function predict(model,x){
    // Node-generated rows are stored as float32 by the training reader.
    let h=x.map(Math.fround);
    for(let i=0;i<model.layers.length;i++){
      const {w,b}=model.layers[i], y=b.slice();
      for(let j=0;j<h.length;j++)for(let k=0;k<y.length;k++)y[k]+=h[j]*w[j][k];
      if(i<model.layers.length-1)for(let k=0;k<y.length;k++)y[k]=Math.max(0,y[k]);
      h=y;
    }
    // Match Python inference. The damage head predicts the bounded damage
    // term only, so subtract known cost once, after clipping the raw output.
    if(model.format==='defense-policy-v2'){
      const cost=Math.round(10*x[features.names.indexOf('defense_cost')]);
      return Math.max(-1,Math.min(1,h[0]))-0.03*cost;
    }
    return h[0];
  }

  // A policy sees static inputs only. Rule results separately define supported examples
  // and provide a post-hoc comparison on that same set.
  const utility=(damage,cost)=>(damage===0?1:-Math.sqrt(damage/3052))-0.03*cost;
  const known=r=>r.time!=null&&(r.status==='clear'||r.status==='leak');
  function compare(model,a,options,base,items){
    if(!known(base)||a==='Mirror'||a==='Clone'||(a==='Spirit Empress'&&options.attackGround))
      return {reason:'这类进攻缺少完整的单防时序或需要额外条件。仅展示下方规则推算。'};
    if((options.gap??3.5)!==3.5||options.approach!=null||options.charged||options.compact===false)
      return {reason:'模型使用默认 3.5 格、自动到塔时间、聚拢且未冲锋的条件。恢复这些条件后可比较。'};
    if(base.time<options.delay)return {reason:'不出牌时，这一波在守牌生效前就已结束。试试提前生效。'};
    const split=['train','validation','test'].find(key=>model.attacks[key].includes(a));
    if(!split)return {reason:'这个模型的数据中没有这张进攻牌，请以规则推算为准。'};
    const candidates=items.filter(({id,r})=>!['Clone','Mirror'].includes(id)&&known(r)&&
      r.effectiveDelay!=null&&!(id==='Spirit Empress'&&options.defenseGround));
    if(!candidates.length)return {reason:'可选牌均缺少可用结果。可以切换到全部卡牌查看。'};
    const ranked=[{id:null,r:base},...candidates].map(({id,r})=>{
      const cost=id?duel.get(id).cost:0;
      const score=predict(model,features.encode(a,id,options));
      return {id,score,cost,damage:r.damage,reference:utility(r.damage,cost)};
    });
    ranked.sort((x,y)=>y.score-x.score);
    const best=ranked.reduce((p,c)=>c.reference>p.reference?c:p);
    return {ranked,best,split,excluded:items.length-candidates.length};
  }
  return {validate,predict,compare,utility,limit};
});
