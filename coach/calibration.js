// A replay annotation is one labelled action. Several actions may share a match.
(function(root,factory){
  if(typeof module!=='undefined'&&module.exports)module.exports=factory(require('./duel'));
  else root.DefenseCalibration=factory(root.Duel);
})(globalThis,function(duel){
  'use strict';
  const MAX=500,format='defense-calibration-v1';
  const cards=new Set(duel.cards.map(c=>c.id).filter(id=>id!=='Mirror'&&id!=='Clone'));
  const identifier=s=>typeof s==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,47}$/.test(s);
  const check=(ok,message)=>{if(!ok)throw new Error(message);};
  function exact(obj,keys){
    if(!obj||typeof obj!=='object'||Array.isArray(obj))return false;
    const proto=Object.getPrototypeOf(obj);
    return (!proto||!Object.getPrototypeOf(proto))&&Reflect.ownKeys(obj).length===keys.length&&
      keys.every(k=>Object.hasOwn(obj,k));
  }

  function normalize(record){
    check(exact(record,['id','match','attack','defense','options','observed']),
      '单防记录缺少字段或包含额外信息。');
    const {id,match,attack,defense,options,observed}=record;
    check(identifier(id)&&identifier(match),
      '样本与对局编号须为 1 至 48 位，以英文字母或数字开头，可包含点、下划线和短横线。');
    check(cards.has(attack)&&cards.has(defense),'请选择目录中的基础卡，暂不支持镜像或克隆。');
    check(Number.isInteger(observed)&&observed>=0&&observed<=duel.tower.hp,
      '请记录实际塔伤，范围为 0 至 3052 的整数。');
    check(exact(options,['delay','towers','pull','gap','approach','compact','charged']),
      '请使用单防页的七项基础条件，不支持额外形态。');
    const {delay,towers,pull,gap,approach,compact,charged}=options;
    check(Number.isFinite(delay)&&delay>=0&&delay<=4&&delay===Math.round(delay*10)/10,
      '生效延迟须为 0 至 4 秒，步长 0.1 秒。');
    check([0,1,2].includes(towers)&&[0,2,3.5,5,7].includes(gap)&&
      [null,0,1,2,3,4,5,6,8].includes(approach)&&[pull,compact,charged].every(x=>typeof x==='boolean'),
      '请核对塔数、接敌距离、到塔时间及三个开关。');
    return {id,match,attack,defense,options:{delay,towers,pull,gap,approach,compact,charged},observed};
  }

  function validated(records){
    check(Array.isArray(records)&&records.length<=MAX,'请选择记录列表，最多 500 条。');
    const ids=new Set();
    return Array.from(records,(record,i)=>{
      let r;
      try{r=normalize(record);}
      catch(error){throw new Error('第 '+(i+1)+' 条记录 · '+error.message);}
      check(!ids.has(r.id),'第 '+(i+1)+' 条记录的样本编号重复。');
      ids.add(r.id);
      return r;
    });
  }
  function pack(records){return {format,records:validated(records)};}
  function unpack(obj){
    check(exact(obj,['format','records'])&&obj.format===format,'请选择单防校准导出的 v1 JSON 文件。');
    return validated(obj.records);
  }

  // Grid indices are expressed in tenths. All offsets are scored on the same rows.
  const center=5,shifts=Array.from({length:11},(_,i)=>i-center);
  function predictions({attack,defense,options},cache){
    const start=Math.round(options.delay*10),damages=[];
    for(const shift of shifts){
      const tick=Math.max(0,Math.min(duel.delaySteps,start+shift));
      const settings={...options,delay:tick/10};
      const key=JSON.stringify([attack,defense,settings]);
      if(!cache.has(key)){
        const r=duel.calculate(attack,defense,settings);
        const known=r.time!=null&&(r.status==='clear'||r.status==='leak')&&Number.isFinite(r.damage);
        cache.set(key,known?r.damage:null);
      }
      const damage=cache.get(key);
      if(damage===null)return {reason:(tick/10).toFixed(1)+' 秒档无完整时序或需复核，整条不参与拟合与评估。'};
      damages.push(damage);
    }
    return {damages};
  }

  // Absolute errors are additive. Subtracting one match removes all its labels
  // without re-running the solver or recomputing the entire grid for each fold.
  function winner(totals,heldOut){
    let best=center,min=Infinity;
    for(let i=0;i<shifts.length;i++){
      const loss=totals[i]-(heldOut?heldOut[i]:0);
      // Ascending order retains the negative offset for a ±k tie.
      if(loss<min||(loss===min&&Math.abs(shifts[i])<Math.abs(shifts[best]))){
        best=i;
        min=loss;
      }
    }
    return best;
  }
  function metrics(samples,key){
    let sum=0,absolute=0,squared=0,predictedZero=0,falseSafe=0;
    const n=samples.length;
    if(!n)return null;
    for(const {row,observed} of samples){
      const err=row[key]-observed;
      sum+=err;
      absolute+=Math.abs(err);
      squared+=err*err;
      if(row[key]===0){
        predictedZero++;
        if(observed>0)falseSafe++;
      }
    }
    return {n,mae:absolute/n,rmse:Math.sqrt(squared/n),bias:sum/n,predictedZero,falseSafe,
      falseSafeRate:predictedZero?falseSafe/predictedZero:null};
  }

  function analyze(records){
    const totals=shifts.map(()=>0),groups=new Map(),cache=new Map(),samples=[];
    const rows=validated(records).map(record=>{
      const {id,match,observed}=record;
      const {damages,reason=''}=predictions(record,cache);
      const row={id,baseline:null,fit:null,cv:null,cvShift:null,reason};
      if(!damages)return row;
      if(!groups.has(match))groups.set(match,shifts.map(()=>0));
      const errors=groups.get(match);
      damages.forEach((damage,i)=>{
        const loss=Math.abs(damage-observed);
        errors[i]+=loss;
        totals[i]+=loss;
      });
      row.baseline=damages[center];
      samples.push({row,damages,match,observed});
      return row;
    });
    const count=rows.length,usable=samples.length,matches=groups.size;
    const best=winner(totals),folds=new Map();
    if(matches>=2){
      for(const [match,errors] of groups)folds.set(match,winner(totals,errors));
    }
    for(const {row,match,damages} of samples){
      row.fit=damages[best];
      if(folds.has(match)){
        const index=folds.get(match);
        row.cvShift=shifts[index];
        row.cv=damages[index];
      }
    }
    return {count,usable,matches,excluded:count-usable,shift:usable?shifts[best]:null,
      baseline:metrics(samples,'baseline'),fit:metrics(samples,'fit'),
      cv:matches>=2?metrics(samples,'cv'):null,rows,
      curve:usable?shifts.map((shift,i)=>({shift,mae:totals[i]/usable})):[]};
  }

  return {MAX,normalize,analyze,pack,unpack};
});
