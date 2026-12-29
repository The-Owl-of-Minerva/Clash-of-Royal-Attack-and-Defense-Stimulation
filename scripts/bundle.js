// Run from any working directory. No npm packages or network requests.
'use strict';
const { readFileSync, writeFileSync, mkdirSync } = require('node:fs');
const { resolve } = require('node:path');
const fromRoot = name => resolve(__dirname, '..', name);
const read = name => readFileSync(fromRoot(name), 'utf8');
const scripts = [];
const source = read('index.html')
  .replace(/<link rel="stylesheet" href="(.+?)">/, (_, css) => '<style>\n'+read(css)+'</style>')
  .replace(/  <script defer src="(.+?)"><\/script>\n/g, (_, js) => {
    const content = read(js);
    if (/<\/script/i.test(content)) throw Error('Unexpected script terminator in '+js);
    scripts.push('<script>\n'+content+'\n</script>');
    return '';
  })
  .replace('</body>', () => scripts.join('\n')+'\n</body>');
if (!scripts.length) throw Error('No scripts found in index.html');
mkdirSync(fromRoot('dist'), { recursive: true });
writeFileSync(fromRoot('dist/BastionLab.html'), source);
