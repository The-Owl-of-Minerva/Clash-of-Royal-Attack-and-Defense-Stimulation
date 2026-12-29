(function(root) {
  'use strict';
  const {cards,get,find,calculate,initial,sweep,delaySteps}=root.Duel;
  const $=name=>document.getElementById('duel'+name);
  const kind={troop:'部队',spell:'法术',building:'建筑'};
  const goal={ground:'对地',both:'空地',building:'只打建筑',none:'无普攻'};
  const labels={clear:'零塔伤',leak:'有塔伤',context:'待补条件',passive:'无直接进攻',partial:'需复核'};
  const examples=[['Hog Rider','Cannon'],['Goblin Barrel','The Log'],['Balloon','Musketeer'],
    ['Skeleton Army','Valkyrie'],['Giant','Mini P.E.K.K.A']];
  const classic=['Hog Rider','Musketeer','Cannon','Fireball','The Log','Ice Golem','Ice Spirit','Skeletons'];
  const storeKey='defense-coach.single.deck.v1';
  const sign=n=>n==null?'—':(n>0?'+':'')+n;
  const number=n=>n==null?'—':String(n);
  const tag=c=>c.cost==null?'变费':c.id==='Spirit Empress'?'3 / 6 费':c.cost+' 费';
  const rows=(name,value,detail)=>`<div><small>${name}</small><b>${value}</b><span>${detail}</span></div>`;
  const targetLabel=p=>p.building?'建筑':p.air?'空中':'地面';
  function summary(c) {
    if(!c)return '未出牌';
    if(c.needs)return '请选择前置牌';
    const units=initial(c);
    const lines=units.map(p=>[targetLabel(p),goal[p.target],p.hp+' 血',p.shield?'盾 '+p.shield:'',
      p.hit?(p.shots?p.hit+' × '+p.shots:p.hit)+' 伤':'',p.rate?p.rate+' 秒/次':'',p.count?'共 '+p.count+' 个':''].filter(Boolean).join(' · '));
    if(c.spell)lines.unshift('单体每段 '+c.spell.hit+' 伤 × '+c.spell.waves+(c.spell.ground?' · 只打地面':''));
    return lines.join('<br>');
  }
  const fields=['attack','defense','attack_cost','defense_cost','towers','delay_s','pull','gap','approach_s',
    'compact','charged','status','tower_damage','damage_no_play','elixir_delta','time_s','notes'];
  const csvLine=arr=>arr.map(x=>x==null?'':'"'+String(x).replaceAll('"','""')+'"').join(',')+'\r\n';
  const csvFields=(r,base,o)=>[r.attack.name,r.defense.name,r.attack.cost,r.defense.cost,o.towers,o.delay,o.pull,o.gap,
    r.approach,o.compact,o.charged,r.status,r.damage,base.damage,r.delta,r.time,r.notes.join(' | ')];
  function exportRows(a,defenders,o) {
    const base=calculate(a,null,o);
    return defenders.map(id=>{
      const r=calculate(a,id,o);
      return csvLine(csvFields(r,base,o));
    });
  }
  function mount(openPanel=()=>{}) {
    let deck=[...classic],volatile=false,all=false,picking=null;
    try{
      const saved=JSON.parse(localStorage.getItem(storeKey)||'null');
      if(Array.isArray(saved)&&saved.length===8&&new Set(saved).size===8&&saved.every(id=>cards.some(c=>c.id===id)))deck=saved;
    }catch{volatile=true;}
    let attack,defense;
    const side=id=>({id,source:null,ground:false});
    const save=()=>{try{localStorage.setItem(storeKey,JSON.stringify(deck));}catch{volatile=true;}};
    const options=()=>({delay:Number($('Delay').value),towers:Number($('Towers').value),pull:$('Pull').checked,
      compact:$('Compact').checked,charged:$('Charged').checked,gap:Number($('Gap').value),
      approach:$('Approach').value===''?null:Number($('Approach').value),attackSource:attack.source,
      defenseSource:defense.source,attackGround:attack.ground,defenseGround:defense.ground});
    function reset() {
      $('TimingNote').textContent='';
      $('Radius').value='2';
      [$('Delay').value,$('Towers').value,$('Gap').value,$('Approach').value]=['0','1','3.5',''];
      $('Pull').checked=$('Compact').checked=true;$('Charged').checked=false;
      choose(0);
    }
    function choose(index){
      const [a,d]=examples[index];
      attack=side(a);defense=side(d);render();
    }
    function cardButton(s,title) {
      const c=get(s.id);
      return `<small>${title} <em>${tag(c)}</em></small><strong>${c.name} <span>⌄</span></strong><small>${c.id}</small>`;
    }
    function extra(s,who,title){
      let html='';
      if(s.id==='Mirror'||s.id==='Clone')html+=`<button data-source="${who}">${title}${s.id==='Mirror'?'上张牌':'复制目标'} · ${s.source?get(s.source).name:'点此选择'}　⌄</button>`;
      if((s.source||s.id)==='Spirit Empress')html+=`<button data-land="${who}">${title}精灵女王 · ${s.ground?'地面 3 费':'空中 6 费'} ⇄</button>`;
      return html;
    }
    function factors(r,base,o){
      const notes=[...r.notes],p=r.preview;
      if(r.damage!=null&&base.damage!=null&&r.time!=null){
        const saved=base.damage-r.damage;
        notes.unshift('在相同条件下，不出牌预计掉 '+base.damage+' 点塔血。'+(saved>0?'这一手预计少掉 '+saved+' 点。':saved===0?'这一手没有减少塔伤。':'这一手预计多掉 '+(-saved)+' 点。'));
      }
      if(p){
        const t=p.hp+' 血'+(p.shield?'、'+p.shield+' 护盾':'');
        if(p.wave)notes.push('首个目标有 '+t+'。每段法术伤害 '+p.wave+'，若全中且目标数不变，合计 '+p.total+'。破盾溢出不穿透。');
        else if(p.hits)notes.push('首个目标有 '+t+'。仅看一名防守单位的固定普攻，每轮 '+p.hit+'，需要 '+p.hits+' 轮。塔火、其他单位和额外伤害另算。');
        else if(p.hit)notes.push('首个目标有 '+t+'。守方伤害会变化或只能出手一次，不按持续普攻折算。');
      }
      if(r.time!=null){
        const i=Math.round(o.delay*10),{points,changes}=activeScan;
        const boundaries=changes.filter(j=>points[j-1].damage!==points[j].damage);
        const change=boundaries.find(j=>j>=i)??boundaries[boundaries.length-1];
        if(change!=null){
          const after=points[change],before=points[change-1];
          const label=after.status==='partial'||before.status==='partial'?'（需复核）':'';
          let reason='';
          if(before.buildingLock!=null&&after.buildingLock==null&&after.firstTowerLock!=null){
            reason='后一档没能吸引目标，攻方在 '+after.firstTowerLock.toFixed(2)+' 秒锁塔。';
          }else if(before.hits===after.hits&&before.other!==after.other){
            reason='主攻命中次数不变，其他塔伤从 '+before.other+' 变为 '+after.other+'。';
          }else if(before.defenseAttacks!==after.defenseAttacks){
            reason='守方单位从出手 '+before.defenseAttacks+' 次变为 '+after.defenseAttacks+' 次。';
            if(before.defenseAttacks>after.defenseAttacks)
              reason+='前一档最后一次出手在 '+before.lastDefenseAttack.toFixed(2)+' 秒。';
          }else if(before.hits!==after.hits){
            reason='攻方主攻命中从 '+before.hits+' 次变为 '+after.hits+' 次。';
          }
          notes.splice(1,0,'生效延迟 '+before.delay.toFixed(1)+' → '+after.delay.toFixed(1)+' 秒，预计塔伤从 '+before.damage+' 变为 '+after.damage+' 点。'+reason+label);
        }
        if(r.effectiveDelay!=null&&r.firstTowerLock!=null&&r.firstTowerLock<r.effectiveDelay&&r.defense.kind!=='building')
          notes.push('对方在 '+r.firstTowerLock.toFixed(2)+' 秒就已锁塔。留意守牌生效时，首击是否已经出手。');
      }
      return notes;
    }
    // A sweep depends on the matchup and every condition except the current cursor.
    let activeScan,scanKey,previousChange,nextChange;
    function timing(o,r,base){
      const key=JSON.stringify([attack.id,defense.id,{...o,delay:0}]);
      if(key!==scanKey){
        activeScan=sweep(attack.id,defense.id,o);
        scanKey=key;
      }
      const {points,windows,changes}=activeScan;
      const tick=Math.round(10*o.delay);
      $('Earlier').disabled=tick===0;
      $('Later').disabled=tick===delaySteps;
      $('Sec').value=o.delay.toFixed(1);
      $('Delay').setAttribute('aria-valuetext',o.delay.toFixed(1)+' 秒');
      $('Timing').hidden=$('Neighbors').hidden=!points.length;
      $('TimingOff').hidden=!!points.length;
      if(!points.length){
        $('TimingOff').textContent=r.status==='context'?'选择前置牌后再比较生效时间。':
          r.status==='passive'?'静态建筑拆除不计算攻塔时机。':'直接法术按已命中塔处理，调整守牌时机不改变法伤。';
        return;
      }
      const at=i=>(i/10).toFixed(1);
      const label=p=>p.effectiveDelay==null?'未生效':p.status==='partial'?'需复核':p.damage===0?'零塔伤':p.damage+' 点塔伤';
      const peak=Math.max(1,...points.map(p=>p.damage));
      $('Bars').innerHTML=points.map((p,i)=>{
        const type=p.effectiveDelay==null?'idle':p.status==='partial'?'review':p.damage?'hurt':'clean';
        const title=at(i)+' 秒 · '+p.damage+' 点塔伤'+(type==='review'||type==='idle'?' · '+label(p):'');
        return `<button type="button" data-tick="${i}" class="${type}" tabindex="-1" aria-pressed="${i===tick}"
          title="${title}" aria-label="${title}"><i style="height:${(p.damage/peak*90).toFixed(2)}%"></i></button>`;
      }).join('');
      const text=windows.map(({start,end})=>{
        const value=(start===end?'':at(start)+'–')+at(end)+' 秒';
        return `<button data-tick="${end}" title="跳到这一段的最后一档">${value}</button>`;
      }).join(' ');
      const hasReview=points.some(p=>p.status==='partial');
      const message=base.status==='clear'?'只靠公主塔就能无伤，可省下这张牌。':
        windows.length?'预计无伤 '+text:hasReview?'没有可确认的无伤档位。':'这 41 档都未能无伤。';
      const legend=['柱高表示塔伤','绿色为零'].concat(hasReview?['斜纹需复核']:[],
        points.some(p=>p.effectiveDelay==null)?['灰色为未生效']:[]);
      $('Windows').innerHTML=message+'<small>'+legend.join('，')+'。同一时刻按防守先结算。</small>';
      const prior=changes.filter(i=>i<=tick).pop();
      previousChange=prior==null?null:prior-1;
      nextChange=changes.find(i=>i>tick)??null;
      $('Before').disabled=previousChange==null;
      $('After').disabled=nextChange==null;
      $('Neighbors').innerHTML=[tick-1,tick,tick+1].map(i=>{
        if(!points[i])return '<span></span>';
        const p=points[i];
        return `<button data-tick="${i}" aria-pressed="${i===tick}"><small>${i===tick?'当前 ':''}${at(i)} 秒</small>
          <strong>${p.damage} 塔伤</strong>${p.status==='partial'||p.effectiveDelay==null?'<small>'+label(p)+'</small>':''}</button>`;
      }).join('');
    }
    function setTick(i,note=''){
      if(i==null||!Number.isInteger(i))return;
      $('Delay').value=(Math.max(0,Math.min(delaySteps,i))/10).toFixed(1);
      $('TimingNote').textContent=note;
      render();
    }
    const stepBy=n=>setTick(Math.round(Number($('Delay').value)*10)+n);
    function margin(o){
      const tick=Math.round(o.delay*10), radius=Number($('Radius').value);
      const {points}=activeScan;
      $('Margin').hidden=!points.length;
      if(!points.length)return;
      const {current,best}=root.DefenseRobustness.analyze(points,tick,radius);
      const sec=i=>(i/10).toFixed(1);
      $('MarginNow').textContent=current?
        sec(current.start)+'–'+sec(current.end)+' 秒 · '+current.zero+' / '+current.n+
        ' 档无伤 · 平均塔伤 '+current.mean.toFixed(1)+' · 最多 '+current.worst:
        '窗口内有未生效或待复核的档位，暂不统计。';
      const start=Math.max(0,tick-radius),end=Math.min(40,tick+radius);
      $('Strip').innerHTML=points.slice(start,end+1).map((p,i)=>{
        const t=i+start,unknown=p.status==='partial'||p.effectiveDelay==null;
        const value=unknown?'—':p.damage;
        return '<button data-tick="'+t+'" aria-pressed="'+(t===tick)+'" class="'+
          (unknown?'off':value?'risk':'safe')+'" title="'+sec(t)+' 秒 · '+
          (unknown?'需复核或未生效':value+' 点塔伤')+'"><b>'+value+'</b><span>'+sec(t)+'s</span></button>';
      }).join('');
      $('Safer').disabled=!best||best.tick===tick;
      $('Safer').textContent=best?(best.tick===tick?'已在推荐档位':'试试 '+sec(best.tick)+' 秒')+
        ' · '+best.zero+' / '+best.n+' 档无伤 · 最多 '+best.worst+' 点塔伤':'没有完整可比较的窗口';
      $('Safer').onclick=()=>{if(best)setTick(best.tick);};
    }
    $('Radius').onchange=()=>margin(options());
    $('Earlier').onclick=()=>stepBy(-1);
    $('Later').onclick=()=>stepBy(1);
    $('Before').onclick=()=>setTick(previousChange);
    $('After').onclick=()=>setTick(nextChange);
    $('Sec').onchange=()=>{
      const input=$('Sec').value;
      const value=Number(input);
      if(!input.trim()||!Number.isFinite(value)||value<0||value>4){
        $('Sec').value=Number($('Delay').value).toFixed(1);
        $('TimingNote').textContent='请输入 0.0 到 4.0 秒，已保留上一档。';
        return;
      }
      const tick=Math.round(value*10+1e-9);
      setTick(tick,value===tick/10?'':'已四舍五入到最近的 0.1 秒。');
    };
    $('Sec').onkeydown=e=>{
      if(e.key==='Enter'){e.preventDefault();$('Sec').blur();}
    };
    for(const id of ['Bars','Neighbors','Windows','Strip'])$(id).onclick=e=>{
      const b=e.target.closest('button[data-tick]');
      if(b){
        const keyboard=e.detail===0;
        setTick(Number(b.dataset.tick));
        if(keyboard)$('Delay').focus();
      }
    };
    root.DuelUI.applyDelay=seconds=>{
      if(!Number.isFinite(seconds)||seconds<0||seconds>4)return false;
      const tick=Math.round(seconds*10+1e-9);
      setTick(tick,'已带入录像间隔 '+(tick/10).toFixed(1)+' 秒。请核对攻守牌和交战条件。');
      openPanel();
      return true;
    };
    function displayResult(r,base,o){
      const {status,damage,delta,attack:a,defense:d}=r;
      const noNeed=base.status==='clear'&&status==='clear';
      const title=status==='context'?'先补充出牌条件':status==='passive'?'这张建筑不会主动过河':
        status==='partial'?'有特殊机制，建议看录像复核':noNeed?'只靠塔火也能解掉':
        r.successful?'预计无伤，赚 '+delta+' 费':status==='clear'?'预计无伤，'+(delta===0?'平费':'多花 '+(-delta)+' 费'):
        r.time==null?'已落塔的法术伤害无法用普通下牌抵消':damage>=root.Duel.tower.hp?'预计守不住这座塔':'预计会掉塔血';
      $('Tag').textContent=labels[status]+' · 条件估算';
      $('Headline').innerHTML=`<h1>${title}</h1>`;
      $('Stats').innerHTML=rows('预计塔伤',number(damage),damage==null?'未计算':r.time==null?'法术全中':r.hits+' 次主攻 · 其他 '+r.other)+
        rows('出牌费差',sign(delta),number(a.cost)+' − '+number(d.cost)+' 费')+
        rows('观察用时',r.time==null?'—':r.time+'s',r.left==null?'不适用':r.left?'攻方余 '+r.left+' 血':'守方余 '+r.remaining+' 血');
      const finite=r.time!=null;
      $('Timeline').hidden=!finite;
      if(finite){
        const max=Math.max(4,r.time,o.delay);
        const spot=v=>Math.min(100,100*v/max).toFixed(2)+'%';
        const first=r.firstTowerHit;
        $('Timeline').innerHTML=`<div class="duel-track" role="img" aria-label="从进入窗口到本次结束">
          <i style="width:${spot(r.time)}"></i>${r.effectiveDelay==null?'':'<b style="left:'+spot(r.effectiveDelay)+'"></b>'}
          ${first!=null?'<em style="left:'+spot(first)+'"></em>':''}</div>
          <div class="duel-key"><span>${r.effectiveDelay==null?'结束前未生效':'守牌生效 '+r.effectiveDelay.toFixed(1)+' s'}</span>${first!=null?'<span>首次塔伤 '+first.toFixed(2)+' s</span>':''}<span>结束 ${r.time} s</span></div>`;
      }
      $('Findings').innerHTML='<h3>这手防守的关键</h3><ul>'+factors(r,base,o).map(n=>'<li>'+n+'</li>').join('')+'</ul>';
      $('Trace').innerHTML=`<p><b>攻 · ${a.name}</b><br>${summary(a)}</p><p><b>守 · ${d.name}</b><br>${summary(d)}</p>`+
        (r.events.length?'<ol>'+r.events.map(([t,v])=>`<li><time>${t.toFixed(2)}s</time> ${v}</li>`).join('')+'</ol>':'');
      $('Approach').disabled=['Goblin Barrel','Goblin Drill','Graveyard','Miner','Princess','Mortar','X-Bow'].includes(a.id)||!finite;
      $('Gap').disabled=$('Approach').disabled;
      $('Origin').textContent=!finite?'当前情境不按行进时间计算。':r.approach===0?'从塔边落地、已进入射程或攻城就位起算。':'从进入塔射程起算。若不受阻，约 '+r.approach+' 秒进入对塔攻击距离，之后还要等首击。';
    }
    const policy=root.DefensePolicy;
    const builtins=root.DefenseExamples;
    let custom=null,modelKey='bandit',readVersion=0;
    const currentModel=()=>modelKey==='custom'?custom:builtins[modelKey];
    const algorithm=p=>p.config.algorithm==='bandit'?'单步强化学习':'监督学习';
    const pct=v=>(100*v).toFixed(1)+'%';
    const count=new Intl.NumberFormat('zh-CN');
    function modelCard(p){
      const {train,validation,test}=p.contexts;
      const {replay,schedule}=p.config;
      // Imported v1 policies may lack these optional settings. Only render known values.
      const settings=[p.config.head==='damage'?'模型单独预测塔伤得分，再扣除出牌费用':'模型直接预测含费用的回报'];
      if(Number.isFinite(replay)&&replay>0&&replay<=1)
        settings.push('每轮加练 '+count.format(Math.floor(train*replay))+' 个难例（设定比例 '+Number((100*replay).toFixed(2))+'%）');
      if(schedule==='cosine')settings.push('学习率按余弦曲线调整');
      const row=(title,m)=>`<tr><th scope="row">${title}</th><td>${pct(m.zeroRate)}</td>
        <td>${m.meanDamage.toFixed(1)}</td><td>${m.meanReward.toFixed(3)}</td></tr>`;
      return `<p><strong>${algorithm(p)}</strong> · 训练 ${count.format(train)} 个情境，共 ${p.epochs} 轮。根据 ${count.format(validation)} 个验证情境的平均回报，选用第 ${p.bestEpoch} 轮。${settings.length?settings.join('，')+'。':''}</p>
        <table class="policy-results">
          <caption>${modelKey==='custom'?'导入文件自报':'内置模型'} · 留出测试 ${count.format(test)} 个情境</caption>
          <thead><tr><th scope="col">选牌方式</th><th scope="col">无伤率</th><th scope="col">平均塔伤</th><th scope="col">平均回报</th></tr></thead>
          <tbody>${row('模型',p.test.model)}${row('随机',p.test.random)}${row('规则最优',p.test.oracle)}</tbody>
        </table>
        <p>无伤率只统计规则推算中塔伤为零的比例，不代表实战胜率。规则最优会比较所有可用动作的结算回报。</p>`;
    }
    function advice(top,best){
      if(top.id===best.id)return '模型首选在这组候选中已达到最高规则回报。';
      const damage=best.damage-top.damage,cost=best.cost-top.cost,gain=best.reference-top.reference;
      const change=best.id?'改选'+get(best.id).name:'改为不出牌';
      const hp=damage===0?'塔伤不变':(damage<0?'少掉 ':'多掉 ')+Math.abs(damage)+' 点塔血';
      const spend=cost===0?'费用不变':(cost<0?'省 ':'多花 ')+Math.abs(cost)+' 费';
      const delta=gain<0.001?'不足 0.001':gain.toFixed(3);
      return change+'，预计'+hp+'，'+spend+'，规则回报提高 '+delta+'。';
    }
    function showPolicy(o,base,list){
      const p=currentModel();
      const compare=policy.compare(p,attack.id,o,base,list);
      $('ModelCard').innerHTML=modelCard(p);
      if(compare.reason){
        $('Choices').innerHTML='';
        $('Insight').textContent=compare.reason;
        return;
      }
      const {ranked,best,excluded,split}=compare;
      const name=r=>r.id?get(r.id).name:'不出牌';
      const top=ranked[0];
      const item=(q,title)=>`<button class="policy-choice" ${q.id?'data-id="'+q.id+'"':'disabled'}>
        <span>${title}</span><strong>${name(q)}${q.id?' ↗':''}</strong>
        <span>预计塔伤 ${q.damage} · ${q.cost} 费</span>
        <span class="policy-scores"><span>预测回报 ${q.score.toFixed(3)}</span><span>规则回报 ${q.reference.toFixed(3)}</span></span></button>`;
      const splitName={train:'训练组',validation:'验证组',test:'留出测试组'}[split];
      $('Choices').innerHTML=item(top,'模型首选')+item(best,'规则对照 · 回报最高');
      $('Insight').textContent=advice(top,best)+
        '进攻牌属于'+splitName+'。已比较 '+ranked.length+' 个动作（含不出牌）'+
        (excluded?'，另有 '+excluded+' 张不适用。':'。');
    }
    $('Model').value=modelKey;
    $('Model').onchange=()=>{
      readVersion++;
      const next=$('Model').value;
      if(next==='custom'&&!custom){$('Model').value=modelKey;return;}
      modelKey=next;
      $('ModelNote').textContent='';
      render();
    };
    $('Import').onclick=()=>$('File').click();
    $('File').onchange=async()=>{
      const file=$('File').files?.[0];
      if(!file)return;
      const version=++readVersion;
      try{
        if(file.size>policy.limit)throw new Error('模型文件超过 5 MiB。');
        const raw=await file.text();
        if(version!==readVersion)return;
        const value=policy.validate(JSON.parse(raw));
        custom=value;modelKey='custom';$('Custom').disabled=false;$('Model').value=modelKey;
        $('ModelNote').textContent='已载入自训模型 · '+algorithm(value)+'，仅本次打开有效。';
        render();
      }catch(error){
        if(version===readVersion)$('ModelNote').textContent='未更换模型。'+(error instanceof SyntaxError?'请检查 JSON 格式。':error.message);
      }finally{if(version===readVersion)$('File').value='';}
    };
    $('SavePolicy').onclick=()=>{
      try{
        saveFile([JSON.stringify(currentModel())],'policy.json','application/json');
        $('ModelNote').textContent='已生成 policy.json。';
      }catch{$('ModelNote').textContent='浏览器无法下载权重。';}
    };
    function compare(o,base) {
      $('Against').textContent='防 '+get(attack.id).name+'，哪张更省费？';
      $('All').setAttribute('aria-pressed',String(all));$('Mine').setAttribute('aria-pressed',String(!all));
      $('Edit').hidden=all;
      $('Deck').innerHTML=deck.map((id,i)=>`<button data-slot="${i}" aria-label="替换${get(id).name}">${get(id).name} <span>⌄</span></button>`).join('');
      const list=(all?cards.map(c=>c.id):deck).map(id=>({id,r:calculate(attack.id,id,o)}));
      showPolicy(o,base,list);
      const rank=r=>r.damage==null?2:r.status==='partial'?1:0;
      list.sort((x,y)=>rank(x.r)-rank(y.r)||(x.r.damage??Infinity)-(y.r.damage??Infinity)||
        (y.r.delta??-99)-(x.r.delta??-99));
      const item=(id,r)=>{
        const free=id===null;
        const label=r.damage===null?labels[r.status]:free?'对照':r.status==='partial'?'需复核':
          r.successful&&base.damage>0?'无伤赚费':labels[r.status];
        const text=free?'不出牌':get(id).name;
        return `<button class="duel-row" ${free?'disabled':'data-id="'+id+'"'} aria-pressed="${id===defense.id}">
          <strong>${text}</strong><span>${free?'0':number(r.defense.cost)}</span>
          <span>${number(r.damage)}</span><span>${free?'—':sign(r.delta)}</span><span>${label}</span></button>`;
      };
      $('Info').textContent=(volatile?'浏览器禁用本地保存，八卡选择仅本次有效。':'')+
        '同组先看塔伤，再选费用低的。特殊机制需复核的牌单独排在后面。费差只算双方下牌。';
      $('Ranking').innerHTML='<div class="duel-row duel-column"><span>防守选择</span><span>花费</span><span>塔伤</span><span>费差</span><span>判读</span></div>'+
        item(null,base)+list.map(x=>item(x.id,x.r)).join('');
    }
    const evidence=root.DefenseEvidence.mount(saveFile,record=>{
      const o=record.options;
      attack=side(record.attack);defense=side(record.defense);
      $('Towers').value=String(o.towers);$('Gap').value=String(o.gap);
      $('Approach').value=o.approach==null?'':String(o.approach);
      $('Pull').checked=o.pull;$('Compact').checked=o.compact;$('Charged').checked=o.charged;
      setTick(Math.round(10*o.delay),'已还原所选记录的原始条件。');
      $('Headline').scrollIntoView({block:'center'});
    });
    root.DuelUI.toCalibration=(seconds,damage)=>{
      if(!root.DuelUI.applyDelay(seconds))return false;
      evidence.open(damage);
      return true;
    };
    function render() {
      const o=options();

      $('Attack').innerHTML=cardButton(attack,'对方进攻');
      $('Defense').innerHTML=cardButton(defense,'我方防守');
      $('Extras').innerHTML=extra(attack,'attack','攻方')+extra(defense,'defense','守方');
      const r=calculate(attack.id,defense.id,{...o,trace:true}),base=calculate(attack.id,null,o);
      timing(o,r,base);
      margin(o);
      evidence.sync(attack.id,defense.id,o,r);
      displayResult(r,base,o);
      compare(o,base);
    }
    function filter() {
      const type=$('Type').value;
      const list=find($('Search').value).filter(c=>!type||c.kind===type).filter(c=>{
        if(!picking.source)return true;
        return c.id!=='Mirror'&&c.id!=='Clone'&&(picking.source!=='Clone'||c.kind==='troop');
      }).sort((x,y)=>(x.cost??10)-(y.cost??10));
      $('Options').innerHTML=list.map(c=>{
        const taken=picking.slot!=null&&deck.includes(c.id)&&deck[picking.slot]!==c.id;
        return `<button ${taken?'disabled':''} data-id="${c.id}"><strong>${c.name}</strong><span>${taken?'已选':kind[c.kind]+' · '+tag(c)}</span></button>`;
      }).join('')||'<p>没有匹配的牌，换个名称或类型试试。</p>';
      $('Options').scrollTop=0;
    }
    function picker(mode) {
      picking=mode;
      $('PickerTitle').textContent=mode.slot!=null?'替换第 '+(mode.slot+1)+' 张牌':
        mode.source?mode.source==='Mirror'?'选择镜像前一张牌':'选择已有的部队':mode.who==='attack'?'选择进攻牌':'选择防守牌';
      $('Search').value='';$('Type').value='';filter();
      $('Picker').showModal();$('Search').focus();
    }
    $('Search').oninput=filter;$('Type').onchange=filter;
    $('Close').onclick=()=>$('Picker').close();
    $('Options').onclick=e=>{
      const b=e.target.closest('button[data-id]');
      if(!b||b.disabled)return;
      const id=b.dataset.id;
      if(picking.slot!=null){deck[picking.slot]=id;save();}
      else if(picking.source){
        const s=picking.who==='attack'?attack:defense;s.source=id;s.ground=false;
      }else if(picking.who==='attack')attack=side(id);
      else defense=side(id);
      $('Picker').close();render();
    };
    $('Attack').onclick=()=>picker({who:'attack'});
    $('Defense').onclick=()=>picker({who:'defense'});
    $('Swap').onclick=()=>{[attack,defense]=[defense,attack];render();};
    $('Extras').onclick=e=>{
      const b=e.target.closest('button');
      if(!b)return;
      const who=b.dataset.source||b.dataset.land,s=who==='attack'?attack:defense;
      if(b.dataset.source)picker({who,source:s.id});
      else{s.ground=!s.ground;render();}
    };
    $('Cases').onclick=e=>{const b=e.target.closest('button[data-case]');if(b)choose(Number(b.dataset.case));};
    $('Deck').onclick=e=>{const b=e.target.closest('button[data-slot]');if(b)picker({slot:Number(b.dataset.slot)});};
    $('Choices').onclick=$('Ranking').onclick=e=>{
      const b=e.target.closest('button[data-id]');if(!b)return;
      if(b.dataset.id!==defense.id)defense=side(b.dataset.id);
      render();$('Headline').scrollIntoView({block:'center'});
    };
    $('Mine').onclick=()=>{all=false;render();};
    $('All').onclick=()=>{all=true;render();};
    $('Preset').onclick=()=>{deck=[...classic];save();render();};
    function saveFile(parts,name,type='text/csv;charset=utf-8'){
      const url=URL.createObjectURL(new Blob(parts,{type}));
      const link=document.createElement('a');
      link.href=url;link.download=name;
      document.body.appendChild(link);link.click();link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
    }
    $('SweepExport').onclick=()=>{
      if(!activeScan.points.length)return;
      const o=options();
      const columns=[...fields,'effective_delay_s','main_hits','other_damage','first_tower_lock_s','first_tower_hit_s','first_building_lock_s','defense_attacks','last_defense_attack_s'];
      const rows=activeScan.points.map(p=>csvLine([...csvFields(p,activeScan.base,{...o,delay:p.delay.toFixed(1)}),
        p.effectiveDelay?.toFixed(1),p.hits,p.other,p.firstTowerLock,p.firstTowerHit,p.buildingLock,p.defenseAttacks,p.lastDefenseAttack]));
      try{
        saveFile(['\ufeff',csvLine(columns),...rows],'Defense-Timing.csv');
        $('TimingNote').textContent='已生成 41 档时机对比表。';
      }catch{
        $('TimingNote').textContent='无法下载，可用 scripts/matrix.js --sweep 导出。';
      }
    };
    async function download(full) {
      const roster=cards.map(c=>c.id);
      const attackers=full?roster:[attack.id],defenders=full||all?roster:[...deck];
      const o=options(),parts=['\ufeff',csvLine(fields)];
      // The complete product always leaves auxiliary cards unspecified.
      if(full)Object.assign(o,{attackSource:null,defenseSource:null,attackGround:false,defenseGround:false});
      $('Export').disabled=$('Matrix').disabled=true;
      try{
        for(let i=0;i<attackers.length;i++){
          if(full&&i%3===0){
            $('ExportNote').textContent='已计算 '+i*defenders.length+' 组…';
            await new Promise(resolve=>setTimeout(resolve,0));
          }
          parts.push(...exportRows(attackers[i],defenders,o));
        }
        saveFile(parts,full?'Defense-Matrix.csv':'Defense-Comparison.csv');
        $('ExportNote').textContent='已生成 '+(parts.length-2)+' 组。'+(full?'全矩阵使用基础形态，镜像、克隆留待指定。':'');
      }catch{
        $('ExportNote').textContent='无法导出。可用项目中的 scripts/matrix.js 生成 CSV。';
      }finally{
        $('Export').disabled=$('Matrix').disabled=false;
      }
    }
    $('Export').onclick=()=>download(false);
    $('Matrix').onclick=()=>download(true);
    $('Reset').onclick=reset;
    for(const id of ['Towers','Pull','Gap','Approach','Compact','Charged'])$(id).onchange=render;
    $('Delay').oninput=()=>setTick(Math.round(Number($('Delay').value)*10));
    reset();
  }
  root.DuelUI={mount,exportRows};
})(globalThis);
