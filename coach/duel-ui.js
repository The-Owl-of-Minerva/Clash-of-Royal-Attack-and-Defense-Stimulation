(function(root) {
  'use strict';
  const {cards,get,find,calculate,initial}=root.Duel;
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
  function exportRows(a,defenders,o) {
    const base=calculate(a,null,o);
    return defenders.map(id=>{
      const r=calculate(a,id,o);
      return csvLine([r.attack.name,r.defense.name,r.attack.cost,r.defense.cost,o.towers,o.delay,o.pull,o.gap,
        r.approach,o.compact,o.charged,r.status,r.damage,base.damage,r.delta,r.time,r.notes.join(' | ')]);
    });
  }
  function mount() {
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
      if(r.damage!=null&&r.time!=null&&r.defense&&o.delay<=3.5){
        const later=calculate(attack.id,defense.id,{...o,delay:o.delay+0.5});
        if(later.damage!=null)notes.push('晚 0.5 秒生效，预计塔伤从 '+r.damage+' 变成 '+later.damage+'。');
      }
      return notes;
    }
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
        const first=r.events.find(e=>e[1].includes('命中塔'));
        $('Timeline').innerHTML=`<div class="duel-track" role="img" aria-label="从进入窗口到本次结束">
          <i style="width:${spot(r.time)}"></i><b style="left:${spot(o.delay)}"></b>
          ${first?'<em style="left:'+spot(first[0])+'"></em>':''}</div>
          <div class="duel-key"><span>守牌生效 ${o.delay} s</span>${first?'<span>首次塔伤 '+first[0]+' s</span>':''}<span>结束 ${r.time} s</span></div>`;
      }
      $('Findings').innerHTML='<h3>这手防守的关键</h3><ul>'+factors(r,base,o).map(n=>'<li>'+n+'</li>').join('')+'</ul>';
      $('Trace').innerHTML=`<p><b>攻 · ${a.name}</b><br>${summary(a)}</p><p><b>守 · ${d.name}</b><br>${summary(d)}</p>`+
        (r.events.length?'<ol>'+r.events.map(([t,v])=>`<li><time>${t.toFixed(2)}s</time> ${v}</li>`).join('')+'</ol>':'');
      $('Approach').disabled=['Goblin Barrel','Goblin Drill','Graveyard','Miner','Princess','Mortar','X-Bow'].includes(a.id)||!finite;
      $('Gap').disabled=$('Approach').disabled;
      $('Origin').textContent=!finite?'当前情境不按行进时间计算。':r.approach===0?'从塔边落地、已进入射程或攻城就位起算。':'从进入塔射程起算。若不受阻，约 '+r.approach+' 秒进入对塔攻击距离，之后还要等首击。';
    }
    function compare(o,base) {
      $('Against').textContent='防 '+get(attack.id).name+'，哪张更省费？';
      $('All').setAttribute('aria-pressed',String(all));$('Mine').setAttribute('aria-pressed',String(!all));
      $('Edit').hidden=all;
      $('Deck').innerHTML=deck.map((id,i)=>`<button data-slot="${i}" aria-label="替换${get(id).name}">${get(id).name} <span>⌄</span></button>`).join('');
      const list=(all?cards.map(c=>c.id):deck).map(id=>({id,r:calculate(attack.id,id,o)}));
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
    function render() {
      const o=options();
      $('Sec').textContent=o.delay.toFixed(1)+' 秒';
      $('Attack').innerHTML=cardButton(attack,'对方进攻');
      $('Defense').innerHTML=cardButton(defense,'我方防守');
      $('Extras').innerHTML=extra(attack,'attack','攻方')+extra(defense,'defense','守方');
      const r=calculate(attack.id,defense.id,{...o,trace:true}),base=calculate(attack.id,null,o);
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
    $('Ranking').onclick=e=>{
      const b=e.target.closest('button[data-id]');if(!b)return;
      if(b.dataset.id!==defense.id)defense=side(b.dataset.id);
      render();$('Headline').scrollIntoView({block:'center'});
    };
    $('Mine').onclick=()=>{all=false;render();};
    $('All').onclick=()=>{all=true;render();};
    $('Preset').onclick=()=>{deck=[...classic];save();render();};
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
        const url=URL.createObjectURL(new Blob(parts,{type:'text/csv;charset=utf-8'}));
        const link=document.createElement('a');
        link.href=url;link.download=full?'Defense-Matrix.csv':'Defense-Comparison.csv';
        document.body.appendChild(link);link.click();link.remove();
        setTimeout(()=>URL.revokeObjectURL(url),30000);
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
    $('Delay').oninput=render;
    reset();
  }
  root.DuelUI={mount,exportRows};
})(globalThis);
