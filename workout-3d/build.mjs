// Puts the exercises into the panel and the member app. Run it after changing anything in src/.
//   npm run build               the player and the exercise list
//   npm run build -- pictures   also the small pictures, which needs Playwright
import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { EXERCISES } from './src/exercises.js';
const at = (p) => fileURLToPath(new URL(p, import.meta.url)), panel = at('../server/public/'), app = at('../member-app/assets/workout/');
mkdirSync(panel + 'workout', { recursive: true }); mkdirSync(app, { recursive: true });
const NOTE = '/* Made by workout-3d/build.mjs. Contains three.js, copyright three.js authors, MIT licence. */\n';
const bundle = async (code, format) => (await build({ stdin: { contents: code, resolveDir: at('src') }, bundle: true, format, target: 'chrome90', minify: true, write: false, legalComments: 'none', logLevel: 'warning', banner: { js: NOTE } })).outputFiles[0].text;

writeFileSync(panel + 'workout3d.js', await bundle("export { mountPlayer } from './player.js';", 'esm'));
const js = (await bundle("import { mountPlayer } from './player.js'; window.start = (id, mode) => mountPlayer(document.getElementById('box'), id, mode);", 'iife')).replaceAll('</script', '<\\/script');
writeFileSync(app + 'player.html', `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Exercise</title><meta name="viewport" content="width=device-width, initial-scale=1">
<style>html,body,#box{margin:0;height:100%;user-select:none;-webkit-user-select:none;font-family:sans-serif}</style></head><body><div id="box"></div><script>${js}</script></body></html>`);
const list = EXERCISES.map(({ id, name, part, works, tips }) => ({ id, name, part, works, tips }));
writeFileSync(app + 'exercises.json', JSON.stringify(list, null, 1) + '\n');
writeFileSync(panel + 'exercises.js', `// Made by workout-3d/build.mjs.\nexport default ${JSON.stringify(list.map((e) => ({ ...e, pic: `/workout/${e.id}.webp` })), null, 1)};\n`);

writeFileSync(at('../server/src/exercises.json'), JSON.stringify(Object.fromEntries(list.map((e) => [e.id, e.name])), null, 1) + '\n');

if (process.argv.includes('pictures')) {
  const { chromium } = createRequire(import.meta.url)('playwright');
  const code = await bundle("import { createStage } from './figure.js'; import { EXERCISES } from './exercises.js'; window.stage = createStage(document.querySelector('canvas'), { still: true }); window.show = (id) => { const e = EXERCISES.find((x) => x.id === id); stage.show({ ...e, view: [e.view[0], e.view[1], e.view[2] * 1.02] }); stage.at(e.still ?? .5); stage.draw(); };", 'iife');
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage({ viewport: { width: 200, height: 200 } });
  await p.setContent('<body style="margin:0;background:none"><canvas style="width:200px;height:200px;display:block"></canvas>'); await p.addScriptTag({ content: code });
  for (const { id } of EXERCISES) {
    await p.evaluate((x) => window.show(x), id); await p.waitForTimeout(150);
    const png = (await p.screenshot({ omitBackground: true })).toString('base64');
    const webp = await p.evaluate(async (d) => { const i = new Image(); i.src = 'data:image/png;base64,' + d; await i.decode(); const c = document.createElement('canvas'); c.width = c.height = 200; c.getContext('2d').drawImage(i, 0, 0); return c.toDataURL('image/webp', .85).split(',')[1]; }, png);
    for (const dir of [panel + 'workout/', app]) writeFileSync(dir + id + '.webp', Buffer.from(webp, 'base64'));
  }
  await b.close();
}
console.log('Panel and member app updated.');
