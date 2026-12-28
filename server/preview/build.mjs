// Makes preview/dist/index.html: the whole owner panel in one page, with demo data and no server.
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const root = new URL('..', import.meta.url).pathname;
const out = await build({
  entryPoints: [root + 'preview/main.js'], bundle: true, format: 'esm', target: 'es2022', minify: true, write: false, charset: 'utf8', loader: { '.sql': 'text' },
  external: ['node:fs', 'node:crypto', 'fs', 'path', 'crypto'], logLevel: 'warning',
  plugins: [{ name: 'preview', setup(b) {
    b.onResolve({ filter: /^\/(vendor\/|icons\.js)/ }, (a) => ({ path: root + 'public' + a.path }));
    b.onResolve({ filter: /^\.\/auth$/ }, () => ({ path: root + 'preview/auth.ts' }));
  } }],
});
const css = readFileSync(root + 'public/app.css', 'utf8').replace(/url\((\/fonts\/[^)]+)\)/g, (_, f) => `url(data:font/woff2;base64,${readFileSync(root + 'public' + f).toString('base64')})`);
const icon = readFileSync(root + 'public/icon-192.png').toString('base64');
const js = out.outputFiles[0].text.replaceAll('/icon-192.png', 'data:image/png;base64,' + icon).replaceAll('</script', '<\\/script').replaceAll('<!--', '<\\!--');
mkdirSync(root + 'preview/dist', { recursive: true });
writeFileSync(root + 'preview/dist/index.html', `<!DOCTYPE html>
<html lang="en-IN"><head><meta charset="utf-8"><title>Gym desk preview</title>
<meta name="claude:search" content="A working preview of a gym owner's admin panel with made-up members. The owner sees fees due, plans ending soon, UPI payments to confirm, door check-ins and walk-in enquiries, and can add members, take payments and print a door QR poster. It looks like an iPhone app: grouped lists, progress rings, bottom sheets and a tab bar, in light and dark.">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>${css}
#note{background:var(--fill);color:var(--second);padding:8px 16px;font-size:13px;text-align:center}
@media(min-width:860px){#note{margin-left:240px}}</style></head>
<body><p id="note">Preview with made-up members. Changes are lost when you reload. Owner password: demo</p><div id="app"><p style="padding:24px">Opening the demo gym…</p></div>
<script type="module">${js}</script></body></html>`);
console.log('preview/dist/index.html written');
