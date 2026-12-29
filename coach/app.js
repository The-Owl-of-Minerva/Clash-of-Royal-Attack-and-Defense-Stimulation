(() => {
  'use strict';
  const { items, groups, cards, sources, chapters } = window.DefenseLessons;
  const $ = id => document.getElementById(id);
  const key = 'defense-coach.judgment.v2';
  const storageWarning = () => { $('memory').hidden=false; };
  const two = n => String(n).padStart(2,'0');
  const time = n => two(Math.floor(n/60))+':'+two(n%60);
  const link = (name, href) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${name} ↗</a>`;
  const sourceLink = k => link(sources[k][0],sources[k][2]);
  const tabButtons = [...document.querySelectorAll('#nav button')];
  const shuffled = values => {
    const order = [...values];
    for(let i=order.length-1;i>0;i--){
      const j=Math.floor(Math.random()*(i+1));
      [order[i],order[j]]=[order[j],order[i]];
    }
    return order;
  };
  let page='duel', current=0, order=[], answer=null, history={}, reviewing=false;
  try {
    const saved=JSON.parse(localStorage.getItem(key) || '{}');
    for(const {id} of items){
      const record=saved?.[id];
      if(typeof record?.first==='boolean' && typeof record?.last==='boolean') {
        history[id]={ first:record.first,last:record.last };
      }
    }
  } catch { storageWarning(); }
  const save=()=>{
    try {localStorage.setItem(key,JSON.stringify(history));}
    catch {storageWarning();}
  };
  const missed=()=>items.map((q,i)=>history[q.id]?.last===false?i:-1).filter(i=>i!==-1);
  const fresh=()=>items.map((q,i)=>history[q.id]? -1:i).filter(i=>i!==-1);
  const initial=()=>fresh()[0] ?? missed()[0] ?? 0;

  function switchTo(name) {
    if(page==='challenge') window.DefenseChallenge.pause();
    if(page==='cycle') window.CyclePractice.pause();
    if(page==='replay') window.ReplayNotes.pause();
    page=name;
    for(const b of tabButtons) {
      const shown=b.dataset.tab===name;
      b.setAttribute('aria-pressed',String(shown));
      $(b.dataset.tab+'Panel').hidden=!shown;
    }
    if(name==='series') window.DefenseSeries.mount($('seriesPanel'));
    if(name==='cycle') window.CyclePractice.mount($('cyclePanel'));
    if(name==='challenge') window.DefenseChallenge.mount();
    if(name==='replay') window.ReplayNotes.mount($('replayPanel'));
    window.scrollTo(0,0);
  }
  for(const b of tabButtons) b.onclick=()=>switchTo(b.dataset.tab);

  function updateProgress() {
    const records=Object.values(history);
    const n=records.length, correct=records.filter(r=>r.first).length;
    const errors=missed();
    $('progressNum').textContent=n+' / '+items.length;
    $('meterValue').style.width=100*n/items.length+'%';
    $('summary').innerHTML=`<span>首次答对 <b>${correct}</b> 题</span><span>待重练 <b>${errors.length}</b> 题</span>`;
    $('mistakes').textContent=reviewing && errors.length?'退出错题练习':'重练错题（'+errors.length+'）';
    $('mistakes').disabled=!errors.length;
    $('mix').textContent=fresh().length?'随机未练':'随机一题';
    $('syllabus').innerHTML=groups.map((name,g)=>{
      const list=items.filter(q=>q.group===g);
      const nums=list.map(q=>{
        const i=items.indexOf(q), done=history[q.id];
        const mark=done?done.last?'hit':'miss':'';
        const status=done?done.last?'已答对':'待重练':'未练习';
        return `<button class="${mark}" aria-current="${current===i}" data-question="${i}" title="${q.title} · ${status}" aria-label="${i+1} ${q.title} · ${status}">${two(i+1)}</button>`;
      }).join('');
      return `<div class="topic"><button class="topicTitle ${items[current].group===g?'active':''}" data-group="${g}">${name}
        <span>${list.filter(q=>history[q.id]).length}/${list.length}</span></button><div class="nums">${nums}</div></div>`;
    }).join('');
    const weak=groups.map((name,g)=>({name,n:errors.filter(i=>items[i].group===g).length})).sort((a,b)=>b.n-a.n)[0];
    $('practiceNote').innerHTML=errors.length?`可以先重练<b>「${weak.name}」</b>，这一组还有 ${weak.n} 道错题。`:
      n===items.length?'所有题目最近一次都已答对。用录像复盘检验一次真实操作。':'答完看解法，再去友谊战验证。绿色表示最近答对，红色表示待重练。';
  }
  function renderOptions() {
    $('options').innerHTML=order.map((index,i)=>{
      const q=items[current], correct=index===q.key, chosen=index===answer;
      const [title,reason]=q.options[index];
      const label=correct?(chosen?'你的选择 · 推荐':'推荐'):chosen?'你的选择':'';
      const feedback=answer===null?'':`<span class="why">${reason}</span>`;
      return `<button data-index="${index}" class="choice ${answer===null?'':correct?'good':chosen?'bad':''}" ${answer===null?'':'disabled'}>
        <span class="idx">${String.fromCharCode(65+i)}</span><span>${answer!==null && label?`<span class="tag">${label}</span>`:''}<strong>${title}</strong>${feedback}</span></button>`;
    }).join('');
  }
  function present(index,scroll=true) {
    current=index;
    answer=null;
    const q=items[index];
    order=shuffled(q.options.map((_,i)=>i));
    $('case').innerHTML=`<div class="lessonMeta"><span>${reviewing?'错题重练':'判断题'}　${two(index+1)}　/　${groups[q.group]}</span><b>经典 2.6 速猪</b></div>
      <h1>${q.title}</h1><p>${q.scene}</p>
      <div class="handRow"><span class="budget" title="可用圣水"><svg viewBox="0 0 20 24" aria-hidden="true"><path fill="#daa5f3" d="M10 0C8 6 1 11 1 15a9 9 0 0 0 18 0C19 11 13 6 10 0Z"/><path fill="none" stroke="#fff" stroke-width="1.7" d="M5 14q-1 4 4 6"/></svg>${q.budget} 费</span>
      <ul aria-label="当前手牌" class="hand">${q.hand.map(k=>`<li>${cards[k][0]} <b>${cards[k][1]}</b></li>`).join('')}</ul></div>`;
    $('prompt').textContent=q.prompt;
    $('feedback').innerHTML='';
    $('previous').disabled=current===0;
    $('retry').hidden=true;
    $('next').textContent=reviewing?'下道错题 →':index===items.length-1?'再练一题 →':'下一题 →';
    showChoices(!$('blind').checked);
    renderOptions();
    updateProgress();
    if(scroll) window.scrollTo(0,0);
  }
  function showChoices(visible) {
    $('recall').hidden=visible;
    $('options').hidden=!visible;
  }
  function grade(index) {
    if(answer!==null || $('options').hidden) return;
    const q=items[current], hit=q.key===index;
    answer=index;
    history[q.id]={ first:history[q.id]?.first??hit,last:hit };
    save();
    if(!missed().length && reviewing) {
      reviewing=false;
      $('next').textContent='继续练习 →';
    }
    updateProgress();
    renderOptions();
    $('retry').hidden=false;
    const video=q.chapter?link('Ian77 · '+q.chapter+' '+time(chapters[q.chapter]),
      'https://www.youtube.com/watch?v=3CfB2vCnPOo&t='+chapters[q.chapter]+'s'):'';
    $('feedback').innerHTML=`<h3 class="${hit?'':'miss'}">${hit?'判断符合题设':'再看一次关键条件'}</h3>
      <p><b>观察与操作</b>${q.cue}</p><p><b>费用与塔伤</b>${q.ledger}</p>
      <p class="practice"><b>下一次练什么</b>${q.drill}</p>
      <div class="linkRow">${q.refs.map(sourceLink).join('')}${video}</div>`;
    $('options').scrollIntoView({block:'nearest'});
  }
  function next() {
    const errors=missed();
    if(reviewing && errors.length) return present(errors.find(i=>i>current)??errors[0]);
    if(current===items.length-1) return present(initial());
    present(current+1);
  }
  $('options').onclick=e=>{
    const target=e.target.closest('button[data-index]');
    if(target) grade(Number(target.dataset.index));
  };
  $('syllabus').onclick=e=>{
    const b=e.target.closest('button');
    if(!b) return;
    reviewing=false;
    if(b.dataset.question!==undefined) present(Number(b.dataset.question));
    else {
      const g=Number(b.dataset.group);
      const idx=items.findIndex(q=>q.group===g&&!history[q.id]);
      present(idx<0?items.findIndex(q=>q.group===g):idx);
    }
  };
  $('mix').onclick=()=>{
    reviewing=false;
    const pool=fresh().length?fresh():items.map((_,i)=>i);
    present(shuffled(pool).find(i=>i!==current)??pool[0]);
  };
  $('mistakes').onclick=()=>{
    if(!missed().length) return;
    reviewing=!reviewing;
    present(reviewing?missed()[0]:initial());
  };
  $('previous').onclick=()=>{reviewing=false;present(Math.max(0,current-1));};
  $('retry').onclick=()=>present(current);
  $('next').onclick=next;
  $('reveal').onclick=()=>showChoices(true);
  $('blind').onchange=()=>{if(answer===null)showChoices(!$('blind').checked);};
  document.addEventListener('keydown',e=>{
    if(page!=='drill'||$('guide').open||e.repeat||e.altKey||e.ctrlKey||e.metaKey||e.target.tagName==='INPUT')return;
    if(['1','2','3'].includes(e.key))grade(order[Number(e.key)-1]);
    if(e.key.toLowerCase()==='n') next();
  });
  $('references').innerHTML=['deck','costs','cycle','champ','update','spot','barrel'].map(sourceLink).join('');
  $('help').onclick=()=>{
    window.DefenseChallenge.pause();
    window.CyclePractice.pause();
    window.ReplayNotes.pause();
    $('confirmBox').hidden=true;
    $('guide').showModal();
    $('guide').scrollTop=0;
  };
  $('close').onclick=()=>$('guide').close();
  $('clear').onclick=()=>{$('confirmBox').hidden=false;};
  $('no').onclick=()=>{$('confirmBox').hidden=true;};
  $('yes').onclick=()=>{
    history={}; reviewing=false; save(); present(0); $('guide').close(); switchTo('drill');
  };
  present(initial(),false);
  window.DuelUI.mount(()=>switchTo('duel'));
})();
