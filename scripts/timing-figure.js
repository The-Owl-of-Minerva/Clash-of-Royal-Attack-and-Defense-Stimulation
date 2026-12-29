// Generate the bilingual README figure from the same 41 points as the offline UI.
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {sweep}=require('../coach/duel');
const {analyze}=require('../coach/robustness');
function figure(){
  const {points}=sweep('Hog Rider','Cannon');
  const {current,best}=analyze(points,10,2);
  const green='#17654f',ink='#122f2b',rust='#963821',slate='#516965',light='#e3eee8';
  const x=t=>245+(t-6)*86;
  const rect=(x,y,w,h,color,r=10)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${color}"/>`;
  const text=(x,y,size,str,color=ink,weight=500,anchor='start')=>
    `<text x="${x}" y="${y}" font-size="${size}" fill="${color}" font-weight="${weight}" text-anchor="${anchor}">${str}</text>`;
  const mid=(x,y,size,str,c,w)=>text(x,y,size,str,c,w,'middle');
  if(!current||!best||best.tick!==8)throw Error('Update the worked example for the current rule set.');
  const ticks=Array.from({length:7},(_,i)=>i+6);
  function row(stats,y){
    return [
      text(38,y+4,26,(stats.tick/10).toFixed(1)+' s',ink,700),
      text(38,y+28,14,'± 0.2 s',slate),
      ...ticks.map(i=>{
        if(i<stats.start||i>stats.end)return rect(x(i)-38,y-25,76,59,'#edf2ef');
        const dmg=points[i].damage,focus=i===stats.tick;
        return rect(x(i)-38,y-25,76,59,focus?green:dmg?'#fbe1d4':'#d4ecdf')+
          mid(x(i),y+12,23,dmg,focus?'white':dmg?rust:green,700);
      }),
      mid(901,y+13,25,stats.zero+' / '+stats.n,green,700),
      mid(1048,y+13,25,stats.mean.toFixed(1),ink,700)
    ].join('\n');
  }
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1140 366" width="1140" height="366" font-family="Arial, Noto Sans CJK SC, Microsoft YaHei, sans-serif" role="img" aria-labelledby="figtitle figdesc">',
    '<title id="figtitle">野猪骑士与加农炮 · Timing sensitivity</title>',
    '<desc id="figdesc">Modelled tower damage under uniform timing error. Moving the target delay from 1.0 to 0.8 seconds increases zero-damage outcomes from three to five out of five.</desc>',
    rect(0,0,1140,366,'#f7faf7',22),
    rect(0,0,1140,83,ink,20),rect(0,42,1140,41,ink,0),
    text(38,37,23,'野猪骑士 → 加农炮', 'white',700),
    text(38,63,16,'Hog Rider vs. Cannon',light),
    text(1100,38,19,'同一张防守牌，提前 0.2 秒', 'white',600,'end'),
    text(1100,63,16,'Same card, 0.2 seconds earlier',light,400,'end'),
    text(38,125,16,'目标 / Target',slate),
    ...ticks.map(t=>mid(x(t),125,16,(t/10).toFixed(1)+' s',slate)),
    mid(901,125,16,'无伤 / Zero',slate),mid(1048,125,16,'均值 / Mean',slate),
    row(current,167),row(best,238),
    rect(38,292,1062,1,'#c8dbd2',0),
    text(38,322,15,'格内为预计塔伤，深绿为目标时机。',ink,600),
    text(38,345,15,'Cells show tower damage in HP. Dark green marks the target delay.',slate),
    text(1100,322,15,'11 级 · 单塔 · 成功拉扯 · 规则估算',ink,600,'end'),
    text(1100,345,15,'Level 11 · One tower · Successful pull · Model estimates',slate,400,'end'),
    '</svg>\n'
  ].join('\n');
}
if(require.main===module)fs.writeFileSync(path.resolve(__dirname,'../docs/timing.svg'),figure());
module.exports=figure;
