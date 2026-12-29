// Four independent quiz prompts share an elixir budget, four-card hand and tower HP.
// Only inference runs here. The trainer and target updates live entirely in Python.
(function(root,factory){
  if(typeof module!=='undefined'&&module.exports)
    module.exports=factory(require('./duel'),require('./features'),require('./policy'));
  else root.DefenseSeries=factory(root.Duel,root.DefenseFeatures,root.DefensePolicy,root.DefenseSequenceExample,root.DefenseSequenceIntensive);
})(globalThis,function(duel,features,policy,bundled,intensive){
  'use strict';
  const H=4,HP=duel.tower.hp,ids=new Set(duel.cards.map(c=>c.id));
  const names=[...features.names,'hp_left','elixir','rounds_left','income','unspent','overflow',
    'hand_cost','draw_cost',...Array.from({length:8},(_,i)=>'hand_'+i)];
  const check=(condition,message)=>{if(!condition)throw Error(message);};
  const known=id=>ids.has(id)&&id!=='Mirror'&&id!=='Clone'&&Number.isInteger(duel.get(id).cost);
  const usable=r=>r.time!=null&&(r.status==='clear'||r.status==='leak');
  const count=n=>Number.isSafeInteger(n)&&n>0;
  const vector=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(x=>Number.isFinite(x)&&Math.abs(x)<10000);
  const chance=n=>Number.isFinite(n)&&n>=0&&n<=1;
  function validate(m){
    check(m?.format==='defense-sequence-v1'&&m.config?.algorithm==='double-dqn'&&m.horizon===H,
      '请选择连续防守的 Double DQN 模型。');
    check(m.featureVersion===features.version&&Array.isArray(m.featureNames)&&
      m.featureNames.length===names.length&&m.featureNames.every((v,i)=>v===names[i]),'模型的特征版本或顺序不一致。');
    check(Array.isArray(m.deck)&&m.deck.length===8&&new Set(m.deck).size===8&&m.deck.every(known),
      '模型卡组须有八张不同的基础卡。');
    const seen=new Set();
    for(const part of ['train','validation','test']){
      const cards=m.attacks?.[part];
      check(Array.isArray(cards)&&cards.length&&cards.length<=ids.size,'请核对模型的进攻牌划分。');
      for(const id of cards){
        check(known(id)&&!seen.has(id),'进攻牌未知或分组重复。');
        seen.add(id);
      }
    }
    const {gamma,hidden}=m.config;
    check(chance(gamma)&&count(m.bestEpoch)&&count(m.epochs)&&m.bestEpoch<=m.epochs,'模型训练参数无效。');
    check(Array.isArray(hidden)&&hidden.length>=1&&hidden.length<=3&&hidden.every(n=>count(n)&&n<=256)&&
      Array.isArray(m.layers)&&m.layers.length===hidden.length+1,'模型网络尺寸不兼容。');
    let width=names.length;
    for(const [i,size] of [...hidden,1].entries()){
      const layer=m.layers[i];
      check(vector(layer?.b,size)&&Array.isArray(layer.w)&&layer.w.length===width&&
        layer.w.every(v=>vector(v,size)),'权重含无效数值或维度不正确。');
      width=size;
    }
    check(count(m.test?.episodes)&&['model','random','greedy','pass'].every(k=>{
      const r=m.test[k];
      return r&&chance(r.survivalRate)&&chance(r.cleanRate)&&r.cleanRate<=r.survivalRate&&
        Number.isFinite(r.meanReturn)&&Math.abs(r.meanReturn)<100&&Number.isFinite(r.meanDamage)&&
        r.meanDamage>=0&&r.meanDamage<=HP&&Number.isFinite(r.meanCost)&&r.meanCost>=0&&r.meanCost<=40;
    }),'留出评估缺失或数值无效。');
    return m;
  }

  // Identification and masking happen outside the network. Each legal action
  // uses the same observation, without any actual outcome or later attack.
  function choices(model,state,wave){
    const {hp,elixir,step,order}=state,{attack,delay,income}=wave;
    const cards=order.map(i=>model.deck[i]),hand=cards.slice(0,4);
    const handCost=hand.reduce((v,id)=>v+duel.get(id).cost,0);
    const drawCost=duel.get(cards[4]).cost;
    const flags=model.deck.map(id=>+hand.includes(id));
    const options={delay,towers:1,pull:true};
    return [null,...hand].map((id,action)=>{
      const cost=id===null?0:duel.get(id).cost;
      const x=[...features.encode(attack,id,options),hp/HP,elixir/10,(H-step)/H,income/10,
        (elixir-cost)/10,Math.max(0,elixir-cost+income-10)/10,handCost/40,drawCost/10,...flags];
      const result=duel.calculate(attack,id,options);
      const reason=!usable(result)?'需复核':id!==null&&result.effectiveDelay==null?'未生效':cost>elixir?'费用不足':'';
      const legal=!reason;
      const damage=legal?Math.min(hp,result.damage):null;
      const score=legal?policy.predict(model,x):null;
      const reward=legal?policy.utility(damage,cost)-Number(damage===hp):null;
      return {action,id,cost,x,legal,reason,score,damage,reward};
    });
  }
  function best(list){
    return list.reduce((a,b)=>b.legal&&(!a||b.score>a.score)?b:a,null);
  }
  function advance(state,wave,item){
    check(state.hp>0&&state.step<H&&item?.legal&&item.cost<=state.elixir,'本次选牌无效。');
    const order=state.order.slice(),slot=item.action-1;
    if(slot>=0){
      const played=order[slot];
      order[slot]=order.splice(4,1)[0];
      order.push(played);
    }
    const hp=state.hp-item.damage,step=state.step+1;
    const income=hp&&step<H?wave.income:0;
    return {hp,elixir:Math.min(10,state.elixir-item.cost+income),step,order};
  }

  function exercise(model,random=Math.random,scope='test'){
    const pick=n=>Math.floor(random()*n);
    const order=model.deck.map((_,i)=>i);
    for(let i=7;i>0;i--){
      const j=pick(i+1);
      [order[i],order[j]]=[order[j],order[i]];
    }
    const start={hp:HP,elixir:4+pick(7),step:0,order};
    const pool=[];
    check(scope==='test'||scope==='all','未知的题目范围。');
    const {test,train,validation}=model.attacks;
    for(const attack of scope==='test'?test:[...train,...validation,...test]){
      const base=duel.calculate(attack,null,{towers:1});
      check(usable(base),'模型题库包含无法计算的进攻牌。');
      pool.push({attack,last:Math.min(40,Math.floor(10*base.time+1e-8))});
    }
    check(pool.length,'模型的留出组中没有可用的进攻牌。');
    const allowed=new Map();
    function valid(attack,delay){
      const key=attack+'/'+delay;
      if(!allowed.has(key)){
        let n=0;
        for(const id of model.deck){
          const r=duel.calculate(attack,id,{towers:1,pull:true,delay});
          if(usable(r)&&r.effectiveDelay!=null&&++n>=4)break;
        }
        allowed.set(key,n>=4);
      }
      return allowed.get(key);
    }
    function draw(step){
      const income=step===H-1?0:1+pick(4);
      // Sample the attack first. The first valid tick in a random permutation
      // is uniform on the feasible grid, and needs at most 41 checks.
      const {attack,last}=pool[pick(pool.length)];
      const ticks=Array.from({length:last+1},(_,i)=>i);
      while(ticks.length){
        const delay=ticks.splice(pick(ticks.length),1)[0]/10;
        if(valid(attack,delay))return {attack,delay,income};
      }
      throw Error('无法抽到至少四张守牌可计算的情境，请核对卡组和留出进攻牌。');
    }
    return {start,waves:Array.from({length:H},(_,step)=>draw(step))};
  }

  const label=id=>id===null?'不出牌':duel.get(id).name;
  const percent=value=>(100*value).toFixed(1)+'%';
  const signed=value=>(value>=0?'+':'')+value.toFixed(2);
  const line=(who,item)=>`<div><strong>${who}　${label(item.id)}</strong>
    <span>塔伤 ${item.damage} · ${item.cost} 费 · 即时回报 ${signed(item.reward)}</span></div>`;
  function mount(panel){
    if(panel.querySelector('[data-seq="quiz"]'))return;
    panel.innerHTML=`<div class="seq-layout">
      <article class="seq-focus" data-seq="quiz"></article>
      <aside class="seq-notes">
        <section>
          <div class="seq-scope" role="group" aria-label="选择题库并开始新练习">
            <button type="button" data-seq="test"></button>
            <button type="button" data-seq="all"></button>
          </div>
          <p>切换题库会开始新题。练习不写入模型评估。</p>
          <div data-seq="record" aria-label="本组记录"></div>
        </section>
        <section>
          <div data-seq="model"></div>
          <div class="seq-tools">
            <button type="button" class="ghost" data-seq="import">导入模型</button>
            <button type="button" class="plain" data-seq="reset">恢复内置</button>
            <input type="file" hidden accept=".json,application/json" data-seq="file">
          </div>
          <p>切换权重会开始新题。模型只在当前页面生效。</p>
          <p data-seq="note" role="status"></p>
        </section>
      </aside>
    </div>`;
    const el=k=>panel.querySelector('[data-seq="'+k+'"]');
    let model,session,state,list,answered,history,scope,version=0;
    // The shadow policy sees the very same legal actions before the user's play.
    // A custom deck or split should never be compared against the bundled one.
    const extra=intensive&&bundled&&intensive.bankDigest===bundled.bankDigest&&
      JSON.stringify(intensive.deck)===JSON.stringify(bundled.deck)&&
      JSON.stringify(intensive.attacks)===JSON.stringify(bundled.attacks)&&
      intensive.config.gamma===bundled.config.gamma?validate(intensive):null;
    function load(m,mode='test'){
      const next=exercise(validate(m),Math.random,mode);
      model=m;session=next;scope=mode;
      const {train,validation,test}=model.attacks;
      el('test').textContent='留出 '+test.length+' 种';
      el('all').textContent='全部 '+(train.length+validation.length+test.length)+' 种';
      for(const k of ['test','all'])el(k).setAttribute('aria-pressed',String(scope===k));
      const report=m.test;
      const size=Number.isSafeInteger(m.config.episodes)&&m.config.episodes>0?
        '每轮 '+m.config.episodes.toLocaleString('zh-CN')+' 组 · ':'';
      el('model').innerHTML=`<h3>${m===bundled?'内置':'自训'} Double DQN</h3>
        <p>${size}共 ${m.epochs} 轮，选用第 ${m.bestEpoch} 轮 · 折扣系数 ${m.config.gamma}</p>
        <p>${m===bundled?'合成留出组':'导入文件自报的留出组'} · ${report.episodes} 组的保塔率分别为模型 ${percent(report.model.survivalRate)}、单波贪心 ${percent(report.greedy.survivalRate)}、随机 ${percent(report.random.survivalRate)}。模型整组无伤率为 ${percent(report.model.cleanRate)}。</p>`;
      if(m===bundled&&extra)el('model').innerHTML+=
        `<p>同题对照 · 加练模型训练 ${extra.epochs} 轮，选用第 ${extra.bestEpoch} 轮，留出组保塔率 ${percent(extra.test.model.survivalRate)}。答题后显示两份模型的选择。</p>`;
      el('reset').disabled=m===bundled;
      restart();
    }
    function restart(){
      history=[];
      ask(session.start);
    }
    function ask(s){
      state=s;
      answered=false;
      list=choices(model,state,session.waves[state.step]);
      render();
    }
    function reply(action){
      const user=list[action];
      if(answered||!user?.legal)return;
      const wave=session.waves[state.step];
      const after=advance(state,wave,user);
      const other=model===bundled&&extra?best(list.map(option=>option.legal?
        {...option,score:policy.predict(extra,option.x)}:option)):null;
      history.push({wave,user,ai:best(list),other,after});
      answered=true;
      render();
    }
    function render(){
      const wave=session.waves[state.step],last=history.at(-1),round=state.step+1;
      const current=answered?last.after:state;
      const done=!current.hp||current.step===H;
      const spent=history.reduce((v,r)=>v+r.user.cost,0);
      const total=history.reduce((v,r,i)=>v+r.user.reward*model.config.gamma**i,0);
      const progress=Array.from({length:H},(_,i)=>`<i class="${i<history.length?'past':i===state.step?'now':''}"></i>`).join('');
      const option=item=>`<button type="button" data-pick="${item.action}" ${answered||!item.legal?'disabled':''}
        class="${answered&&last.user===item?'picked':''}"><b>${label(item.id)}</b>
        <span>${item.cost} 费${item.reason?' · '+item.reason:''}</span></button>`;
      let feedback='';
      if(answered){
        const {ai,user,after,other}=last;
        const tax=state.elixir-user.cost;
        feedback=`<div class="seq-feedback" role="status">
          ${line('你的选择',user)}${other?line('标准模型',ai)+line('加练模型',other):
            ai===user?'<p>模型也选了这一手。</p>':line('模型首选',ai)}
          <p>${other?'标准模型':'模型'}首选的 Q 值为 ${signed(ai.score)}，根据你出牌前的手牌和资源估计剩余各波的折扣回报。每波按你的选择结算。</p>
          <strong>${done?(!after.hp?'塔血已耗尽，练习提前结束。':'四波已完成。'):'下波可用 '+after.elixir+' 费，回复 '+(after.elixir-tax)+' 费'+(tax+wave.income>10?'，溢出 '+(tax+wave.income-10)+' 费。':'。')}
          塔血剩余 ${after.hp}。</strong>
        </div>`;
      }
      const group=model.attacks.test.includes(wave.attack)?'留出组':model.attacks.train.includes(wave.attack)?'训练组':'验证组';
      el('quiz').innerHTML=`<header>
          <div class="seq-top"><span>连续防守　/　第 ${round} 波，共 4 波</span><div class="seq-steps">${progress}</div></div>
          <h1>${label(wave.attack)} <small>${duel.get(wave.attack).cost} 费 · ${group}</small></h1>
          <p>11 级 · 单塔支援 · 允许建筑拉扯 · 生效延迟 ${wave.delay.toFixed(1)} 秒</p>
        </header>
        <div class="seq-body">
          <div class="seq-meta">
            <div>出牌前圣水<b>${state.elixir} / 10</b></div>
            <div>出牌前塔血<b>${state.hp}</b></div>
            <div>下一张牌<b>${label(model.deck[state.order[4]])}</b></div>
          </div>
          <h2>${answered?'本波选择':'你会怎么防？'}</h2>
          <p>${wave.income?'本波后可回复 '+wave.income+' 费，最多存 10 费。':'最后一波，不再回费。'}出牌后抽一张，不出牌则手牌不变。</p>
          <div class="seq-options">${list.slice(1).map(option).join('')}${option(list[0])}</div>
          ${feedback}
          <div class="seq-tools">
            <button type="button" class="plain" data-op="retry">重做本组</button>
            <button type="button" class="${done?'primary':'plain'}" data-op="new">换一组</button>
            ${answered&&!done?'<button type="button" class="primary" data-op="next">下一波 →</button>':''}
          </div>
          <details><summary>规则与计分</summary><p>从模型留出组抽取四次独立的单防题，每波至多出一张牌。塔血、费用与手牌跨波保留，单位不保留。灰色选项因费用不足、未生效或结果需复核而排除。</p>
          <p>无伤得 1 分，有伤扣除本次塔伤占满血比例的平方根。每费再扣 0.03 分，塔血归零额外扣 1 分并结束。每波回报按折扣系数逐次累乘后求和。</p></details>
        </div>`;
      el('record').innerHTML=`<h3>${done?'本组小结':'本组记录'}</h3>
        <p>累计塔伤 ${HP-current.hp} · 已花 ${spent} 费</p>
        <div class="seq-score">折扣回报 <b>${signed(total)}</b></div>
        ${history.length?'<ol>'+history.map(({wave,user})=>`<li><strong>${label(wave.attack)} → ${label(user.id)}</strong>
        <p>${wave.delay.toFixed(1)} 秒 · ${user.cost} 费 · 塔伤 ${user.damage}</p></li>`).join('')+'</ol>':
          '<p>先做判断，再看同一局面下的模型选择。每波只展示当前已知条件。</p>'}
        ${done?'<strong>'+(current.hp===HP?'整组无伤':current.hp?'守完四波':'第 '+history.length+' 波耗尽塔血')+'</strong>':''}`;
    }
    el('quiz').onclick=e=>{
      const b=e.target.closest('button');
      if(!b||b.disabled)return;
      const op=b.dataset.op;
      if(op==='retry')restart();
      else if(op==='new'){
        try{load(model,scope);}
        catch(error){el('note').textContent=error.message;}
      }else if(op==='next'){
        const next=history.at(-1)?.after;
        if(answered&&next?.hp>0&&next.step<H)ask(next);
      }else if(b.dataset.pick!=null)reply(Number(b.dataset.pick));
    };
    for(const k of ['test','all'])el(k).onclick=()=>{
      if(k===scope||!model)return;
      version++;
      try{load(model,k);el('note').textContent='';}
      catch(e){el('note').textContent=e.message;}
    };
    el('reset').onclick=()=>{version++;load(bundled);el('note').textContent='已恢复内置模型。';};
    el('import').onclick=()=>el('file').click();
    el('file').onchange=async()=>{
      const file=el('file').files?.[0];
      if(!file)return;
      el('file').value='';
      const id=++version;
      try{
        check(file.size<=policy.limit,'模型文件超过 5 MiB。');
        const text=await file.text();
        if(id!==version)return;
        load(JSON.parse(text));
        el('note').textContent='已载入连续防守模型。';
      }catch(e){
        if(id===version)el('note').textContent='未更换模型。'+(e instanceof SyntaxError?'请检查 JSON 格式。':e.message);
      }
    };
    try{load(bundled);}
    catch(e){el('note').textContent='内置模型不可用。'+e.message;}
  }
  return {validate,choices,best,advance,exercise,mount,names};
});
