// Blind practice uses only resolved outcomes of the existing single-card calculator.
(function(root,factory){
  if(typeof module!=='undefined'&&module.exports)module.exports=factory(require('./duel'));
  else root.DefenseChallenge=factory(root.Duel);
})(globalThis,function(duel){
  'use strict';
  const resolved=r=>r.time!=null&&(r.status==='clear'||r.status==='leak');
  const defenders=duel.cards.filter(c=>Number.isInteger(c.cost)&&c.cost<=6);
  const compare=(a,b)=>a.damage-b.damage||a.cost-b.cost;
  const best=q=>q.options.reduce((a,b)=>compare(a,b)<=0?a:b);
  function mix(items,random){
    const copy=items.slice();
    for(let i=copy.length-1;i>0;i--){
      const j=Math.floor(random()*(i+1));
      [copy[i],copy[j]]=[copy[j],copy[i]];
    }
    return copy;
  }

  let pool;
  function createRound(random=Math.random){
    // Draw attacks without replacement. Keep exact timing and hand for retries.
    // Two heavy attacks only finish within the calculator's horizon under two towers.
    pool??=duel.cards.map(c=>{
      const single=duel.calculate(c.id,null);
      return resolved(single)?{...single,towers:1}:{...duel.calculate(c.id,null,{towers:2}),towers:2};
    }).filter(resolved);
    let remaining=mix(pool,random);
    return function draw(){
      if(!remaining.length)remaining=mix(pool,random);
      const {attack,time,damage,towers}=remaining.pop();
      const delay=Math.floor(random()*(1+Math.min(25,Math.floor(time*10))))/10;
      const pull=random()<0.75;
      const options=[];
      for(const card of mix(defenders,random)){
        const r=duel.calculate(attack.id,card.id,{delay,pull,towers});
        if(!resolved(r)||r.effectiveDelay==null)continue;
        options.push({id:card.id,name:card.name,damage:r.damage,cost:r.defense.cost});
        if(options.length===4)break;
      }
      if(options.length!==4)throw Error('无法生成四张有效手牌');
      options.push({id:null,name:'不出牌',damage,cost:0});
      return {attack,delay,pull,towers,options};
    };
  }

  function retry(q,random=Math.random){
    return {...q,options:[...mix(q.options.slice(0,4),random),q.options[4]]};
  }

  function insight(q,pick){
    const target=best(q);
    const choice=q.options[pick];
    const correct=choice&&compare(choice,target)===0;
    const heading=!choice?'超时':correct?'选对了':'再看一次';
    const winner=correct?choice:target;
    let text=winner.name+' · 塔伤 '+winner.damage+' · 花 '+winner.cost+' 费。';
    if(winner.cost===0)text+=winner.damage?'交牌也不能减少更多塔伤。':'公主塔就能解，不用交牌。';
    else {
      const delta=q.attack.cost-winner.cost;
      if(!winner.damage&&delta>0&&q.options[4].damage>0)text+='无伤赚 '+delta+' 费。';
      if(choice&&!correct)text+=choice.damage>winner.damage?
        '比你的选择少掉 '+(choice.damage-winner.damage)+' 点塔血。':
        '同样的塔伤，能省 '+(choice.cost-winner.cost)+' 费。';
      const later=duel.calculate(q.attack.id,winner.id,{delay:(Math.round(q.delay*10)+1)/10,pull:q.pull,towers:q.towers});
      if(resolved(later)&&later.effectiveDelay!=null)
        text+='这张牌晚 0.1 秒生效，预计塔伤'+(later.damage===winner.damage?'仍为 ':'变为 ')+later.damage+'。';
    }
    return '<strong>'+heading+'</strong>　'+text;
  }

  const $=id=>document.getElementById('ch'+id);
  let mounted=false,phase='idle',timer,deadline,left;
  let draw,question,size,limit,answered,hits,timeouts,review,missed=[];
  let leaks,extraDamage,overpays,extraCost;
  function render(pick){
    const reveal=phase==='feedback',target=best(question);
    $('Hand').innerHTML=question.options.map((item,i)=>{
      const top=reveal&&compare(item,target)===0;
      const tag=top?(i===pick?'选中 · 最优':'最优'):i===pick?'你的选择':'';
      return '<button class="choice '+(top?'good':i===pick?'bad':'')+'" data-pick="'+i+'" '+(reveal?'disabled':'')+'>'+
        '<span class="idx">'+(i===4?0:i+1)+'</span><span><strong>'+item.name+' · '+item.cost+' 费</strong>'+
        (reveal?'<small>'+tag+'　塔伤 '+item.damage+'</small>':'')+'</span></button>';
    }).join('');
  }
  function grade(pick){
    if(phase!=='asking')return;
    if(limit&&performance.now()>=deadline)pick=-1;
    clearInterval(timer);
    phase='feedback';
    answered++;
    const target=best(question),choice=question.options[pick];
    if(choice&&compare(choice,target)===0)hits++;
    else {
      missed.push(question);
      if(!choice)timeouts++;
      else if(choice.damage>target.damage){
        leaks++;
        extraDamage+=choice.damage-target.damage;
      }else{
        overpays++;
        extraCost+=choice.cost-target.cost;
      }
    }
    $('Clock').textContent='答对 '+hits+' / '+answered;
    render(pick);
    $('Feedback').innerHTML=insight(question,pick);
    $('Next').textContent=answered===size?'查看成绩 →':'下一题 →';
    $('Next').hidden=false;
    $('End').hidden=answered===size;
    $('Next').focus({preventScroll:true});
  }
  function tick(){
    left=deadline-performance.now();
    if(left<=0)return grade(-1);
    $('Clock').textContent=(Math.ceil(left/100)/10).toFixed(1)+' 秒';
  }
  function resume(){
    phase='asking';
    $('Hand').hidden=false;
    $('Resume').hidden=true;
    $('Title').focus({preventScroll:true});
    if(limit){
      deadline=performance.now()+left;
      timer=setInterval(tick,50);
      tick();
    }else $('Clock').textContent='不限时';
  }
  function pause(){
    if(phase!=='asking'||!limit)return;
    tick();
    if(phase!=='asking')return;
    clearInterval(timer);
    phase='paused';
    $('Hand').hidden=true;
    $('Clock').textContent='已暂停';
    $('Resume').hidden=false;
  }
  function ask(){
    question=draw();
    phase='asking';
    $('Setup').hidden=$('Next').hidden=true;
    $('End').hidden=false;
    $('Feedback').innerHTML='';
    $('Round').textContent=(review?'错题重练':'盲选')+'　'+(answered+1)+' / '+size;
    $('Title').textContent=question.attack.name+' · '+question.attack.cost+' 费';
    $('Details').textContent=(question.towers===1?'单塔':'双塔集火')+' · 守牌延迟 '+question.delay.toFixed(1)+' 秒生效 · 建筑'+(question.pull?'可拉扯':'不能拉扯');
    render();
    left=limit;
    window.scrollTo(0,0);
    resume();
  }
  function start(revisit){
    if(phase!=='idle'||(revisit&&!missed.length))return;
    review=revisit;
    const errors=mix(missed,Math.random);
    size=review?errors.length:Number($('Size').value);
    limit=review?0:Number($('Seconds').value)*1000;
    draw=review?()=>retry(errors.pop()):createRound();
    missed=[];
    answered=hits=timeouts=leaks=extraDamage=overpays=extraCost=0;
    ask();
  }
  function finish(){
    clearInterval(timer);
    // In a review round keep every original error that hasn't been resolved yet.
    if(review)for(let i=answered;i<size;i++)missed.push(i===answered&&phase!=='feedback'?question:draw());
    phase='idle';
    $('Setup').hidden=false;
    $('Hand').hidden=$('Resume').hidden=$('Next').hidden=$('End').hidden=true;
    $('Review').hidden=!missed.length;
    $('Review').textContent='不限时重练错题（'+missed.length+'）';
    $('Start').textContent='开始新一组';
    $('Round').textContent=review?'重练结果':'本组成绩';
    $('Clock').textContent='已完成 '+answered+' / '+size;
    $('Title').textContent=answered?'答对 '+hits+' 题 · 正确率 '+Math.round(100*hits/answered)+'%':'本次未作答';
    $('Details').textContent='答错 '+(answered-hits-timeouts)+' 题，超时 '+timeouts+' 题。'+
      (missed.length?'开始新一组会清空当前错题。':'');
    const notes=[];
    if(leaks)notes.push('有 '+leaks+' 题可以少掉塔血，合计 '+extraDamage+' 点。');
    if(overpays)notes.push('有 '+overpays+' 题可以在相同塔伤下省费，合计 '+extraCost+' 费。');
    if(timeouts)notes.push('超时题单独计数，不推算损失。');
    if(answered&&hits===answered)notes.push(review?'这批错题已经全部答对。':'本组全部答对。可以缩短限时或增加题量。');
    $('Feedback').innerHTML=notes.join(' ');
    $('Title').focus();
  }
  function next(){
    if(phase!=='feedback')return;
    if(answered===size)finish();
    else ask();
  }
  function mount(){
    if(mounted)return;
    mounted=true;
    $('Start').onclick=()=>start(false);
    $('Review').onclick=()=>start(true);
    $('End').onclick=finish;
    $('Next').onclick=next;
    $('Resume').onclick=resume;
    $('Hand').onclick=e=>{
      const button=e.target.closest('button[data-pick]');
      if(button)grade(Number(button.dataset.pick));
    };
    document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();});
    document.addEventListener('keydown',e=>{
      if(document.getElementById('challengePanel').hidden||document.getElementById('guide').open||
          e.repeat||e.altKey||e.ctrlKey||e.metaKey)return;
      if(/^[0-4]$/.test(e.key)&&phase==='asking')grade((Number(e.key)+4)%5);
      if(e.key.toLowerCase()==='n')next();
    });
  }
  return {mount,pause,createRound,retry,best,compare,insight};
});
