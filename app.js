(() => {
  'use strict';
  const { SCENARIOS, CARDS, DEFENSE, OFFENSE, HZ, REGEN, simulate, validate, cost } = window.Bastion;
  const { search } = window.BastionPlanner;
  const { makeTask, evaluate } = window.BastionResearch;
  const field = window.BastionField;
  const $ = id => document.getElementById(id);
  const glyph = window.glyph;
  const paths = {
    book: 'M12 6Q6 3 2 5V19Q6 17 12 20Q18 17 22 19V5Q18 3 12 6V20',
    graph: 'M3 3V21H21M7 16V12M12 16V6M17 16V9',
    download: 'M12 3V15M7 10L12 15 17 10M4 16V20H20V16',
    swords: 'M4 4L8 5 19 16 16 19 5 8ZM14 21L21 14M17.5 17.5L21 21M4 20L10 14M3 14L10 21M14 10L19 5 21 4 20 8 16 12',
    edit: 'M4 20L9 19 21 7 17 3 5 15ZM14 6L18 10M12 20H21',
    swap: 'M3 8H20L16 4M21 16H4L8 20',
    sliders: 'M3 7H8M12 7H21M3 17H13M17 17H21M8 5H12V9H8ZM13 15H17V19H13Z',
    undo: 'M4 4V10H10M4 10A8.5 8.5 0 1 1 5 17',
    right: 'M9 5L16 12 9 19',
    route: 'M3 6A3 3 0 1 0 9 6A3 3 0 1 0 3 6M9 6H17Q22 6 22 10Q22 13 17 13H6Q2 13 2 16Q2 19 6 19H18M16 16L19 19 16 22',
    list: 'M3 6H4M8 6H21M3 12H4M8 12H21M3 18H4M8 18H21',
    shield: 'M12 2Q16 5 21 5V11Q21 18 12 22Q3 18 3 11V5Q8 5 12 2ZM8 12L11 15 16 9',
    compare: 'M4 3V21M9 5H20V9H9ZM9 14H16V18H9Z',
    info: 'M12 2A10 10 0 1 0 12 22A10 10 0 1 0 12 2M12 7V8M12 11V17',
    x: 'M5 5L19 19M19 5L5 19', play: 'M7 4L20 12 7 20Z', pause: 'M6 5H9V19H6ZM15 5H18V19H15Z'
  };
  const icon = (id, size = 17) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" fill="${['play','pause'].includes(id)?'currentColor':'none'}" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[id]}"/></svg>`;
  document.querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = icon(el.dataset.icon,el.closest('h2') ? 20 : 16); });
  document.querySelectorAll('[data-glyph]').forEach(el => { el.innerHTML = glyph(el.dataset.glyph,27); });
  const badge = (id, side = 'blue') => `<i class="badge ${side}">${glyph(id,25)}</i>`;
  const fee = n => `<span class="fee" aria-label="${n}费">${n}</span>`;
  const coord = a => field.column(a.x) + a.y;
  const signed = value => (value>0?'+':'') + value;
  const tone = v => v>0?'positive':v<0?'negative':'';
  const fix = t => t.toFixed(1) + 's';
  const sceneByID = id => SCENARIOS.find(s=>s.id===id);
  const namePlan = list => list.map(a=>CARDS[a.id].name).join(' + ') || '不下牌';
  const state = { id:'pincer', attack:sceneByID('pincer').attack, budget:6, deck:DEFENSE.slice(),
    showRoutes:true, speed:1, frame:0, playing:false, selected:0, extra:null };
  const sceneName = () => sceneByID(state.id)?.name || '自定义进攻';
  const scenarioIcons = ['ram','brute','airship','pack','blade','flock','dart','ram'];
  const memo = new Map();
  let timer, animation, previous = 0, elapsed = 0;
  field.init($('field'),'main');

  function configuration() {
    $('title').textContent = sceneName();
    $('presets').innerHTML = SCENARIOS.map((s,i)=>
      `<button data-scene="${s.id}" aria-pressed="${state.id===s.id}">${glyph(scenarioIcons[i],21)}${s.name}</button>`).join('');
    $('attackList').innerHTML = state.attack.map(a=>
      `<div class="piece">${badge(a.id,'red')}<b>${CARDS[a.id].name}</b>${fee(CARDS[a.id].cost)}<small>${coord(a)} · ${fix(a.at)}</small></div>`).join('');
    $('budget').textContent = state.budget;
    $('less').disabled = state.budget === 1;
    $('more').disabled = state.budget === 10;
    $('energy').innerHTML = Array.from({length:10},(_,i)=>`<span class="${i<state.budget?'filled':''}"></span>`).join('');
    $('deck').innerHTML = DEFENSE.map(id=>
      `<button class="tile ${state.deck.includes(id)?'':'off'}" aria-label="调整手牌，${CARDS[id].name}" title="${CARDS[id].name} · ${CARDS[id].cost}费">${glyph(id,23)}</button>`).join('');
  }
  function update() {
    pause();
    clearTimeout(timer);
    configuration();
    state.extra = null;
    $('loading').hidden = false;
    // Keep scenario & budget changes responsive while coalescing rapid clicks.
    document.querySelectorAll('.right,.arena .controls,.arenaFoot,#save,#study,#paths').forEach(el=>{el.inert=true;});
    timer = setTimeout(()=>{
      const { attack, budget, deck } = state;
      const key = JSON.stringify({attack,budget,deck});
      if (!memo.has(key)) {
        if (memo.size>=24) memo.delete(memo.keys().next().value);
        memo.set(key, search({attack,budget,deck}));
      }
      state.summary=memo.get(key);
      choose(0);
      $('loading').hidden=true;
      document.querySelectorAll('[inert]').forEach(el=>{el.inert=false;});
    },55);
  }

  function choose(index) {
    pause();
    state.selected=index;
    const {results,analysis,tested} = state.summary;
    const entries=state.extra ? [...results,state.extra] : results;
    const current=entries[index], {plan}=current;
    state.plan=plan;
    const r=state.replay=simulate({attack:state.attack,plan,budget:state.budget,record:true});
    $('resultTitle').textContent = current.label || (index===0?'防守推荐':'当前方案');
    $('status').textContent = !r.cleared?'未清场':r.damage?'有塔伤':r.trade>0?'无伤赚费':r.trade<0?'无伤亏费':'无伤平费';
    $('status').className = r.cleared && !r.damage?'clean':'';
    $('stats').innerHTML = `<div><b class="${r.damage?'negative':''}">${r.damage}</b>双塔总伤</div><div title="对手 ${r.enemySpent} 费，我方 ${r.spent} 费"><b class="${tone(r.trade)}">${signed(r.trade)}</b>费用差</div><div><b>${r.duration.toFixed(1)}<small> s</small></b>${r.cleared?'清场用时':'推演时长'}</div>`;
    $('steps').innerHTML = plan.map((a,i)=>
      `<button class="step" data-jump="${a.at}" title="跳转到下牌时刻" ${i>=r.played?'disabled':''}><span class="at">${fix(a.at)}</span>${badge(a.id)}<b>${CARDS[a.id].name}</b>${fee(CARDS[a.id].cost)}<span class="pos">${i>=r.played?'未出牌':coord(a)}</span></button>`).join('') || '<p>只用守卫塔自动攻击，保留全部手牌。</p>';
    const notes = [];
    if (!r.cleared) notes.push('敌军尚未清空，正费差不代表防守成功。');
    else if (plan.length) {
      const deltas=plan.slice(0,r.played).map((a,i)=>({
        a, delta:simulate({attack:state.attack,plan:plan.filter((_,j)=>j!==i),budget:state.budget}).damage-r.damage
      })).sort((a,b)=>b.delta-a.delta);
      if (deltas[0]?.delta>0) notes.push(`保持其他操作不变，少下${CARDS[deltas[0].a.id].name}会多受 ${deltas[0].delta} 点塔伤。`);
    }
    $('insight').innerHTML = `<b>${analysis.type}</b> · ${analysis.reasoning.split('。')[0]}。${notes.join('')}`;
    $('trials').textContent = '推演 '+tested.toLocaleString()+' 次';
    $('alternatives').innerHTML = entries.map((p,i)=>
      `<button class="row" aria-pressed="${i===index}" data-choose="${i}"><span>${p.label ? p.label+' · ' : ''}${namePlan(p.plan)}</span><b>${p.damage}${p.cleared?'':'*'}</b><b class="${p.cleared && !p.damage?tone(p.trade):''}">${signed(p.trade)}</b></button>`).join('')+
      (entries.some(e=>!e.cleared)?'<small>* 推演结束时仍有敌军</small>':'');
    $('scrub').max=r.frames.length-1;
    field.routes($('field'),r,state.showRoutes);
    seek(0);
  }
  function addPlan(plan,label) {
    const { damage, trade, cleared }=simulate({attack:state.attack,plan,budget:state.budget});
    state.extra={plan,damage,trade,cleared,label};
    choose(state.summary.results.length);
  }
  function seek(i) {
    if (!state.replay) return;
    const r=state.replay;
    state.frame=Math.max(0,Math.min(Math.round(i),r.frames.length-1));
    const frame=r.frames[state.frame];
    field.render($('field'),r,state.frame,state.frame===0);
    $('scrub').value=state.frame;
    $('scrub').style.setProperty('--pct',100*state.frame/Math.max(1,r.frames.length-1)+'%');
    $('clock').textContent=frame.time.toFixed(1)+' / '+fix(r.duration);
    const charges = r.events.filter(e=>e.type==='deploy' && e.team==='blue' && e.at<=frame.time);
    let amount=state.budget,prev=0;
    for(const a of charges) {
      amount=Math.min(10,amount+(a.at-prev)/REGEN)-CARDS[a.id].cost;
      prev=a.at;
    }
    const balance=Math.max(0,Math.min(10,amount+(frame.time-prev)/REGEN));
    $('readout').innerHTML = glyph('tower',18) + '左塔 <b>'+frame.towers[0]+'</b> 右塔 <b>'+frame.towers[1]+'</b>　余费 '+fee(balance.toFixed(1));
  }
  function pause() {
    state.playing=false;
    cancelAnimationFrame(animation);
    $('play').innerHTML=icon('play',21);
    $('play').setAttribute('aria-label','播放');
  }
  function animate(t) {
    if(!state.playing) return;
    elapsed+=(t-previous)*state.speed*HZ/1000;
    previous=t;
    if(Math.floor(elapsed)!==state.frame) seek(Math.floor(elapsed));
    if(state.frame>=state.replay.frames.length-1) pause();
    else animation=requestAnimationFrame(animate);
  }
  function play() {
    if(!state.replay || !$('loading').hidden) return;
    if(state.playing) return pause();
    if(state.frame>=state.replay.frames.length-1) seek(0);
    state.playing=true;
    previous=performance.now();
    elapsed=state.frame;
    $('play').innerHTML=icon('pause',21);
    $('play').setAttribute('aria-label','暂停');
    animation=requestAnimationFrame(animate);
  }
  $('play').onclick=play;
  $('restart').onclick=()=>{pause();seek(0);};
  $('scrub').oninput=e=>{pause();seek(+e.target.value);};
  $('speed').onclick=()=>{
    state.speed=state.speed === 2 ? 0.5 : state.speed * 2;
    $('speed').textContent=state.speed+'×';
  };
  $('paths').onclick=()=>{
    state.showRoutes=!state.showRoutes;
    $('paths').setAttribute('aria-pressed',state.showRoutes);
    field.routes($('field'),state.replay,state.showRoutes);
  };
  $('steps').onclick=e=>{
    const b=e.target.closest('[data-jump]');
    if (b) {pause(); seek(+b.dataset.jump*HZ);}
  };
  $('alternatives').onclick=e=>{
    const b=e.target.closest('[data-choose]');
    if(b) choose(+b.dataset.choose);
  };
  $('presets').onclick=e=>{
    const b=e.target.closest('[data-scene]');
    if(!b) return;
    state.id=b.dataset.scene;
    state.attack=sceneByID(state.id).attack;
    update();
  };
  $('less').onclick=()=>{state.budget=Math.max(1,state.budget-1);update();};
  $('more').onclick=()=>{state.budget=Math.min(10,state.budget+1);update();};
  $('flip').onclick=()=>{state.attack=state.attack.map(a=>({...a,x:16-a.x}));update();};
  $('reset').onclick=()=>{state.budget=6;state.deck=DEFENSE.slice();update();};
  document.addEventListener('keydown',e=>{
    if($('modal').open || e.target.closest('button,input,select,a') || !$('loading').hidden) return;
    if(e.code==='Space') {e.preventDefault();play();}
    if(e.key==='ArrowRight'||e.key==='ArrowLeft') {e.preventDefault();pause();seek(state.frame+(e.key==='ArrowRight'?1:-1));}
  });

  function show(title,html,wide=false) {
    pause();
    $('dialogTitle').textContent=title;
    $('dialogBody').innerHTML=html;
    $('modal').classList.toggle('wide',wide);
    $('modal').showModal();
    $('modal').scrollTop=0;
  }
  const close=()=>$('modal').close();
  $('close').onclick=close;
  $('modal').onclick=e=>{if(e.target===$('modal')) close();};
  $('editDeck').onclick=$('deck').onclick=()=>{
    const selected=new Set(state.deck);
    show('调整可用手牌',`<p>点击卡牌切换是否可用。搜索和策略实验只会从选中的牌里下牌。</p>
      <div class="deckGrid">${DEFENSE.map(id=>`<button data-card="${id}" aria-pressed="${selected.has(id)}">${glyph(id,26)}${CARDS[id].name}${fee(CARDS[id].cost)}<small>${CARDS[id].tags}</small></button>`).join('')}</div>
      <div class="toolRow"><button id="applyDeck" class="primary">应用并推演</button></div>`);
    $('dialogBody').querySelectorAll('[data-card]').forEach(b=>{b.onclick=()=>{
      const id=b.dataset.card;
      if(selected.has(id)) selected.delete(id); else selected.add(id);
      b.setAttribute('aria-pressed',selected.has(id));
      $('applyDeck').disabled=!selected.size;
    };});
    $('applyDeck').onclick=()=>{state.deck=DEFENSE.filter(id=>selected.has(id));close();update();};
  };

  function editor(red) {
    const ids=red?OFFENSE:state.deck, min=red?0:7, max=red?5:14;
    let list=(red?state.attack:state.plan).map(a=>({...a})), active=0;
    show(red?'自定义进攻':'手动下牌',`<p>先选一行，再点地图中的高亮区域设置落点。也可以直接选择坐标。出牌时间精确到 0.1 秒，相邻两张至少间隔 0.5 秒。</p>
      <div class="editor"><div class="miniMap" id="miniMap"></div>
      <div><div id="entries"></div><div class="toolRow"><button id="clear">清空</button><button class="outline" id="insert">＋ 添加卡牌</button></div>
      <p id="sum"></p><div role="alert" id="editError"></div></div></div>
      <div class="toolRow"><button id="cancel">取消</button><button class="primary" id="applyPlan">${red?'重新搜索':'模拟我的方案'}</button></div>`,true);
    field.init($('miniMap'),'edit');
    const opts=(values,selected,display=v=>v)=>values.map(v=>`<option value="${v}" ${selected===v?'selected':''}>${display(v)}</option>`).join('');
    const range=(a,b)=>Array.from({length:b-a+1},(_,i)=>i+a);
    function paint() {
      field.edit($('miniMap'),list,active,red?'red':'blue');
      $('insert').disabled=ids.every(id=>list.some(a=>a.id===id));
      $('sum').textContent=(red?'对手起始 10 费':'我方起始 '+state.budget+' 费')+'，计划花费 '+cost(list)+' 费。';
      $('editError').textContent='';
      $('entries').querySelectorAll('.entry').forEach((el,i)=>el.classList.toggle('active',i===active));
    }
    function draw() {
      $('entries').innerHTML=list.map((a,i)=>`<div class="entry" data-row="${i}">
        <select aria-label="第${i+1}张卡" data-key="id">${opts(ids,a.id,id=>CARDS[id].name+' '+CARDS[id].cost)}</select>
        <input aria-label="出牌秒数" type="number" min="0" max="16" step="0.1" value="${a.at}" data-key="at">s
        <select aria-label="列" data-key="x">${opts(range(1,15),a.x,field.column)}</select>
        <select aria-label="行" data-key="y">${opts(range(min,max),a.y)}</select>
        <button aria-label="移除这张牌" data-remove="${i}">${icon('x',15)}</button></div>`).join('');
      paint();
    }
    $('entries').onclick=e=>{
      const row=e.target.closest('.entry');
      if(!row) return;
      active=+row.dataset.row;
      if(e.target.closest('[data-remove]')) {
        list.splice(active,1);
        active=Math.max(0,active-1);
        draw();
      } else paint();
    };
    $('entries').oninput=e=>{
      const key=e.target.dataset.key;
      if(!key) return;
      active=+e.target.closest('.entry').dataset.row;
      list[active][key]=key==='id'?e.target.value:e.target.value===''?NaN:+e.target.value;
      paint();
    };
    $('clear').onclick=()=>{list=[];active=0;draw();};
    $('insert').onclick=()=>{
      const id=ids.find(id=>!list.some(a=>a.id===id));
      if(!id) return;
      list.push({id,at:list.length?Math.min(16,Math.max(...list.map(a=>a.at||0))+1):0,x:red?4:8,y:red?4:10});
      active=list.length-1;
      draw();
    };
    $('miniMap').onclick=e=>{
      const {x,y}=field.cell($('miniMap'),e);
      if (!list[active]) { $('editError').textContent='请先添加卡牌。'; return; }
      if (x<1||x>15||y<min||y>max||(y===14&&(x===4||x===12))) { $('editError').textContent='请选择高亮区域内的空地。';return; }
      Object.assign(list[active],{x,y});
      draw();
    };
    $('cancel').onclick=close;
    $('applyPlan').onclick=()=>{
      const sorted=list.slice().sort((a,b)=>a.at-b.at);
      const error=validate({attack:red?sorted:state.attack,plan:red?[]:sorted,budget:state.budget});
      if(error) { $('editError').textContent=error;return; }
      close();
      if(red) {state.attack=sorted;state.id='custom';update();}
      else addPlan(sorted,'手动方案');
    };
    draw();
  }
  $('editAttack').onclick=()=>editor(true);
  $('editDefense').onclick=()=>editor(false);

  $('guide').onclick=()=>{
    const cards=(ids,team)=>ids.map(id=>{
      const c=CARDS[id];
      return `<div class="guideUnit">${badge(id,team)}<div><b>${c.name}</b> ${fee(c.cost)}　${c.tags}
        <small>${c.note}</small><small>${c.spell?'范围伤害 '+c.hit:
          '生命 '+c.hp+(c.count>1?' × '+c.count:'')+'　移速 '+c.speed+(c.hit?'　单击 '+c.hit+'　间隔 '+fix(c.interval)+'　射程 '+c.range:'')}</small></div></div>`;
    }).join('');
    show('卡牌图鉴',`<p>参数仅适用于本模型。距离按格计算，移速以格 / 秒表示。</p><h3>进攻方</h3>${cards(OFFENSE,'red')}<h3>防守方</h3>${cards([...DEFENSE,'tower'],'blue')}`);
  };
  $('rules').onclick=()=>show('模拟规则',`
    <p>目标是清掉整波进攻，保护两座塔，并用更低的费用完成防守。推荐器预先知道所有来牌。</p>
    <ul><li>两座塔各 1800 HP。每秒结算 10 次。清空最后一波、双塔全毁或到达 32 秒后停止。</li>
    <li>费用上限为 10，每 2.5 秒回复 1 费。每种牌每波至多一次，攻方起始 10 费，守方起始费用可调。</li>
    <li>攻方部署在第 0–5 行，守方部署在第 7–14 行。守方单位和建筑在下牌 0.5 秒后生效，震荡波即时生效。双方沿直线移动，地形仅用于定位。</li>
    <li>费差等于对手实际出费减我方实际出费。先看能否清场，再看塔伤、费差和耗时。没能清场时请勿把正费差当作胜利。</li>
    <li>推荐器在有限的时间与落点上搜索最多三张牌，保留不同组合。搜索可能错过更优解，手动下牌可尝试其他位置或更多张牌。</li>
    <li>开局虚线标记表示待部署或尚未生效。群体以一个带数量的标记表示，路径为存活成员的中心轨迹。点击步骤可跳转，空格控制播放，左右方向键逐帧查看。</li></ul>`);
  $('log').onclick=()=>{
    const rows=state.replay.events.map(e=>{
      const msg=e.type==='damage' ? CARDS[e.id].name+' 命中'+(e.x===4?'左':'右')+'塔，损失 '+e.amount+' HP' :
        (e.team==='red'?'对手':'我方')+' · '+CARDS[e.id].name+(e.type==='down'?' 被击破':' 部署于 '+coord(e));
      return `<tr><td><button class="link" data-time="${e.at}">${fix(e.at)}</button></td><td>${msg}</td></tr>`;
    }).join('');
    show('事件记录',`<p>点击时间回到对应画面。</p><table><tbody>${rows}</tbody></table>`);
    $('dialogBody').querySelectorAll('[data-time]').forEach(b=>{b.onclick=()=>{close();seek(+b.dataset.time*HZ);};});
  };
  $('study').onclick=()=>{
    show('策略实验 · '+sceneName(),`
      <p>对当前进攻、费用和手牌训练一张 Q 表。只允许在 0.5 秒和 2.0 秒下牌，每张牌各有左右两个固定落点，也可以跳过。各策略共享同一动作范围。</p>
      <div class="toolRow"><label>训练回合 <select id="episodes"><option>32</option><option selected>128</option><option>512</option><option>2048</option></select></label>
      <label>种子 <input type="number" id="seed" min="0" max="4294967295" value="42" style="width:82px"></label>
      <button id="train" class="primary">训练并对比</button></div><div id="experiment"></div>`);
    $('train').onclick=()=>{
      const seed=$('seed').valueAsNumber, episodes=+$('episodes').value;
      if(!Number.isInteger(seed)||seed<0||seed>0xffffffff) {
        $('experiment').textContent='种子应为 0 至 4294967295 的整数。';return;
      }
      const r=evaluate(makeTask(state,state.budget,state.deck),episodes,seed);
      const labels={pass:'不下牌',greedy:'逐步贪心',q:'Q-learning',oracle:'限定穷举'};
      const rows=Object.entries(r.policies).map(([key,p])=>
        `<tr><td>${labels[key]}</td><td>${p.cleared?p.damage:p.damage+'*'}</td><td>${signed(p.trade)}</td><td><button data-policy="${key}" class="link">回放 ↗</button></td></tr>`).join('');
      $('experiment').innerHTML=`<h3>${episodes} 回合 · 种子 ${seed}</h3><table><thead><tr><th>策略</th><th>总塔伤</th><th>费差</th><th>方案</th></tr></thead><tbody>${rows}</tbody></table>
        <p>Q-learning 在训练中访问了 ${r.trainCalls} 种不同方案，贪心需要 ${r.greedyCalls} 种，穷举覆盖 ${r.candidates} 种。星号表示未清场。</p>
        <p>这是同一任务上的训练后评估，不能衡量未知进攻下的泛化能力。主页推荐器可以搜索更多时间点、落点和第三张牌。</p>`;
      $('experiment').querySelectorAll('[data-policy]').forEach(b=>{b.onclick=()=>{
        const key=b.dataset.policy;
        close();
        addPlan(r.policies[key].plan,labels[key]);
        state.extra.experiment={key,seed,episodes};
      };});
    };
    $('train').click();
  };
  $('save').onclick=()=>{
    const {attack,deck,budget,plan,summary,replay,selected,extra}=state;
    const experiment=selected===summary.results.length?extra?.experiment:undefined;
    const data={version:'0.1',scenario:sceneName(),attack,deck,budget,plan,experiment,summary,replay};
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
    link.download='bastion-'+state.id+'.json';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  };
  update();
})();
