// Belezou · gera o site estático em dist/ a partir de data/ofertas.json
// Rodado pela Cloudflare Pages a cada envio ao GitHub (comando: node build.mjs, saída: dist).
import { readFileSync, writeFileSync, mkdirSync, rmSync, copyFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

const SITE = 'https://belezou.pages.dev';
const TZ = 'America/Sao_Paulo';
const TETO = 60;
const CANAIS = {
  telegram: 'https://t.me/belezou',
  whatsapp: 'https://whatsapp.com/channel/0029VbEYaGkEFeXjwtq0Ok1D',
  instagram: 'https://instagram.com/belezoubr'
};

// ---------- dados ----------
const bruto = JSON.parse(readFileSync('data/ofertas.json', 'utf8'));
const CATS = bruto.categorias;
const agora = Date.now();
const erros = [];
const slugs = new Set();

const valida = o => {
  const e = [];
  if (!o.id) e.push('sem id');
  if (!o.slug || !/^[a-z0-9-]+$/.test(o.slug)) e.push('slug inválido');
  if (slugs.has(o.slug)) e.push('slug repetido'); slugs.add(o.slug);
  if (!o.nome) e.push('sem nome');
  if (!CATS[o.categoria]) e.push('categoria desconhecida: ' + o.categoria);
  if (!(o.preco > 0)) e.push('preço inválido');
  if (!/^https:\/\/(meli\.la|(www\.)?mercadolivre\.com\.br)\//.test(o.link || '')) e.push('link de afiliado ausente ou fora do Mercado Livre');
  if (o.imagem && !/^https:\/\//.test(o.imagem)) e.push('imagem sem https');
  if (!o.conferidoEm || isNaN(Date.parse(o.conferidoEm))) e.push('sem data de conferência');
  if (o.precoAnterior && !(o.precoAnterior.valor > o.preco)) e.push('preço anterior não é maior que o atual');
  if (o.cupom && !o.cupom.desconto) e.push('cupom sem descrição do desconto');
  if (!['ativo', 'pausado', 'expirado'].includes(o.status)) e.push('status inválido');
  return e;
};
for (const o of bruto.ofertas) { const e = valida(o); if (e.length) erros.push(`${o.id || o.nome}: ${e.join(', ')}`); }
if (erros.length) { console.error('Ofertas com problema:\n' + erros.join('\n')); process.exit(1); }

const encerrou = o => o.status === 'expirado' || (o.terminaEm && Date.parse(o.terminaEm) < agora);
const desconto = o => o.precoAnterior && o.precoAnterior.valor > o.preco ? Math.round((1 - o.preco / o.precoAnterior.valor) * 100) : 0;
const publicadas = bruto.ofertas.filter(o => o.status !== 'pausado');
const ativas = publicadas.filter(o => !encerrou(o) && o.preco <= TETO);
const porDesconto = [...ativas].sort((a, b) => desconto(b) - desconto(a) || a.preco - b.preco);
const porRecente = [...ativas].sort((a, b) => Date.parse(b.adicionadoEm) - Date.parse(a.adicionadoEm) || desconto(b) - desconto(a));
const comCupom = ativas.filter(o => o.cupom);
// recém-adicionadas sem repetir o que já está em Melhores ofertas
const recentes = () => { const ja = new Set(porDesconto.slice(0, 4).map(o => o.id)); return porRecente.filter(o => !ja.has(o.id)).slice(0, 4); };

// ---------- utilidades ----------
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = n => 'R$ ' + Number(n).toFixed(2).replace('.', ',');
const dataHora = iso => {
  const d = new Date(iso);
  const f = new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d);
  const p = Object.fromEntries(f.map(x => [x.type, x.value]));
  return `${p.day}/${p.month} às ${p.hour}h${p.minute === '00' ? '' : p.minute}`;
};
const dataLonga = iso => new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const urlOferta = o => `/oferta/${o.slug}`;
const hash = s => createHash('sha256').update(s).digest('hex').slice(0, 10);

// ---------- ícones ----------
const I = {
  busca: '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="m20 20-4-4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  relogio: '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 7v5l3 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  partilha: '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  externo: '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  check: '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4 10-10" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  cupom: '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="m9.5 14.5 5-5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  casa: '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11 12 4l9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  grade: '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  sino: '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a6 6 0 0 0-6 6v4l-2 3h16l-2-3V9a6 6 0 0 0-6-6z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M10 19a2 2 0 0 0 4 0" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  foto: '<svg width="48" height="48" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="9" cy="10" r="1.6" fill="currentColor"/><path d="m4 18 5-5 4 4 3-3 4 4" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
  tg: '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M21.5 3.5 2.8 10.7c-.9.4-.9 1.6 0 1.9l4.6 1.6 1.8 5.4c.3.8 1.3 1 1.9.4l2.6-2.5 4.6 3.4c.7.5 1.7.1 1.9-.7l3-15.2c.2-1-.8-1.8-1.7-1.5zM9.4 14.2l8.4-6.9-6.6 8.3-.4 3.3z" fill="currentColor"/></svg>',
  wa: '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5a9.5 9.5 0 0 0-8.2 14.3L2.5 21.5l4.8-1.3A9.5 9.5 0 1 0 12 2.5zm-3.3 5.2c.2 0 .4 0 .6.4l.8 1.9c.1.2.1.4 0 .6l-.4.6c-.1.2-.2.3 0 .6.4.7 1 1.4 1.6 1.9.7.6 1.3.9 1.6 1 .3.1.4.1.6-.1l.7-.8c.2-.3.4-.2.6-.1l1.9.9c.2.1.4.2.4.3.1.2.1.9-.2 1.6-.3.7-1.6 1.4-2.2 1.4-.6 0-1.3.3-4.2-.9-3.4-1.4-5.4-5-5.6-5.2-.1-.2-1.2-1.6-1.2-3.1s.8-2.2 1.1-2.5c.3-.3.6-.4.8-.4z" fill="currentColor"/></svg>',
  ig: '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17.3" cy="6.7" r="1.2" fill="currentColor"/></svg>'
};
const CI = {
  skincare: '<path d="M9 3h6v3H9zM8 6h8l1 4v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M10 13h4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
  cabelo: '<path d="M5 21V10a7 7 0 0 1 14 0v11M9 21v-8M15 21v-8M12 21v-6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
  maquiagem: '<path d="M9 21h6v-8H9zM10 13V8l4-4v9M8 21h8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
  perfume: '<path d="M10 3h4v3h-4zM12 6v2M6 12a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v7a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>',
  corpo: '<path d="M9 3h6M12 3v4M9.5 7h5v2.2a3 3 0 0 1 2.5 3V19a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-6.8a3 3 0 0 1 2.5-3z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"/><path d="M10 15c1.3 1.2 2.7 1.2 4 0" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
  unhas: '<path d="M10 3h4v6h-4zM7 11a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>'
};
const icCat = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${CI[k] || CI.skincare}</svg>`;

const SELO = (id = 's') => `<svg class="selo" viewBox="0 0 230 230" aria-hidden="true"><defs><path id="${id}p" d="M115 115m-82 0a82 82 0 1 1 164 0a82 82 0 1 1 -164 0"/><clipPath id="${id}c"><circle cx="115" cy="115" r="64"/></clipPath></defs><circle cx="115" cy="115" r="110" fill="#3E2A23"/><circle cx="115" cy="115" r="101" fill="none" stroke="#D9B77A" stroke-opacity=".55" stroke-width="1.2"/><g class="anel"><text font-family="Jost, sans-serif" font-weight="500" font-size="21" fill="#E9CF9B" letter-spacing="1"><textPath href="#${id}p" textLength="513.2" lengthAdjust="spacing">BELEZOU • BELEZOU • BELEZOU • BELEZOU • </textPath></text></g><circle cx="115" cy="115" r="64" fill="#1E120E"/><g clip-path="url(#${id}c)"><image class="batom" href="/assets/selo-batom.jpg" x="51.91" y="52.21" width="125.08" height="125.08" preserveAspectRatio="none"/></g><circle cx="115" cy="115" r="64" fill="none" stroke="#D9B77A" stroke-width="2.2"/></svg>`;

// ---------- peças ----------
// miniatura quadrada 448 px do próprio Mercado Livre para cards (3 a 4 vezes mais leve)
const mini = u => /\/D_NQ_NP_2X_[\w-]+-F\.webp$/.test(u) ? u.replace('/D_NQ_NP_2X_', '/D_Q_NP_2X_').replace(/-F\.webp$/, '-AB.webp') : u;
const foto = (o, tam = 'card', prioridade = false) => o.imagem
  ? `<img src="${esc(tam === 'card' || tam === 'mosaico' ? mini(o.imagem) : o.imagem)}" alt="${esc(o.nome)}" width="400" height="400" ${prioridade ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async" data-foto>`
  : `<span class="sem-foto" role="img" aria-label="Foto indisponível">${I.foto}</span>`;

const precoBloco = o => {
  const d = desconto(o);
  return `<div class="precos"><span class="preco">${brl(o.preco)}</span>${d ? `<span class="off">−${d}%</span>` : ''}</div>${o.precoAnterior ? `<span class="de" title="${esc(o.precoAnterior.fonte)}">Antes <s>${brl(o.precoAnterior.valor)}</s> no anúncio</span>` : ''}`;
};
const conferido = o => `<span class="conferido" data-conferido="${esc(o.conferidoEm)}">${I.relogio}<span>Conferido em ${dataHora(o.conferidoEm)}<span class="alerta"> · confira o preço atual</span></span></span>`;
const cupomBloco = o => o.cupom ? `<div class="cupom"><div><small>Cupom${o.cupom.condicoes ? ' · ' + esc(o.cupom.condicoes) : ''}</small><b>${esc(o.cupom.codigo || o.cupom.desconto)}</b>${o.cupom.codigo ? `<small>${esc(o.cupom.desconto)}</small>` : ''}</div>${o.cupom.codigo ? `<button type="button" data-copiar="${esc(o.cupom.codigo)}">Copiar</button>` : ''}</div>` : '';
const extras = o => `${o.freteGratis === true ? '<span class="frete">Frete grátis confirmado no anúncio</span>' : ''}${o.terminaEm && !encerrou(o) ? `<span class="timer" data-termina="${esc(o.terminaEm)}">${I.relogio}<span>termina em …</span></span>` : ''}${encerrou(o) ? '<span class="encerrada">Promoção encerrada</span>' : ''}`;
const comprar = (o, txt = 'Comprar no Mercado Livre') => `<a class="btn cheio" href="${esc(o.link)}" rel="sponsored nofollow noopener" target="_blank" data-compra="${esc(o.id)}">${esc(txt)}${I.externo}</a>`;
const partilhar = o => `<button class="partilha" type="button" data-partilha="${esc(o.slug)}" data-nome="${esc(o.nome)}" data-preco="${esc(brl(o.preco))}" aria-label="Compartilhar ${esc(o.nome)}">${I.partilha}</button>`;

const card = (o, h = 'h3') => {
  const d = desconto(o);
  return `<article class="card${encerrou(o) ? ' fim' : ''}" data-id="${esc(o.id)}" data-cat="${esc(o.categoria)}" data-preco="${o.preco}" data-desc="${d}" data-novo="${Date.parse(o.adicionadoEm)}" data-busca="${esc((o.nome + ' ' + (CATS[o.categoria] || '') + ' ' + (o.destaque || '')).toLowerCase())}">
  <a class="foto" href="${urlOferta(o)}" tabindex="-1" aria-hidden="true">${foto(o)}${d ? `<span class="off">−${d}%</span>` : ''}</a>
  <div class="corpo">
    <span class="cat">${esc(CATS[o.categoria])}</span>
    <${h}><a href="${urlOferta(o)}">${esc(o.nome)}</a></${h}>
    ${o.destaque ? `<p class="dest">${esc(o.destaque)}</p>` : ''}
    <div class="base">
      <div class="precos"><span class="preco">${brl(o.preco)}</span></div>
      ${o.precoAnterior ? `<span class="de" title="${esc(o.precoAnterior.fonte)}">Antes <s>${brl(o.precoAnterior.valor)}</s></span>` : ''}
      ${cupomBloco(o)}${extras(o)}
      ${conferido(o)}
      <div class="acts">${comprar(o, 'Comprar')}${partilhar(o)}</div>
    </div>
  </div>
</article>`;
};

// ---------- layout ----------
const fontes = '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Serif+Display&family=Jost:wght@500&family=Plus+Jakarta+Sans:wght@400..800&display=swap">';

const pagina = ({ titulo, descricao, caminho, imagem, jsonld, corpo, css, js, atual = 'inicio', noindex = false }) => `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(titulo)}</title>
<meta name="description" content="${esc(descricao)}">
${noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${SITE}${caminho}">`}
<meta name="theme-color" content="#FAF5EF">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Belezou">
<meta property="og:locale" content="pt_BR">
<meta property="og:title" content="${esc(titulo)}">
<meta property="og:description" content="${esc(descricao)}">
<meta property="og:url" content="${SITE}${caminho}">
${imagem ? `<meta property="og:image" content="${esc(imagem)}">` : ''}
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
${fontes}
<link rel="stylesheet" href="/assets/${css}">
${jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, '\\u003c')}</script>` : ''}
</head>
<body>
<a class="pular" href="#conteudo">Pular para o conteúdo</a>
<p class="aviso">Publicidade: links de afiliado do Mercado Livre. Ganhamos uma comissão quando você compra por eles, sem custo extra para você.</p>
<header class="topo">
  <div class="wrap">
    <a class="marca" href="/">${SELO('t')}<b>Belezou</b></a>
    <form class="busca" action="/" method="get" role="search">
      ${I.busca}<label class="sr" for="q">Buscar ofertas</label>
      <input id="q" name="q" type="search" placeholder="Buscar protetor, batom, perfume…" enterkeyhint="search" autocomplete="off">
      <button type="submit">Buscar</button>
    </form>
    <nav class="menu" aria-label="Principal">
      <a href="/#vitrine">Ofertas</a>
      <a href="/#categorias">Categorias</a>
      <a href="/#cupons">Cupons</a>
      <button type="button" data-abrir="folha-canais">Canais</button>
      <a class="btn cheio" href="${CANAIS.whatsapp}" target="_blank" rel="noopener">Receber ofertas</a>
    </nav>
  </div>
</header>
<main id="conteudo">
${corpo}
</main>
<footer class="rodape">
  <div class="wrap">
    <div>
      <a class="marca" href="/">${SELO('r')}<b>Belezou</b></a>
      <p>Ofertas de beleza até R$ ${TETO} garimpadas no Mercado Livre. Cada produto mostra quando o preço foi conferido.</p>
      <p><b>Transparência:</b> somos afiliados do Mercado Livre. Os botões de compra usam nossos links de afiliado e podemos receber comissão pelas compras, sem custo extra para você. Preço, estoque, frete, entrega e trocas são de responsabilidade do vendedor no Mercado Livre e podem mudar a qualquer momento.</p>
    </div>
    <div>
      <h2>Navegue</h2>
      <ul><li><a href="/#vitrine">Todas as ofertas</a></li><li><a href="/#categorias">Categorias</a></li><li><a href="/#cupons">Cupons</a></li><li><a href="/#como-conferimos">Como conferimos os preços</a></li></ul>
    </div>
    <div>
      <h2>Canais oficiais</h2>
      <ul><li><a href="${CANAIS.telegram}" target="_blank" rel="noopener">Telegram</a></li><li><a href="${CANAIS.whatsapp}" target="_blank" rel="noopener">Canal no WhatsApp</a></li><li><a href="${CANAIS.instagram}" target="_blank" rel="noopener">Instagram</a></li></ul>
    </div>
    <p class="base-rod">© ${new Date().getFullYear()} Belezou. Mercado Livre é marca do Mercado Livre. O Belezou é um site independente que participa do Programa de Afiliados do Mercado Livre.</p>
  </div>
</footer>
<nav class="barra" aria-label="Atalhos">
  <a href="/" ${atual === 'inicio' ? 'aria-current="page"' : ''}>${I.casa}<span>Início</span></a>
  <button type="button" data-abrir="folha-cats">${I.grade}<span>Categorias</span></button>
  <a href="/#cupons">${I.cupom}<span>Cupons</span></a>
  <button type="button" class="ponto" data-abrir="folha-canais">${I.sino}<span>Canais</span></button>
</nav>
<dialog class="folha" id="folha-cats" aria-labelledby="fc-t">
  <h2 id="fc-t">Categorias</h2>
  <div class="cats">${Object.entries(CATS).map(([k, v]) => `<a href="/?cat=${k}#vitrine" data-fechar><span class="ic">${icCat(k)}</span>${esc(v)}</a>`).join('')}</div>
  <button class="btn fechar" type="button" data-fechar>Fechar</button>
</dialog>
<dialog class="folha" id="folha-canais" aria-labelledby="fca-t">
  <h2 id="fca-t">Receba as ofertas primeiro</h2>
  <p>Entre no canal e receba os achados assim que forem conferidos. É grátis e você sai quando quiser.</p>
  ${botoesCanais()}
  <button class="btn fechar" type="button" data-fechar>Fechar</button>
</dialog>
<div id="aviso-toast" role="status" aria-live="polite"></div>
<script src="/assets/${js}" defer></script>
</body>
</html>`;

function botoesCanais() {
  return `<div class="botoes-canais">
    <a class="bc wa" href="${CANAIS.whatsapp}" target="_blank" rel="noopener">${I.wa}Canal no WhatsApp<small>seguir</small></a>
    <a class="bc tg" href="${CANAIS.telegram}" target="_blank" rel="noopener">${I.tg}Canal no Telegram<small>entrar</small></a>
    <a class="bc ig" href="${CANAIS.instagram}" target="_blank" rel="noopener">${I.ig}Instagram @belezoubr<small>seguir</small></a>
  </div>`;
}

// ---------- página inicial ----------
const home = (css, js) => {
  const top = porDesconto[0];
  const mosaico = porDesconto.slice(0, 3);
  const contCat = k => ativas.filter(o => o.categoria === k).length;
  const conferencias = ativas.map(o => Date.parse(o.conferidoEm));
  const corpo = `
<section class="banner" aria-labelledby="b-t">
  <div class="wrap">
    <div>
      <p class="olho">Achados de beleza até R$ ${TETO}</p>
      <h1 id="b-t">Beleza boa, <em>desconto de verdade.</em></h1>
      <p class="sub">Garimpamos ofertas de skincare, maquiagem, perfumes e cuidados no Mercado Livre. Cada produto mostra o preço e quando ele foi conferido. A compra é feita direto no Mercado Livre.</p>
      <div class="acoes">
        <a class="btn cheio" href="#vitrine">Ver as ofertas</a>
        <a class="btn claro" href="${CANAIS.whatsapp}" target="_blank" rel="noopener">${I.wa}Receber no WhatsApp</a>
      </div>
      <ul class="selos-confianca">
        <li>${I.check}Preço conferido produto a produto</li>
        <li>${I.check}Compra segura no Mercado Livre</li>
        <li>${I.check}Tudo até R$ ${TETO}</li>
      </ul>
    </div>
    ${mosaico.length ? `<div class="mosaico">${mosaico.map((o, i) => `<a href="${urlOferta(o)}"><span class="sr">${esc(o.nome)} por </span>${foto(o, 'mosaico', i === 0)}<span class="tag">${brl(o.preco)}${desconto(o) ? ` <b>−${desconto(o)}%</b>` : ''}</span></a>`).join('')}</div>` : ''}
  </div>
</section>

${top ? `<section class="secao" aria-labelledby="d-t">
  <div class="wrap">
    <div class="cab"><div><p class="olho">Oferta em destaque</p><h2 id="d-t">O maior desconto de hoje</h2></div></div>
    <article class="destaque">
      <a class="foto" href="${urlOferta(top)}" tabindex="-1" aria-hidden="true">${foto(top, 'destaque')}</a>
      <div class="info">
        <span class="cat">${esc(CATS[top.categoria])}</span>
        <h3><a href="${urlOferta(top)}">${esc(top.nome)}</a></h3>
        ${top.destaque ? `<p class="nota">${esc(top.destaque)}</p>` : ''}
        ${precoBloco(top)}
        ${cupomBloco(top)}${extras(top)}
        ${conferido(top)}
        <div class="acoes">${comprar(top)}${partilhar(top)}</div>
      </div>
    </article>
  </div>
</section>` : ''}

<section class="secao alt" id="categorias" aria-labelledby="c-t">
  <div class="wrap">
    <div class="cab"><div><p class="olho">Categorias</p><h2 id="c-t">O que você procura?</h2></div></div>
    <div class="cats">${Object.entries(CATS).map(([k, v]) => `<button type="button" data-cat="${k}"><span class="ic">${icCat(k)}</span>${esc(v)}<small>${contCat(k) ? contCat(k) + (contCat(k) > 1 ? ' ofertas' : ' oferta') : 'em breve'}</small></button>`).join('')}</div>
  </div>
</section>

${porDesconto.length > 1 ? `<section class="secao" aria-labelledby="m-t">
  <div class="wrap">
    <div class="cab"><div><p class="olho">Melhores ofertas</p><h2 id="m-t">Maiores descontos</h2><p>Calculados sobre o preço anterior mostrado no anúncio no momento da conferência.</p></div><a class="ver" href="#vitrine" data-ordem="desc">Ver todas</a></div>
    <div class="fileira">${porDesconto.slice(0, 4).map(o => card(o)).join('')}</div>
  </div>
</section>` : ''}

${recentes().length ? `<section class="secao alt" aria-labelledby="r-t">
  <div class="wrap">
    <div class="cab"><div><p class="olho">Recém-adicionadas</p><h2 id="r-t">Acabaram de entrar</h2></div><a class="ver" href="#vitrine" data-ordem="novo">Ver todas</a></div>
    <div class="fileira">${recentes().map(o => card(o)).join('')}</div>
  </div>
</section>` : ''}

<section class="secao" id="cupons" aria-labelledby="cu-t">
  <div class="wrap">
    <div class="cab"><div><p class="olho">Cupons</p><h2 id="cu-t">Cupons conferidos</h2><p>Só mostramos cupons que vimos funcionando no anúncio, com as condições de uso.</p></div></div>
    ${comCupom.length ? `<div class="lista-cupons">${comCupom.map(o => `<div class="ticket"><a class="nome" href="${urlOferta(o)}">${esc(o.nome)}</a>${cupomBloco(o)}${conferido(o)}${comprar(o, 'Usar no Mercado Livre')}</div>`).join('')}</div>`
      : `<div class="cupons-vazio"><span class="ic">${I.cupom}</span><p><b>Nenhum cupom ativo conferido agora.</b>Quando aparecer um cupom bom, ele chega primeiro nos nossos canais.</p><button class="btn" type="button" data-abrir="folha-canais">Avisar-me nos canais</button></div>`}
  </div>
</section>

<section class="secao alt" id="vitrine" aria-labelledby="v-t">
  <div class="wrap">
    <div class="cab"><div><p class="olho">Vitrine</p><h2 id="v-t">Todas as ofertas</h2></div><span class="contagem" id="contagem" aria-live="polite">${ativas.length} ofertas</span></div>
    <div class="filtros">
      <div class="chips" role="group" aria-label="Categoria">
        <button class="chip" type="button" data-cat="todas" aria-pressed="true">Todas</button>
        ${Object.entries(CATS).map(([k, v]) => `<button class="chip" type="button" data-cat="${k}" aria-pressed="false">${esc(v)}</button>`).join('')}
      </div>
      <div class="linha-filtro">
        <div class="chips" role="group" aria-label="Preço máximo">
          ${[20, 40, 60].map(t => `<button class="chip" type="button" data-teto="${t}" aria-pressed="${t === TETO}">Até R$ ${t}</button>`).join('')}
        </div>
        <label class="sr" for="ordem">Ordenar</label>
        <select id="ordem">
          <option value="desc">Maior desconto</option>
          <option value="preco">Menor preço</option>
          <option value="novo">Mais recentes</option>
        </select>
      </div>
    </div>
    <div class="grade" id="grade">
      ${porDesconto.map(o => card(o)).join('')}
      <div class="vazio" id="vazio" hidden><b>Nenhuma oferta com esses filtros.</b>Tente outra categoria, um valor maior ou outra palavra na busca.</div>
      ${ativas.length ? '' : '<div class="vazio"><b>Estamos garimpando novas ofertas.</b>Entre nos canais para ser avisada quando chegarem.</div>'}
    </div>
  </div>
</section>

<section class="secao" aria-labelledby="ca-t">
  <div class="wrap">
    <div class="canais">
      <div><p class="olho">Canais oficiais</p><h2 id="ca-t">Receba as ofertas antes de todo mundo</h2><p>As melhores ofertas acabam rápido. Nos canais você recebe o achado assim que ele é conferido, com foto, preço e link.</p></div>
      ${botoesCanais()}
    </div>
  </div>
</section>

<section class="secao alt" id="como-conferimos" aria-labelledby="cc-t">
  <div class="wrap">
    <div class="cab"><div><p class="olho">Transparência</p><h2 id="cc-t">Como conferimos os preços</h2></div></div>
    <p class="nota">Abrimos cada anúncio no Mercado Livre e anotamos o preço, o preço anterior exibido no próprio anúncio e a data e hora da conferência, que aparecem em cada produto. O desconto é calculado sobre esse preço anterior. Preços mudam o tempo todo: o valor que vale é o que aparece no Mercado Livre na hora da compra. Não inventamos avaliações, cupons ou descontos.</p>
  </div>
</section>`;
  const jsonld = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', '@id': SITE + '/#site', url: SITE + '/', name: 'Belezou', inLanguage: 'pt-BR', potentialAction: { '@type': 'SearchAction', target: SITE + '/?q={busca}', 'query-input': 'required name=busca' } },
      { '@type': 'Organization', '@id': SITE + '/#org', name: 'Belezou', url: SITE + '/', logo: SITE + '/apple-touch-icon.png', sameAs: Object.values(CANAIS) },
      { '@type': 'ItemList', name: 'Ofertas de beleza até R$ 60', itemListElement: porDesconto.map((o, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE + urlOferta(o), name: o.nome })) }
    ]
  };
  return pagina({
    titulo: 'Belezou · Ofertas de beleza até R$ 60 no Mercado Livre',
    descricao: `Ofertas de skincare, maquiagem, perfumes e cuidados até R$ ${TETO}, garimpadas no Mercado Livre, com a data em que cada preço foi conferido.`,
    caminho: '/', imagem: top && top.imagem, jsonld, corpo, css, js
  });
};

// ---------- página de cada oferta ----------
const paginaOferta = (o, css, js) => {
  const relacionados = ativas.filter(x => x.id !== o.id).sort((a, b) => (b.categoria === o.categoria) - (a.categoria === o.categoria) || desconto(b) - desconto(a)).slice(0, 4);
  const fim = encerrou(o);
  const corpo = `
<div class="wrap">
  <nav class="trilha" aria-label="Você está em"><a href="/">Início</a> › <a href="/?cat=${esc(o.categoria)}#vitrine">${esc(CATS[o.categoria])}</a> › <span>${esc(o.nome)}</span></nav>
  <article class="produto" data-id="${esc(o.id)}">
    <div class="foto">${foto(o, 'produto', true)}</div>
    <div class="info">
      <span class="cat">${esc(CATS[o.categoria])}</span>
      <h1>${esc(o.nome)}</h1>
      ${o.destaque ? `<p class="nota">${esc(o.destaque)}</p>` : ''}
      ${precoBloco(o)}
      ${cupomBloco(o)}${extras(o)}
      ${conferido(o)}
      <div class="acts">${comprar(o, fim ? 'Ver no Mercado Livre' : 'Comprar no Mercado Livre')}${partilhar(o)}</div>
      <p class="nota">Você será levada ao Mercado Livre. O preço final, o frete e o prazo aparecem lá antes de você confirmar a compra.</p>
      <dl class="ficha">
        <div><dt>Categoria</dt><dd>${esc(CATS[o.categoria])}</dd></div>
        <div><dt>Preço na conferência</dt><dd>${brl(o.preco)}</dd></div>
        ${o.precoAnterior ? `<div><dt>Preço anterior no anúncio</dt><dd>${brl(o.precoAnterior.valor)}</dd></div>` : ''}
        <div><dt>Conferido em</dt><dd>${esc(dataLonga(o.conferidoEm))}</dd></div>
        <div><dt>Frete grátis</dt><dd>${o.freteGratis === true ? 'Sim, confirmado' : 'Não confirmado'}</dd></div>
        <div><dt>Vendido e entregue por</dt><dd>Vendedor no Mercado Livre</dd></div>
      </dl>
      ${o.historico && o.historico.length ? `<div><h2 class="sr">Histórico de preço</h2><table class="historico"><caption class="sr">Histórico de preço registrado pelo Belezou</caption><thead><tr><th scope="col">Data da conferência</th><th scope="col">Preço</th></tr></thead><tbody>${[...o.historico].reverse().map(h => `<tr><td>${esc(dataLonga(h.data))}</td><td>${brl(h.preco)}</td></tr>`).join('')}</tbody></table><p class="nota">Histórico registrado pelo Belezou a partir das nossas conferências.</p></div>` : ''}
    </div>
  </article>
</div>
${relacionados.length ? `<section class="secao" aria-labelledby="rel-t"><div class="wrap"><div class="cab"><div><p class="olho">Veja também</p><h2 id="rel-t">Outras ofertas</h2></div><a class="ver" href="/#vitrine">Ver todas</a></div><div class="fileira">${relacionados.map(x => card(x, 'h3')).join('')}</div></div></section>` : ''}`;
  const jsonld = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Início', item: SITE + '/' }, { '@type': 'ListItem', position: 2, name: CATS[o.categoria], item: SITE + '/?cat=' + o.categoria }, { '@type': 'ListItem', position: 3, name: o.nome }] },
      { '@type': 'Product', name: o.nome, image: o.imagem ? [o.imagem] : undefined, category: CATS[o.categoria], description: o.destaque || undefined, offers: { '@type': 'Offer', price: o.preco.toFixed(2), priceCurrency: 'BRL', url: SITE + urlOferta(o), priceValidUntil: o.terminaEm || undefined } }
    ]
  };
  return pagina({
    titulo: `${o.nome} por ${brl(o.preco)} · Belezou`,
    descricao: `${o.nome} por ${brl(o.preco)}${desconto(o) ? ` (${desconto(o)}% abaixo do preço anterior do anúncio)` : ''} no Mercado Livre. Preço conferido em ${dataHora(o.conferidoEm)}.`,
    caminho: urlOferta(o), imagem: o.imagem, jsonld, corpo, css, js, atual: ''
  });
};

const pagina404 = (css, js) => pagina({
  titulo: 'Página não encontrada · Belezou', descricao: 'Esta página não existe ou a oferta saiu do ar.', caminho: '/404', noindex: true, css, js, atual: '',
  corpo: `<section class="secao"><div class="wrap"><p class="olho">Erro 404</p><h1>Essa página não existe ou a oferta saiu do ar.</h1><p class="nota grande">As ofertas mudam rápido. Veja o que está valendo hoje.</p><a class="btn cheio" href="/#vitrine">Ver ofertas de hoje</a></div></section>`
});

// ---------- gravar ----------
rmSync('dist', { recursive: true, force: true });
mkdirSync('dist/assets', { recursive: true });
mkdirSync('dist/oferta', { recursive: true });
const cssTxt = readFileSync('src/app.css', 'utf8');
const jsTxt = readFileSync('src/app.js', 'utf8').replace('__SITE__', SITE);
const css = `app.${hash(cssTxt)}.css`, js = `app.${hash(jsTxt)}.js`;
writeFileSync(`dist/assets/${css}`, cssTxt);
writeFileSync(`dist/assets/${js}`, jsTxt);
copyFileSync('src/selo-batom.jpg', 'dist/assets/selo-batom.jpg');
for (const f of ['favicon.svg', 'apple-touch-icon.png', '_headers']) if (existsSync('src/' + f)) copyFileSync('src/' + f, 'dist/' + f);
writeFileSync('dist/index.html', home(css, js));
for (const o of publicadas) writeFileSync(`dist/oferta/${o.slug}.html`, paginaOferta(o, css, js));
writeFileSync('dist/404.html', pagina404(css, js));
writeFileSync('dist/robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
const ultima = new Date(Math.max(...publicadas.map(o => Date.parse(o.conferidoEm)))).toISOString();
writeFileSync('dist/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${SITE}/</loc><lastmod>${ultima}</lastmod></url>\n${publicadas.map(o => `  <url><loc>${SITE}${urlOferta(o)}</loc><lastmod>${new Date(o.conferidoEm).toISOString()}</lastmod></url>`).join('\n')}\n</urlset>\n`);
console.log(`Belezou: ${ativas.length} ofertas ativas, ${publicadas.length} páginas de oferta, ${comCupom.length} com cupom.`);
