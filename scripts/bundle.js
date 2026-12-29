// Recreate the offline edition from the same source files as the static site.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const base = path.join(__dirname,'..');
const read = file => fs.readFileSync(path.join(base,file),'utf8');
function bundle() {
  const scripts=[];
  const html=read('index.html')
    .replace(/<link rel="stylesheet" href="([^"]+)">/g,(_,file)=>'<style>\n'+read(file)+'\n</style>')
    .replace(/  <script defer src="([^"]+)"><\/script>\n/g,(_,file)=>{
      const js=read(file);
      if(/<\/script/i.test(js)) throw Error('Invalid inline script '+file);
      scripts.push('<script>\n'+js+'\n</script>');
      return '';
    });
  if(!scripts.length || /<script [^>]*src=|<link rel="stylesheet"/.test(html)) throw Error('Check asset paths');
  return html.replace('</body>',()=>scripts.join('\n')+'\n</body>');
}
if(require.main===module){
  fs.mkdirSync(path.join(base,'dist'),{recursive:true});
  fs.writeFileSync(path.join(base,'dist/DefenseCoach.html'),bundle());
}
module.exports=bundle;
