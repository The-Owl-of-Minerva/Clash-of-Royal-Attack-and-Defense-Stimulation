// Local annotations and an isolated worked example. No filenames or replay text.
(function(root){
  'use strict';
  const $=name=>document.getElementById('ev'+name);
  const engine=root.DefenseCalibration;
  const key='defense-coach.calibration.v1';
  const fmt=n=>n==null?'—':n.toFixed(1);
  const offset=t=>t==null?'—':(t>0?'+':'')+fmt(t/10);
  const name=id=>root.Duel.get(id).name;
  const message=text=>{$('Message').textContent=text;};
  const example=[
    ['A',1,317],['A',0.8,0],['B',1.1,317],['B',1,317],
    ['C',0.9,317],['C',1.2,317],['D',0.9,0],['D',1,317]
  ].map(([match,delay,observed],i)=>({
    id:'demo-'+i,match,attack:'Hog Rider',defense:'Cannon',observed,
    options:{delay,towers:1,pull:true,gap:3.5,approach:null,compact:true,charged:false}
  }));

  function mount(saveFile,restore){
    let data=[],temporary=false,preview=false,summary,selection,readId=0;
    try{
      const raw=localStorage.getItem(key);
      if(raw!=null)data=engine.unpack(JSON.parse(raw));
    }catch{temporary=true;}
    const active=()=>preview?example:data;
    const save=(name,obj)=>saveFile([JSON.stringify(obj,null,2)],name,'application/json');
    function commit(next){
      const checked=engine.pack(next);
      data=checked.records;
      if(!temporary){
        try{localStorage.setItem(key,JSON.stringify(checked));}
        catch{temporary=true;}
      }
      refresh();
    }
    function sync(attack,defense,settings,result){
      const {delay,towers,pull,gap,approach,compact,charged}=settings;
      const allowed=!['Mirror','Clone'].some(x=>attack===x||defense===x)&&
        !settings.attackGround&&!settings.defenseGround&&result.time!=null;
      selection=allowed?{attack,defense,options:{delay,towers,pull,gap,approach,compact,charged}}:null;
      $('Add').disabled=!allowed;
      const title=`${name(attack)} → ${name(defense)} · ${fmt(delay)} 秒 · ${towers} 塔支援`;
      $('Context').textContent=title+(allowed?' · 原始估计 '+result.damage+' 点':' · 请选有交战时序的基础形态，镜像和克隆不适用。');
      const fitted=summary.shift;
      let text='';
      if(!preview&&allowed&&fitted!=null){
        const shifted=Math.max(0,Math.min(40,Math.round(delay*10)+fitted))/10;
        const r=root.Duel.calculate(attack,defense,{...selection.options,delay:shifted});
        text=[r,result].every(x=>['clear','leak'].includes(x.status))?
          `全样本偏移 ${offset(fitted)} 秒。代入 ${fmt(shifted)} 秒，估计塔伤 ${r.damage}，仅供比较。`:
          '该情境有待复核的结果，不展示偏移后的估计。';
      }
      $('Preview').textContent=text;
    }
    let last=null;
    function update(...args){
      last=args;
      sync(...args);
    }
    const rowsTable=(columns,body)=>`<table><thead><tr>${columns.map(x=>'<th>'+x+'</th>').join('')}</tr></thead><tbody>${body}</tbody></table>`;
    function renderMetrics(){
      const {count,usable,excluded,matches,baseline,fit,cv,shift,curve}=summary;
      $('Results').hidden=!count;
      $('Title').textContent=!usable?'暂无可比较记录':'拟合偏移 '+offset(shift)+' 秒';
      $('Support').textContent=`${matches} 局 · ${usable} 条参与 · ${excluded} 条未参与`;
      const specs=[['原始估计',baseline],['全样本拟合',fit],['逐局留出',cv]];
      $('Metrics').innerHTML=!usable?'':specs.map(([title,m])=>
        `<div><span>${title} · MAE</span><strong>${fmt(m?.mae)}</strong><small>${m?
          (m.predictedZero?'误判无伤 '+m.falseSafe+' / '+m.predictedZero:'无预测零伤样本'):'至少需要两局有效记录'}</small></div>`).join('');
      let note='11 个偏移量须全部能算出完整结果。请在下表查看未参与的原因。';
      if(usable){
        const diff=cv?Math.round((baseline.mae-cv.mae)*10)/10:null;
        const change=!cv?'多记录一局就能检验偏移能否用于另一局。':
          diff===0?'逐局留出的平均绝对误差没有变化。':
          '逐局留出时，每波平均绝对误差'+(diff>0?'减少':'增加')+fmt(Math.abs(diff))+' 点。';
        note=change+' MAE 越低越好。误判无伤指预计零塔伤却实际掉血的条数，占所有预计零塔伤的记录。偏移只作对照。';
      }
      $('Readout').textContent=note;
      $('Chart').hidden=!usable;
      const max=Math.max(1,...curve.map(x=>x.mae));
      $('Curve').innerHTML=curve.map(x=>`<div class="${x.shift===shift?'ev-chosen':''}" title="${offset(x.shift)} s · MAE ${fmt(x.mae)}">
        <small>${fmt(x.mae)}</small><i style="height:${2+Math.round(x.mae/max*56)}px"></i><span>${offset(x.shift)}</span></div>`).join('');
      $('Detail').innerHTML=rowsTable(['估计方式','MAE','RMSE','偏差（估计 − 实测）','误判无伤率'],
        specs.map(([title,m])=>`<tr><td>${title}</td><td>${fmt(m?.mae)}</td><td>${fmt(m?.rmse)}</td>
          <td>${fmt(m?.bias)}</td><td>${m?.falseSafeRate==null?'—':fmt(m.falseSafeRate*100)+'%'}</td></tr>`).join(''));
    }
    function refresh(){
      const records=active();
      summary=engine.analyze(records);
      $('Count').textContent=preview?'合成示例 · 不保存':data.length?'我的记录 · '+data.length:'用实际塔伤检验 0.1 秒的差异';
      $('Demo').textContent=preview?'回到我的记录':'查看合成示例';
      $('Demo').setAttribute('aria-pressed',String(preview));
      $('Entry').hidden=$('Tools').hidden=preview;
      $('Storage').textContent=preview?'合成示例仅演示计算流程。未使用玩家录像，不会合并到个人数据。':
        (temporary?'本地存储不可用或旧记录格式有误。当前新增记录仅本页有效，请及时导出。':
        '只保存到当前浏览器，最多 500 条。导出不含视频、文件名或笔记。对局编号请用匿名英文或数字，如 M01。');
      $('Export').disabled=$('Report').disabled=!data.length;
      renderMetrics();
      // User-entered match IDs have already passed the engine's ASCII allowlist.
      const body=summary.rows.map((r,i)=>{
        const d=records[i];
        const values=r.reason?`<td colspan="3" class="ev-skip">${r.reason}</td>`:
          `<td>${r.baseline}</td><td>${r.fit}</td><td>${r.cv==null?'—':r.cv+' ('+offset(r.cvShift)+'s)'}</td>`;
        return `<tr><td>${d.match}</td><td><button class="plain" data-load="${i}">${name(d.attack)} → ${name(d.defense)} ↗</button></td>
          <td>${fmt(d.options.delay)}s</td><td><b>${d.observed}</b></td>${values}
          ${preview?'':'<td><button class="plain" data-remove="'+i+'">删除</button></td>'}</tr>`;
      }).reverse().join('');
      $('Rows').innerHTML=rowsTable(['局号','还原交战条件','延迟','实测','原始','拟合','留出（偏移）',...(preview?[]:['操作'])],body);
      if(last)sync(...last);
    }
    function open(damage){
      readId++;
      if(preview){preview=false;refresh();}
      $('Lab').open=true;
      const known=Number.isInteger(damage)&&damage>=0&&damage<=3052;
      $('HP').value=known?String(damage):'';
      $('Match').value='';
      message('已带入录像间隔。'+(known?'已预填塔伤，请核对。':'请填写实际塔伤。')+'确认上方攻守牌和交战条件后再记录。');
      $('Lab').scrollIntoView({block:'start'});
    }
    $('Add').onclick=()=>{
      if(preview||!selection)return;
      try{
        const raw=String($('HP').value??'').trim();
        if(!raw)throw new Error('请输入实际塔伤，无伤请明确填 0。');
        const record=engine.normalize({...selection,observed:Number(raw),match:$('Match').value.trim(),
          id:'r'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,11)});
        commit([...data,record]);
        $('HP').value='';
        const result=summary.rows.at(-1);
        message('已记录 '+record.match+'。'+(result.reason||'下一波若来自另一局，请更换对局编号。'));
      }catch(e){message(e.message);}
    };
    $('Rows').onclick=e=>{
      const button=e.target.closest('button');
      if(!button)return;
      const {load,remove}=button.dataset;
      if(load!=null&&active()[load]){
        restore(active()[load]);
        message('已还原交战条件。实际塔伤和对局编号未修改。');
      }else if(!preview&&data[remove]&&root.confirm('确认删除这条校准记录？')){
        commit(data.filter((_,i)=>i!==Number(remove)));
        message('已删除这一条，已重新计算。');
      }
    };
    $('Demo').onclick=()=>{
      readId++;
      preview=!preview;
      message('');
      refresh();
    };
    $('Export').onclick=$('Report').onclick=function(){
      if(!data.length||preview)return;
      try{
        if(this===$('Report'))save('calibration-report.json',{format:'defense-assessment-v1',...summary});
        else save('defense-calibration.json',engine.pack(data));
        message('已生成 JSON。数据文件可合并，评估报告仅供分析。');
      }catch{message('浏览器无法保存文件，请先不要关闭页面。');}
    };
    $('Import').onclick=()=>$('File').click();
    $('File').onchange=async()=>{
      const file=$('File').files?.[0];
      if(!file||preview)return;
      const id=++readId;
      try{
        if(file.size>1024*1024)throw new Error('文件超过 1 MiB。');
        const raw=await file.text();
        if(id!==readId)return;
        const incoming=engine.unpack(JSON.parse(raw));
        const byId=new Map(data.map(x=>[x.id,x]));
        for(const item of incoming){
          const old=byId.get(item.id);
          if(old&&JSON.stringify(old)!==JSON.stringify(item))throw new Error('同一编号对应不同内容，请核对文件。');
          byId.set(item.id,item);
        }
        const count=byId.size-data.length;
        if(count)commit([...byId.values()]);
        message('新增 '+count+' 条，跳过 '+(incoming.length-count)+' 条相同记录。同名局号按同一局处理。');
      }catch(e){
        if(id===readId)message('未导入。'+(e instanceof SyntaxError?'请检查 JSON 格式。':e.message));
      }finally{$('File').value='';}
    };
    refresh();
    return {sync:update,open};
  }
  if(typeof module!=='undefined'&&module.exports)module.exports={example};
  else root.DefenseEvidence={mount};
})(globalThis);
