// Uniform timing error on an existing 0.1 s sweep. No additional duels are run.
(function(root,factory){
  if(typeof module!=='undefined'&&module.exports)module.exports=factory();
  else root.DefenseRobustness=factory();
})(globalThis,function(){
  'use strict';
  const last=40;
  const inRange=(x,max)=>Number.isInteger(x)&&x>=0&&x<=max;

  function summarize(points,tick,radius){
    // At the selected cursor, condition on delays within the observed grid.
    // Do not assign extra probability to 0 or 4 seconds by clamping each draw.
    const start=Math.max(0,tick-radius),end=Math.min(last,tick+radius),n=end-start+1;
    let zero=0,sum=0,worst=0;
    for(let i=start;i<=end;i++){
      const p=points[i];
      if(!p||!Number.isFinite(p.effectiveDelay)||p.effectiveDelay<0||p.effectiveDelay>4||
        !Number.isSafeInteger(p.damage)||p.damage<0||p.damage>3052||
        p.status!==(p.damage===0?'clear':'leak')||
        (p.delay!==undefined&&p.delay!==i/10))return null;
      if(p.damage===0)zero++;
      sum+=p.damage;
      worst=Math.max(worst,p.damage);
    }
    return {tick,start,end,n,zero,zeroRate:zero/n,mean:sum/n,worst};
  }

  function analyze(points,tick,radius){
    if(!Array.isArray(points))throw TypeError('时机结果必须是数组。');
    if(points.length!==0&&points.length!==last+1)throw RangeError('需要完整的 41 档时机结果。');
    if(!inRange(tick,last)||!inRange(radius,5))throw RangeError('时机和误差档数必须是范围内的整数。');
    if(!points.length)return {current:null,best:null};
    const current=summarize(points,tick,radius);
    // Only compare full, equally sized windows. Break ties by how little the
    // player needs to adjust their current timing, then favor the earlier one.
    const compare=(a,b)=>b.zeroRate-a.zeroRate||a.worst-b.worst||a.mean-b.mean||
      Math.abs(a.tick-tick)-Math.abs(b.tick-tick)||a.tick-b.tick;
    let best=null;
    for(let i=radius;i<=last-radius;i++){
      const candidate=summarize(points,i,radius);
      if(candidate&&(!best||compare(candidate,best)<0))best=candidate;
    }
    return {current,best};
  }
  return {analyze};
});
