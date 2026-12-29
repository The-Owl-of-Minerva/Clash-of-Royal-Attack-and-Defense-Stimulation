// Static inputs shared by the Node dataset builder and the offline inference page.
// No training labels, simulated events, end-of-fight statistics or learned normalization.
(function(root,factory){
  if(typeof module!=='undefined'&&module.exports)module.exports=factory(require('./duel.js'));
  else root.DefenseFeatures=factory(root.Duel);
})(globalThis,function(duel){
  'use strict';
  const {cards,initial,opening,tower}=duel;
  const version='duel-v1';
  const speeds={Slow:0.9,Medium:1.2,Fast:1.8,'Very Fast':2.4};
  const squash=(x,scale)=>x/(x+scale);
  const signed=(x,scale)=>x/(Math.abs(x)+scale);
  const canHit=(p,q)=>p.target==='both'||(p.target==='ground'&&!q.air)||
    (p.target==='building'&&q.building)||(p.target==='troop'&&!q.building);
  const volley=p=>p.hit*(p.shots||1);
  const coverage=(p,n)=>Math.max(1,p.splash?n:Math.min(p.chain||1,n));
  const sideNames=['cost','total_hp','lead_hp','lead_shield','count','air','building',
    'buildings_only','speed','range','first','period','volley','dps','area'];
  const names=Object.freeze([
    ...sideNames.map(s=>'attack_'+s),...sideNames.map(s=>'defense_'+s),
    'no_play','cost_gap','delay','towers','pull','approach','lock_margin','hit_margin',
    'tower_coverage','tower_pressure','attack_death','attack_followup','attack_crown_hit',
    'defense_followup','spell','spell_wave','spell_waves','entry','stun',
    'can_strike','can_block','can_burst','windup_margin','guard_time','retaliation',
    'volley_ratio','dps_ratio','burst_ratio','support_ratio','combined_pressure'
  ]);

  // Only the initial formation contributes to the main statistics. Count a
  // mixed formation by subgroup, not by multiplying the first unit's stats.
  function describe(card){
    const units=initial(card).map(p=>({...p,n:card.id==='Royal Recruits'?3:p.count||1}));
    const p=units[0]||{};
    const sum=f=>units.reduce((total,u)=>total+f(u)*u.n,0);
    const hp=sum(u=>u.hp+(u.shield||0)), n=sum(()=>1);
    const dps=sum(u=>u.rate?volley(u)/u.rate:0);
    const speed=speeds[p.speed]||0;
    const first=p.first??(card.id==='Sparky'?4:p.hp?0.5:0);
    const cost=card.cost||0;
    const side=[cost/10,squash(hp,1200),squash(p.hp||0,800),squash(p.shield||0,220),
      squash(n,2),+!!p.air,+!!p.building,+(p.target==='building'),speed/2.4,(p.range||0)/12,
      first/4,(p.rate||0)/5,squash(sum(volley),300),squash(dps,270),+!!(p.splash||p.chain)];
    return {id:card.id,side,units,p,hp,n,speed,first,cost,spell:card.spell,
      approach:opening(card)||0,followup:+(card.units.length>units.length||!!p.spawn),
      outside:['Princess','X-Bow','Mortar'].includes(card.id)};
  }
  const roster=new Map(cards.map(c=>[c.id,describe(c)]));
  const skip=describe({id:null,units:[]});
  function lookup(id){
    const card=roster.get(id);
    if(!card)throw new RangeError('未知卡牌 '+id);
    return card;
  }

  // A closed-form capacity estimate against the leading target. All units
  // stay alive for this estimate. No targeting, casualties or turn order
  // are resolved here. Limit per-hit overkill on weak units.
  function capacity(side,enemy){
    let first=0,perSecond=0;
    if(enemy.n)for(const u of side.units){
      if(!canHit(u,enemy.p))continue;
      const perHit=Math.min(volley(u),enemy.p.hp+(enemy.p.shield||0));
      const total=perHit*u.n*coverage(u,enemy.n);
      first+=total;
      if(u.rate)perSecond+=total/u.rate;
    }
    return {first,perSecond};
  }
  function burst(d,a){
    const spell=d.spell;
    if(!spell||!a.n||(spell.ground&&a.p.air))return 0;
    if(a.p.building&&spell.buildingHit)return spell.buildingHit;
    if(spell.middle&&a.n>1)return a.n>4?spell.crowd:spell.middle;
    return spell.hit;
  }

  function encode(attackId,defenseId,{delay=0,towers=1,pull=true}={}){
    if(!Number.isFinite(delay)||delay<0||delay>4||![0,1,2].includes(towers)||typeof pull!=='boolean')
      throw new RangeError('无效的单防条件');
    const a=lookup(attackId), d=defenseId===null?skip:lookup(defenseId);
    const noPlay=d===skip;
    // Skipping a play has no deployment time or building placement.
    const wait=noPlay?0:delay, lure=!!d.p.building&&pull;
    const hitTime=a.approach+a.first;
    const aimTime=hitTime-wait;
    const support=a.outside?0:towers;
    const towerDps=support*tower.hit/tower.rate;
    const hp=Math.max(1,a.hp), speed=a.speed||1.2;
    const towerPressure=seconds=>squash(towerDps*Math.max(0,seconds),hp);
    const offense=capacity(a,d),defense=capacity(d,a);
    const canBlock=!!d.n&&canHit(a.p,d.p)&&(!d.p.building||lure)&&wait<=a.approach;
    // A tank or pull buys time even when the defending card cannot fire.
    const guard=canBlock?Math.min(12,d.hp/Math.max(1,offense.perSecond||offense.first)+
      (lure?1.5/speed:0)):0;
    const wave=burst(d,a);
    const spellDamage=wave?(wave*d.spell.waves*Math.min(a.n,d.spell.limit||a.n)):0;
    const entry=a.n&&canHit(d.p,a.p)?(d.p.entry||0)*a.n:0;
    const stun=wave?(d.spell.stun||0):defense.first?(d.p.stun||0):0;
    const distance=Math.min(3.5,a.approach*speed);
    const windup=d.first+Math.max(0,distance-wait*speed-(d.p.range??0.8))/(speed+d.speed);
    const margin=aimTime-windup;
    // Approximate the opening damage budget, assuming constant DPS and no deaths.
    const runway=margin+guard+stun;
    const fire=runway<0?0:defense.first+runway*defense.perSecond;
    const window=hitTime+guard+stun;
    const total=fire+spellDamage+entry+towerDps*window;
    return [...a.side,...d.side,
      +noPlay,(a.cost-d.cost)/10,wait/4,towers/2,+lure,a.approach/8,
      signed(a.approach-wait,1),signed(aimTime,1),support/2,towerPressure(hitTime),
      squash(a.p.death||0,200),a.followup,squash(a.p.crown??a.p.hit??0,250),
      d.followup,+!!d.spell,squash(wave,250),squash(d.spell?.waves||0,2),squash(entry,250),
      squash(stun,1),+(defense.first>0),+canBlock,+(spellDamage+entry>0),
      d.n?signed(margin,1):0,squash(guard,3),squash(offense.perSecond,Math.max(1,d.hp)),
      squash(defense.first,hp),squash(defense.perSecond,hp),squash(spellDamage+entry,hp),
      towerPressure(window),squash(total,hp)];
  }
  return {version,names,encode};
});
