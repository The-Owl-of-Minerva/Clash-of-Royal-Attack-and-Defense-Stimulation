#!/usr/bin/env node
// Recompute a calibration report from an anonymized browser export.
'use strict';
const fs=require('node:fs');
const {unpack,analyze}=require('../coach/calibration');
function run(args){
  if(args.length!==1||args[0]==='--help'){
    const hint='node scripts/calibrate.js <defense-calibration.json | --demo>';
    if(args[0]==='--help')return hint;
    throw new Error('用法 / Usage: '+hint);
  }
  const filename=args[0];
  if(filename==='--demo'){
    const {example}=require('../coach/evidence-ui');
    return JSON.stringify({format:'defense-assessment-v1',synthetic:true,...analyze(example)},null,2);
  }
  if(fs.statSync(filename).size>1024*1024)throw new Error('文件超过 1 MiB。');
  const data=unpack(JSON.parse(fs.readFileSync(filename,'utf8')));
  return JSON.stringify({format:'defense-assessment-v1',...analyze(data)},null,2);
}
if(require.main===module){
  try{console.log(run(process.argv.slice(2)));}
  catch(e){console.error(e.message);process.exitCode=1;}
}
module.exports=run;
