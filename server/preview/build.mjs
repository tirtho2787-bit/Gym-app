// Makes preview/dist/index.html: the whole owner panel in one page, with demo data and no server.
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url));
const out = await build({
  entryPoints: [root + 'preview/main.js'], bundle: true, format: 'esm', target: 'es2022', minify: true, write: false, charset: 'utf8', loader: { '.sql': 'text', '.png': 'binary' },
  external: ['node:fs', 'node:crypto', 'fs', 'path', 'crypto'], logLevel: 'warning',
  plugins: [{ name: 'preview', setup(b) {
    b.onResolve({ filter: /^\/(vendor\/|(icons|exercises|workout3d)\.js)/ }, (a) => ({ path: root + 'public' + a.path }));
    b.onResolve({ filter: /^\.\/auth$/ }, () => ({ path: root + 'preview/auth.ts' }));
  } }],
});
const css = readFileSync(root + 'public/app.css', 'utf8').replace(/url\((\/fonts\/[^)]+)\)/g, (_, f) => `url(data:font/woff2;base64,${readFileSync(root + 'public' + f).toString('base64')})`);
const icon = readFileSync(root + 'public/icon-192.png').toString('base64');
const js = out.outputFiles[0].text.replaceAll('/icon-192.png', 'data:image/png;base64,' + icon)
  .replace(/\/workout\/[a-z]+\.webp/g, (f) => 'data:image/webp;base64,' + readFileSync(root + 'public' + f).toString('base64')).replaceAll('</script', '<\\/script').replaceAll('<!--', '<\\!--');
mkdirSync(root + 'preview/dist', { recursive: true });
writeFileSync(root + 'preview/dist/index.html', `<!DOCTYPE html>
<html lang="en-IN"><head><meta charset="utf-8"><title>Gym desk preview</title>
<meta name="claude:search" content="A working preview of a gym owner's admin panel with made-up members. The owner sees fees due, plans ending soon, UPI payments to confirm, door check-ins and walk-in enquiries, builds workout plans from 12 exercises with 3D animations, and can add members, take payments, set the logo, rules and plans, and print a door QR poster. A seller page adds gyms. It looks like an iPhone app: grouped lists, progress rings, bottom sheets and a tab bar, in light and dark.">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>${css}
#note{background:var(--fill);color:var(--second);padding:8px 16px;font-size:13px;text-align:center}#note button{color:var(--tint);font-weight:600;padding:8px;min-height:36px}#note button[aria-pressed=true]{color:var(--label);text-decoration:underline;text-underline-offset:4px}
@media(min-width:860px){#note{margin-left:240px}}</style></head>
<body><div id="note"><p>Preview with made-up data. Reloading resets it.</p><p>View as <button data-gym="9000000001">Demo Fitness</button><button data-gym="9000000002">Iron Yard</button><button data-gym="">Seller</button></p></div><div id="app"><p style="padding:24px">Opening the demo gym…</p></div>
<script type="module">${js}</script></body></html>`);
console.log('preview/dist/index.html written');
