// Offline, one-lane exposure model. All times are in seconds, all hits in HP.
// No game process, game assets, networking, or random rollouts are involved.
(function(root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports=factory(require('./catalog.js'));
  else root.Duel=factory(root.DuelCards);
})(globalThis, function(cards) {
  'use strict';
  const byId=new Map(cards.map(c=>[c.id,c]));
  const tower={hp:3052,hit:109,rate:0.8,range:7.5,first:0.4};
  // Two engine ticks per displayed tenth. Keep sub-tenth events (e.g. arrow waves)
  // on the original clock; quantize a requested start only once, never early.
  const ticksPerSecond=20, delaySteps=40;
  const startTick=seconds=>Math.ceil(seconds*ticksPerSecond-1e-9);
  const speeds={'Slow':0.9,'Medium':1.2,'Fast':1.8,'Very Fast':2.4};
  const siege=['X-Bow','Mortar','Princess'];
  const arrivals=['Miner','Goblin Barrel','Graveyard','Goblin Drill'];
  const groups=['Goblin Gang','Rascals','Goblinstein'];
  const champions=['Little Prince','Skeleton King','Golden Knight','Mighty Miner','Archer Queen','Monk','Goblinstein','Boss Bandit','Barbarian King'];
  const split={Golem:2,'Elixir Golem':2,'Lava Hound':6,'Battle Ram':2,'Goblin Cage':1,
    'Skeleton Barrel':7,'Suspicious Bush':2,'Goblin Giant':2,Tombstone:4,'Goblin Drill':2,
    'Barbarian Hut':1,'Goblin Hut':1,'Night Witch':1};
  const spawns={Tombstone:2,'Goblin Drill':1,'Goblin Hut':1,'Barbarian Hut':3,'Night Witch':2,Witch:4,Furnace:1};
  // These omissions can reverse the result. Never promote their rows to a clean defense.
  const caveats={
    'Phoenix':'只算首次倒下，未推演凤凰蛋孵化。',
    'Goblin Demolisher':'只计第一阶段，未计半血后的冲塔爆破。',
    'Goblin Machine':'只算主拳，副火箭需要实际间距。',
    'Cannon Cart':'按一段总血量计算，半血驻停和建筑换锁需复核。',
    'Mother Witch':'未计诅咒产生的野猪。',
    'Goblin Curse':'只计范围伤害，未生成转化后的哥布林。',
    'Fisherman':'未计拉钩位移和开国王塔。',
    'Tornado':'只计伤害，实际拉扯和开国王塔取决于落点。',
    'Royal Ghost':'未计隐身窗口。',
    'Bandit':'未计突袭及无敌帧。','Boss Bandit':'未计突袭及无敌帧。',
    'Mega Knight':'计入防守落地伤害，未计后续跃击。',
    'Bowler':'未计击退和重新接敌。',
    'Giant Snowball':'未计击退和减速。',
    'Ice Wizard':'计入防守登场伤害，未计持续减速。',
    'Electro Giant':'近战反伤仅作近似，未计皇冠塔反伤。',
    'Skeleton Barrel':'落点与亡语范围须核对。',
    'Giant Skeleton':'亡语只按面板伤害估算，需核对炸弹与塔的距离及倍率。',
    'Mortar':'未判定迫击炮盲区。','Ram Rider':'计入骑手副攻，未计套索减速。',
    'Goblin Giant':'只计倒下后出现的投矛手，未计背上投矛。',
    'Suspicious Bush':'草丛按隐身处理，现身位置需要复核。',
    'Elixir Golem':'只比较下牌费用，分裂送费另计。',
    'Firecracker':'按单轮散射命中估算，后坐和穿透未计。',
    'Royal Recruits':'按同路三人估算，未计另一条路。',
    'Poison':'假设全程在圈内，未计移速变化。','Earthquake':'假设全程在圈内，未计移速变化。',
    'Graveyard':'按均匀间隔生成，随机落点可能影响锁定。',
    'Goblin Drill':'按塔边出土、间隔产兵和两只亡语哥布林估算。',
    'Lumberjack':'未计阵亡后的狂暴区域。','Rage':'只计直接伤害，未计加速。',
    'Sparky':'按尚未蓄力计算，已蓄力或重置时需复核。',
    'Monk':'计入第三击，未计击退和主动技能。',
    'Hunter':'按贴脸弹丸全中估算，距离较远时会高估。',
    'Goblin Hut':'按持续触发产兵估算，未判定实际感知距离。'
  };
  function get(id) {
    const c=byId.get(id);
    if(!c) throw RangeError('未知卡牌 '+id);
    return c;
  }
  function find(query='') {
    const norm=s=>s.toLowerCase().replace(/[.\s-]/g,'');
    const q=norm(query);
    return cards.filter(c=>[c.id,c.name,...c.aliases].some(s=>norm(s).includes(q)));
  }
  function prepare(id,source,ground) {
    if(id==null) return null;
    const mirror=id==='Mirror', clone=id==='Clone';
    const base=get(id);
    if((mirror||clone)&&(!source||['Mirror','Clone'].includes(source)||
      (clone&&get(source).kind!=='troop'))) return {...base,needs:true};
    const c=(mirror||clone)?get(source):base;
    const land=c.id==='Spirit Empress'&&ground;
    const upgrade=u=>mirror?{...u,...u.lv12}:u;
    let units=(land?c.units.slice(1):c.units).map(upgrade);
    if(clone)units=units.map(u=>({...u,hp:1,shield:u.shield?1:0,entry:0}));
    const cost=clone?3:(land?3:c.cost)+(mirror?1:0);
    const label=(mirror?'镜像 · ':clone?'克隆 · ':'')+c.name+(land?'（地面）':'');
    return {...c,name:label,cost,units,mirror,clone,spell:c.spell?upgrade(c.spell):null};
  }
  function initial(c) {
    if(!c || c.id==='Goblin Curse') return [];
    return c.units.slice(0,groups.includes(c.id)?2:1);
  }
  const count=(c,p)=>c.id==='Royal Recruits'?3:(p.count||1);
  const allowed=(p,q)=>p.target==='both'||(p.target==='ground'&&!q.air)||
    (p.target==='building'&&q.building)||(p.target==='troop'&&!q.building);
  function opening(c) {
    if(!c||c.needs||!initial(c).length)return null;
    if(arrivals.includes(c.id)||siege.includes(c.id))return 0;
    const p=initial(c)[0];
    return Math.round(10*Math.max(0,tower.range-(p.range||0.8))/(speeds[p.speed]||1.2))/10;
  }
  function spellHit(s,n,building) {
    if(building&&s.buildingHit)return s.buildingHit;
    if(s.middle&&n>1)return n>4?s.crowd:s.middle;
    return s.hit;
  }
  // Independent arithmetic check. No movement, tower help or retaliation.
  function preview(a,d) {
    const p=initial(a)[0];
    if(!p||!d||d.needs)return null;
    const n=initial(a).reduce((sum,u)=>sum+count(a,u),0);
    const s=d.spell;
    const wave=s&&(!s.ground||!p.air)?spellHit(s,n,p.building):0;
    const unit=initial(d).find(q=>q.hit&&allowed(q,p));
    const shots=unit?.shots||1,hit=(unit?.hit||0)*shots;
    const variable=!unit?.rate||unit.maxHit||unit.combo||unit.melee||unit.charge||unit.part==='Rider'||
      ['Little Prince','Electro Wizard','Hunter','Firecracker','Sparky'].includes(d.id);
    // Per-projectile ceilings avoid transferring shield overkill to the body.
    const hits=hit&&!variable?Math.ceil((Math.ceil(p.hp/unit.hit)+Math.ceil((p.shield||0)/unit.hit))/shots):null;
    const total=wave*(s?.waves||0);
    return {wave,total,hits,hit,hp:p.hp,shield:p.shield||0,bodyCount:n,
      seconds:hits&&unit.rate?(unit.first??0.5)+(hits-1)*unit.rate:null};
  }
  function calculate(attackId,defenseId,options={}) {
    const {towers=1,delay=0,pull=true,approach,attackSource,defenseSource,attackGround=false,
      defenseGround=false,compact=true,charged=false,gap=3.5,trace=false}=options;
    if(!Number.isFinite(gap)||gap<0||gap>7||![0,1,2].includes(towers)||!Number.isFinite(delay)||delay<0||delay>4||
       (approach!=null&&(!Number.isFinite(approach)||approach<0||approach>10)))throw RangeError('参数超出训练范围');
    get(attackId);
    const a=prepare(attackId,attackSource,attackGround), d=prepare(defenseId,defenseSource,defenseGround);
    const delta=a.cost==null||d?.needs&&d.cost==null?null:a.cost-(d?.cost||0);
    const events=[], notes=[];
    const approachTime=arrivals.includes(a.id)||siege.includes(a.id)?0:approach??opening(a);
    const report={attack:a,defense:d,delta,events,notes,approach:approachTime,preview:preview(a,d),
      delay,effectiveDelay:null,firstTowerHit:null,firstTowerLock:null,buildingLock:null,
      defenseAttacks:0,lastDefenseAttack:null,
      damage:null,time:null,hits:0,other:0,successful:false,status:'context',left:null,remaining:null};
    if(a.needs||d?.needs) {
      if([a,d].some(c=>c?.needs&&c.id==='Mirror'))notes.push('先指定镜像前一张牌。镜像费用按原牌加 1 计算。');
      if([a,d].some(c=>c?.needs&&c.id==='Clone'))notes.push('空场没有克隆目标。可指定已有部队，单独估算其复制体。');
      return report;
    }
    let uncertain=false;
    function caution(message){uncertain=true;if(!notes.includes(message))notes.push(message);}
    for(const c of [a,d])if(c){
      if(c.mirror)notes.push(c.name+'按 12 级计算。');
      if(c.mirror&&c.scaledMirror)caution('平衡调整后的 12 级改动项按 11 级数值的 1.1 倍估计。');
      if(c.clone)caution('只计算 1 血复制体，不含本体和本体费用。');
      if(champions.includes(c.id))notes.push(c.name+'未开启主动技能。');
    }
    if(a.kind==='building'&&!siege.includes(a.id)&&a.id!=='Goblin Drill'){
      notes.push('该建筑本身不能主动过河。本题只对比面板和拆建筑能力，不把等待算作成功防守。');
      if(a.units.length>1)notes.push('产兵和破笼后的进攻须另看释放时机。');
      const p=report.preview;
      if(p){
        if(p.total)notes.push('忽略自然衰减并假设全中，建筑本体剩余 '+Math.max(0,p.hp-p.total)+' 血。');
        else if(p.hits)notes.push('忽略反击和自然衰减，一名防守单位拆掉本体需要 '+p.hits+' 轮，约 '+Number(p.seconds.toFixed(2))+' 秒。');
        else if(!p.hit)notes.push('守牌没有能直接伤害建筑本体的初始攻击。');
      }
      return {...report,status:'passive'};
    }
    if(a.kind==='spell'&&!['Goblin Barrel','Graveyard','Barbarian Barrel','Royal Delivery'].includes(a.id)){
      const s=a.spell;
      const damage=s.crown*s.waves;
      notes.push('假设直击一座塔，全段命中，范围内没有其他目标。普通下牌无法抵消已落塔的直接法伤。');
      if(['Void','Lightning','Vines'].includes(a.id))caution('额外目标可能改变法术分配，当前仅按单塔计算。');
      if(trace)events.push([0,a.name+' · 每段塔伤 '+s.crown+' × '+s.waves]);
      return {...report,damage,other:damage,status:uncertain?'partial':'leak'};
    }
    if(a.id==='Royal Delivery'||a.id==='Barbarian Barrel')notes.push('攻方按滚桶或速递结算后，幸存部队满血过河计算。');
    for(const c of [a,d])if(c){
      if(caveats[c.id])caution(c.name+' · '+caveats[c.id]);
      if(c.units[0]?.maxHit)caution('递增攻击按分段升温近似，换目标或被晕时重算。');
      if(c.units[0]?.spawn)caution('召唤物按固定批次与间隔进入交战区。');
      if(c.units[0]?.charge)notes.push(charged?'假设第一次接触已冲锋。':'按第一次接触时没有冲锋计算。');
      if(c.id==='Goblin Barrel')notes.push('飞桶按三只哥布林同时落地计算。');
      if(c.id==='Little Prince')caution('小王子按持续站定逐步加速估算。');
    }
    if(a.id==='Goblin Barrel'&&d&&!d.spell)
      caution('正中桶的三角站位可能让部分哥布林直接锁塔，守方站位需复核。');
    if(a.id==='Balloon')notes.push('气球按剩余到塔时间不超过 0.5 秒时亡语能炸塔估算，临界值请用录像复核。');
    if(a.id==='Battle Ram'||a.id==='Prince'||a.id==='Dark Prince')
      notes.push('请按接敌状态设置冲锋开关。');
    if(d?.id==='Vines')caution('藤蔓绑定首批目标，未计空中单位落地后的索敌变化。');
    const far=siege.includes(a.id);
    const distance=arrivals.includes(a.id)||far?0:gap;
    const walkSpeed=speeds[initial(a)[0]?.speed]||1.2;
    const contact=Math.min(distance,approachTime*walkSpeed);
    report.gap=contact;
    if(d?.id==='Void')notes.push('虚空法术的延迟指区域生效，首次伤害另等 0.8 秒。');
    if(far)notes.push('攻方已架好且位于塔射程外，守牌生效时即视为能接触攻方。');
    if(d&&d.kind==='building'&&!pull)notes.push('假定攻方没有被建筑拉走，建筑仍可在射程内输出。');
    if(d&&initial(a)[0]?.air&&!report.preview?.wave&&!report.preview?.hit)
      notes.push('初始防守单位的主攻打不到空中目标。仍要考虑建筑吸引、召唤物及塔火。');
    if(d?.id==='The Log')notes.push('只打地面，未折算击退带来的额外时间。');
    if(d&&initial(d)[0]?.target==='building'&&!initial(a)[0]?.building)
      notes.push('防守方主力只打建筑，不能主动攻击这支部队。');
    if(d&&initial(d)[0]?.target==='building'&&initial(a)[0]?.target!=='building')
      caution('只打建筑的守方部队按能短暂承伤估算，实际会继续移动。');
    const step=1/ticksPerSecond, limit=30, EPS=0.00001, scheduled=startTick(delay);
    let now=0,damage=0,other=0,hits=0,towerNext=tower.first,defended=!d,spellIndex=0;
    const sides=[[],[]],pending=[];
    let bound=null;
    const alive=i=>sides[i].filter(x=>x.hp>0);
    const log=message=>{if(trace&&events.length<140)events.push([now,message]);};
    const due=t=>t<=now+EPS;
    const total=i=>alive(i).reduce((v,x)=>v+Math.ceil(x.hp)+x.shield,0);
    function towerHit(amount,who,extra=false) {
      if(!amount||damage>=tower.hp)return;
      report.firstTowerHit??=now;
      const taken=Math.min(amount,tower.hp-damage);
      damage+=taken;
      if(extra)other+=taken;else hits++;
      log(who+' 命中塔 −'+taken+' HP');
    }
    function deploy(side,c,index,n,walk) {
      const p=c.units[index];
      if(!p)return;
      for(let i=0;i<n;i++) {
        const reach=p.range??0.8;
        const approachLeft=Math.max(0,contact-now*walkSpeed);
        const first=p.first??(c.id==='Sparky'?4:0.5);
        const wait=side?Math.max(0,approachLeft-reach)/(walkSpeed+(speeds[p.speed]||0)):0;
        sides[side].push({p,c,index,side,walk,hp:p.hp,shield:p.shield||0,born:now,first,
          next:now+first+wait,stun:0,lock:null,chain:0,parry:0,
          spawn:p.spawn?now+0.5:Infinity,aux:now+0.5,dead:false,hidden:c.id==='Suspicious Bush'&&!index});
      }
    }
    function start(side,c) {
      log((side?'守方生效 · ':'攻方进入窗口 · ')+c.name);
      initial(c).forEach((p,i)=>{
        if(c.id==='Graveyard'){
          for(let j=0;j<p.count;j++)pending.push({at:now+j*0.75,side,c});
        }else deploy(side,c,i,count(c,p),side?0:approachTime);
      });
      if(!side&&c.id==='Goblin Drill')towerHit(c.spell.crown,'钻机出土',true);
    }
    function hurt(x,value,stun=0) {
      if(x.hp<=0)return;
      if(x.shield>0)x.shield=Math.max(0,x.shield-value);
      else x.hp=Math.max(0,x.hp-value);
      if(stun>0){
        const until=now+stun;
        x.next+=Math.max(0,until-Math.max(now,x.stun));x.stun=Math.max(until,x.stun);x.chain=0;
      }
    }
    function casualties() {
      // Resolve a full damage wave before adding the units it releases.
      let fallen;
      while((fallen=sides.flat().filter(x=>!x.dead&&x.hp<=0)).length) {
        for(const x of fallen){
          x.dead=true;
          const {p,c,side,index,walk}=x;
          if(p.death){
            if(!side&&walk<=0.5+EPS)towerHit(p.death,c.name+'亡语',true);
            const targets=alive(1-side).filter(y=>{
              if(y.p.air&&['Bomb Tower','Skeleton Barrel'].includes(c.id))return false;
              return x.lock===y||y.lock===x&&(y.p.range||0)<=1.6||contact===0;
            });
            for(const y of targets.slice(0,compact?undefined:1))hurt(y,p.death);
          }
          const number=!index?split[c.id]:c.id==='Elixir Golem'&&index===1?2:0;
          if(number){
            deploy(side,c,index+1,number,walk);
            log(c.name+' 释放 '+number+' 个后续单位');
          }
        }
      }
    }
    function cast() {
      const s=d?.spell;
      const startAt=report.effectiveDelay+(d?.id==='Void'?0.8:0);
      if(!s||spellIndex>=s.waves||!due(startAt+spellIndex*(d.id==='Arrows'?0.15:1)))return;
      const pool=alive(0).filter(x=>!s.ground||!x.p.air);
      if(s.limit)pool.sort((x,y)=>y.hp-x.hp);
      if(!bound&&(d.id==='Vines'||!compact&&d.id==='Arrows'))bound=pool.slice(0,compact?s.limit:1);
      const victims=bound?bound.filter(x=>x.hp>0):pool.slice(0,compact?s.limit:1);
      for(const x of victims)hurt(x,spellHit(s,pool.length,x.p.building),s.stun);
      log(d.name+' 第 '+(++spellIndex)+' 段命中 '+victims.length+' 个目标');
      casualties();
    }
    function targetable(x,y){
      if(y.hidden||!allowed(x.p,y.p))return false;
      if(!x.side&&(!pull&&y.p.building||x.lock==='tower'))return false;
      return true;
    }
    function point(x,primary) {
      const {p,c}=x;
      let value=p.hit;
      if(p.maxHit)value=x.chain>=10?p.maxHit:x.chain>=5?Math.round(p.maxHit/4):p.hit;
      if(p.charge&&charged&&!x.spent)value=p.charge;
      if(p.combo&&x.chain%3===2)value=p.combo;
      if(p.melee&&primary&&primary.p.range<=1.6)value=p.melee;
      return value;
    }
    function act(x){
      if(x.hp<=0||!due(x.stun)||x.born>now)return;
      const {c,p,side}=x;
      const enemies=alive(1-side);
      if(c.id==='Ram Rider'&&!x.index&&due(x.aux)){
        const victim=enemies.find(y=>!y.p.building&&!y.hidden);
        if(victim){hurt(victim,c.units[1].hit);x.aux=now+c.units[1].rate;}
      }
      if(!p.hit&&p.target!=='building')return;
      const targets=enemies.filter(y=>y.hp>0&&targetable(x,y));
      const target=targets[0];
      if(!target&&side)return;
      if(target&&!side&&!x.lock&&x.walk>EPS){
        const reach=p.range??0.8;
        const stepToContact=Math.max(0,contact-now*walkSpeed-reach);
        if(stepToContact>EPS){
          x.walk=Math.max(0,x.walk-step);
          return;
        }
      }
      if(!target&&x.walk>EPS){x.walk=Math.max(0,x.walk-step);return;}
      const lock=target||'tower';
      if(x.lock!==lock){
        x.chain=0;
        if(!side){
          if(!target&&report.firstTowerLock==null){
            report.firstTowerLock=now;
            log(c.name+' 首次锁定公主塔');
          }
          if(target?.p.building&&report.buildingLock==null){
            report.buildingLock=now;
            log(c.name+' 首次锁定防守建筑');
          }
          if(target?.p.building&&pull&&!x.detour&&x.walk>EPS){
            x.walk+=1.5/walkSpeed;x.detour=true;
          }
          x.next=Math.max(x.next,now+x.first);
        }
        x.lock=lock;
      }
      if(!due(x.next))return;
      const amount=point(x,target),shots=p.shots||1;
      if(!target){
        towerHit(p.crown??(amount*shots),c.name);
      }else{
        // Count each defender's attack once, regardless of projectiles or splash targets.
        if(side){
          report.defenseAttacks++;
          report.lastDefenseAttack=now;
        }
        const centerBarrel=side&&a.id==='Goblin Barrel'&&c.id==='Fire Spirit';
        const victims=(p.splash&&compact)?targets.slice(0,centerBarrel?2:undefined):targets.slice(0,p.chain||1);
        const volleys=c.id==='Electro Wizard'?shots:1;
        for(let i=0;i<volleys;i++){
          const group=volleys===1?victims:[targets[i%targets.length]];
          for(const y of group){
            if(y.c.id==='Ronin'&&!p.air&&p.range<=1.6&&due(y.parry)){
              hurt(x,amount*2);y.parry=now+3.5;log('浪人格挡并反击');continue;
            }
            for(let j=0;j<shots/volleys;j++)hurt(y,amount,p.stun);
            if(y.p.reflect&&p.range<=1.6)hurt(x,y.p.reflect,y.p.reflectStun);
          }
        }
        log(c.name+' → '+target.c.name+' · 首个目标余 '+(Math.ceil(target.hp)+target.shield)+' HP');
      }
      x.chain++;x.spent=true;
      if(!p.rate)x.hp=0;
      const rate=c.id==='Little Prince'?Math.max(0.4,1.2-Math.floor(x.chain/3)*0.4):p.rate;
      x.next=Math.max(now,x.stun)+(rate||1);
      casualties();
    }
    start(0,a);
    for(let k=0;k<=limit*ticksPerSecond;k++){
      now=k/ticksPerSecond;
      if(!defended&&k>=scheduled){
        report.effectiveDelay=now;
        defended=true;start(1,d);
        const p=initial(d)[0];
        if(p?.entry){
          const victims=alive(0).filter(y=>allowed(p,y.p)).slice(0,compact?undefined:1);
          for(const y of victims)hurt(y,p.entry,p.stun);
          log(d.name+' 登场命中 '+victims.length+' 个目标');
          casualties();
        }
      }
      for(const q of pending)if(!q.done&&due(q.at)){deploy(q.side,q.c,0,1,0);q.done=true;}
      for(const x of sides.flat()){
        if(x.hp<=0)continue;
        if(x.p.life&&now>x.born)x.hp=Math.max(0,x.hp-x.p.hp*step/x.p.life);
        if(x.hp>0&&due(x.spawn)&&spawns[x.c.id]){
          deploy(x.side,x.c,1,spawns[x.c.id],x.walk);
          x.spawn=now+x.p.spawn;
        }
      }
      casualties();
      if(defended)cast();
      if(towers&&!far&&due(towerNext)){
        const target=alive(0).find(x=>!x.hidden);
        if(target){
          for(let i=0;i<towers;i++)hurt(target,tower.hit);
          log('公主塔 × '+towers+' · 目标余 '+(Math.ceil(target.hp)+target.shield)+' HP');
          towerNext=now+tower.rate;casualties();
        }
      }
      for(const x of alive(1))act(x);
      for(const x of alive(0))act(x);
      if(damage>=tower.hp||(!alive(0).length&&!pending.some(q=>!q.side&&!q.done)))break;
    }
    const left=total(0), remaining=total(1);
    const unresolved=left>0&&damage<tower.hp;
    if(unresolved)caution('30 秒内仍有进攻单位存活，只记录窗口内伤害。');
    if(a.id==='Balloon'&&damage===0&&other===0&&alive(0).length===0&&now>=approachTime-0.8&&now<approachTime&&d?.kind!=='building')
      caution('气球亡语接近判定边界，请核对落点。');
    if(damage>=tower.hp)notes.push('伤害按一座满血公主塔封顶。');
    if(!defended&&d)notes.push('本次防守生效前结果已确定，费差仍按计划出费计算。');
    if(defended&&d?.kind==='building'&&pull){
      if(report.buildingLock!=null){
        const detour=sides[0].some(x=>x.detour);
        notes.push('攻方在 '+report.buildingLock.toFixed(2)+' 秒首次锁定建筑。'+(detour?'绕行按额外 1.5 格估算。':''));
      }else if(report.firstTowerLock!=null&&report.firstTowerLock<report.effectiveDelay){
        notes.push('攻方在 '+report.firstTowerLock.toFixed(2)+' 秒已经锁塔，建筑生效太晚，未能拉走目标。');
      }
    }
    const status=uncertain?'partial':damage?'leak':'clear';
    log(left?'窗口结束，进攻方仍有单位':'进攻方已清空');
    // A tower-only clear never earns credit for spending an extra card.
    const successful=status==='clear'&&delta>0&&!!d&&defended&&
      calculate(attackId,null,{...options,trace:false}).damage>0;
    return {...report,status,damage,time:now,hits,other,left,remaining,successful};
  }
  function sweep(attackId,defenseId,options={}) {
    const settings={...options,trace:false,delay:0};
    const base=calculate(attackId,null,settings);
    const first=calculate(attackId,defenseId,settings);
    const points=[],windows=[],changes=[];
    const scan={points,windows,changes,base};
    if(!defenseId||first.time==null)return scan;
    // Evaluate every point. In particular, a later spirit jump may catch more units.
    for(let i=0;i<=delaySteps;i++){
      const p=i===0?first:calculate(attackId,defenseId,{...settings,delay:i/10});
      const prev=points[i-1];
      points.push(p);
      if(prev&&(prev.damage!==p.damage||prev.status!==p.status||
        prev.hits!==p.hits||prev.other!==p.other||
        (prev.effectiveDelay==null)!==(p.effectiveDelay==null)))changes.push(i);
      if(p.status!=='clear'||p.effectiveDelay==null||base.status!=='leak')continue;
      const last=windows[windows.length-1];
      if(last&&last.end===i-1)last.end=i;
      else windows.push({start:i,end:i});
    }
    return scan;
  }
  return {cards,get,find,prepare,initial,opening,calculate,tower,sweep,delaySteps};
});
