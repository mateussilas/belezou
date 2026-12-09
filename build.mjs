// Belezou · build da Cloudflare Pages (comando: node build.mjs, saída: dist)
// 1. valida data/ofertas.json (cópia de segurança das ofertas)
// 2. gera o site estático de reserva em dist/ (usado se o banco D1 falhar)
// 3. publica os arquivos de estilo e script com nome versionado
// 4. grava lib/gerado.mjs com esses nomes, para as Functions usarem
import { readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { SITE, validaOferta, montarSite } from './lib/site.mjs';

const hash = s => createHash('sha256').update(s).digest('hex').slice(0, 10);

const dados = JSON.parse(readFileSync('data/ofertas.json', 'utf8'));
const slugs = new Set();
const erros = dados.ofertas.flatMap(o => { const e = validaOferta(o, dados.categorias, slugs); return e.length ? [`${o.id || o.nome}: ${e.join(', ')}`] : []; });
if (erros.length) { console.error('Ofertas com problema:\n' + erros.join('\n')); process.exit(1); }

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist/assets', { recursive: true });
mkdirSync('dist/oferta', { recursive: true });

const publicar = (src, nome, troca = s => s) => {
  const txt = troca(readFileSync(src, 'utf8'));
  const [base, ext] = nome.split('.');
  const final = `${base}.${hash(txt)}.${ext}`;
  writeFileSync(`dist/assets/${final}`, txt);
  return final;
};
const css = publicar('src/app.css', 'app.css');
const js = publicar('src/app.js', 'app.js', s => s.replace('__SITE__', SITE));
const adminCss = publicar('src/admin.css', 'admin.css');
const adminJs = publicar('src/admin.js', 'admin.js');
writeFileSync('lib/gerado.mjs', `// gerado pelo build.mjs, não editar\nexport const ASSETS = ${JSON.stringify({ css, js, adminCss, adminJs })};\n`);

copyFileSync('src/selo-batom.jpg', 'dist/assets/selo-batom.jpg');
for (const f of ['favicon.svg', 'apple-touch-icon.png', '_headers']) if (existsSync('src/' + f)) copyFileSync('src/' + f, 'dist/' + f);

// site estático de reserva
const site = montarSite(dados, { css, js });
writeFileSync('dist/index.html', site.home());
for (const o of site.publicadas) writeFileSync(`dist/oferta/${o.slug}.html`, site.oferta(o.slug));
writeFileSync('dist/404.html', site.p404());
writeFileSync('dist/robots.txt', `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\n\nSitemap: ${SITE}/sitemap.xml\n`);
writeFileSync('dist/sitemap.xml', site.sitemap());
// cópia das ofertas para a primeira carga do banco
writeFileSync('dist/dados-iniciais.json', JSON.stringify(dados));
// só estas rotas passam pelas Functions; o resto é arquivo estático
writeFileSync('dist/_routes.json', JSON.stringify({ version: 1, include: ['/', '/oferta/*', '/sitemap.xml', '/admin', '/admin/*', '/api/*'], exclude: ['/assets/*'] }));

console.log(`Belezou: ${site.ativas.length} ofertas ativas na reserva estática; assets ${css}, ${js}, ${adminCss}, ${adminJs}.`);
