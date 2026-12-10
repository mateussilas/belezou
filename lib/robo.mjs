// Belezou · robô de ofertas.
// Garimpa no Mercado Livre (API oficial), guarda sugestões na fila, publica no site e no Telegram
// depois que o link de afiliado chega, e reconfere os preços das ofertas que ele publicou.
// O link de afiliado NUNCA é montado aqui: ele vem do gerador oficial, pelo botão do painel.
import { COLS, paraLinha, auditar, diaBR } from './db.mjs';
import { TETO, SITE } from './site.mjs';

const API = 'https://api.mercadolibre.com';
const CATEGORIA_ML = 'MLB1246'; // Beleza e Cuidado Pessoal
export const BUSCAS = [
  ['skincare', 'skincare'], ['maquiagem', 'maquiagem'], ['cabelo', 'cabelo'],
  ['perfume', 'body splash'], ['corpo', 'hidratante corporal'], ['unhas', 'esmalte'],
  ['maquiagem', 'batom'], ['skincare', 'protetor solar'], ['perfume', 'perfume'], ['cabelo', 'mascara capilar']
];
export const AJUSTES_PADRAO = { ligado: true, descontoMin: 15, porDia: 8, inicio: 8, fim: 22, telegram: true };
const FONTE = 'Preço riscado no anúncio do Mercado Livre, conferido pelo robô do Belezou';

const agoraIso = () => new Date().toISOString();
const horaBR = (ms = Date.now()) => new Date(ms - 3 * 3600e3).getUTCHours();
const slugify = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').split('-').filter(Boolean).slice(0, 8).join('-');
const brl = n => 'R$ ' + Number(n).toFixed(2).replace('.', ',');
const escH = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const urlLimpa = u => { try { const x = new URL(String(u)); return (x.origin + x.pathname).replace(/\/$/, '').toLowerCase(); } catch { return ''; } };

// ---------- configuração guardada no banco ----------
export async function lerConfig(env, chaves) {
  const r = await env.DB.prepare(`SELECT chave, valor FROM config WHERE chave IN (${chaves.map(() => '?').join(',')})`).bind(...chaves).all();
  return Object.fromEntries(r.results.map(x => [x.chave, x.valor]));
}
export const gravarConfig = (env, chave, valor) => env.DB.prepare('INSERT INTO config (chave, valor) VALUES (?,?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor').bind(chave, String(valor));
export async function ajustes(env) {
  const c = await lerConfig(env, ['ajustes']);
  try { return { ...AJUSTES_PADRAO, ...JSON.parse(c.ajustes || '{}') }; } catch { return { ...AJUSTES_PADRAO }; }
}

// ---------- Mercado Livre: acesso ----------
export async function trocarCodigo(env, code, redirect) {
  const r = await fetch((env.ML_API || API) + '/oauth/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ grant_type: 'authorization_code', client_id: env.ML_APP_ID, client_secret: env.ML_CLIENT_SECRET, code, redirect_uri: redirect })
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw new Error(d.message || d.error || 'o Mercado Livre recusou a autorização');
  await guardarToken(env, d);
}
async function guardarToken(env, d) {
  await env.DB.batch([
    gravarConfig(env, 'ml_access', d.access_token),
    gravarConfig(env, 'ml_expira', String(Date.now() + (Number(d.expires_in) || 21600) * 1000)),
    ...(d.refresh_token ? [gravarConfig(env, 'ml_refresh', d.refresh_token)] : []),
    gravarConfig(env, 'ml_conectado_em', agoraIso())
  ]);
}
export async function tokenML(env) {
  const c = await lerConfig(env, ['ml_access', 'ml_expira', 'ml_refresh']);
  if (c.ml_access && Number(c.ml_expira) > Date.now() + 5 * 60e3) return c.ml_access;
  if (!c.ml_refresh) throw new Error('Mercado Livre não conectado');
  if (!env.ML_APP_ID || !env.ML_CLIENT_SECRET) throw new Error('faltam ML_APP_ID ou ML_CLIENT_SECRET na Cloudflare');
  const r = await fetch((env.ML_API || API) + '/oauth/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ grant_type: 'refresh_token', client_id: env.ML_APP_ID, client_secret: env.ML_CLIENT_SECRET, refresh_token: c.ml_refresh })
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw new Error('não consegui renovar o acesso ao Mercado Livre: ' + (d.message || d.error || r.status));
  await guardarToken(env, d);
  return d.access_token;
}
async function ml(env, caminho) {
  const r = await fetch((env.ML_API || API) + caminho, { headers: { Authorization: 'Bearer ' + await tokenML(env), Accept: 'application/json' } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Mercado Livre respondeu ${r.status} em ${caminho.split('?')[0]}: ${d.message || d.error || ''}`);
  return d;
}

// foto em boa resolução a partir da miniatura da busca
export function fotoGrande(thumb) {
  const m = String(thumb || '').match(/D_(?:[A-Z0-9]+_)*?(\d+-[A-Z]{3}\d+_\d+)-[A-Z]+\.(?:jpe?g|webp|png)/);
  return m ? `https://http2.mlstatic.com/D_NQ_NP_2X_${m[1]}-F.webp` : String(thumb || '').replace(/^http:/, 'https:');
}

// ---------- 1. garimpo ----------
export async function garimpar(env, { buscas = 2 } = {}) {
  const aj = await ajustes(env);
  const c = await lerConfig(env, ['garimpo_vez']);
  let vez = Number(c.garimpo_vez) || 0;
  const conhecidos = new Set((await env.DB.prepare('SELECT ml_id FROM fila').all()).results.map(r => r.ml_id));
  const novos = [], log = [];
  for (let i = 0; i < buscas; i++, vez++) {
    const [cat, termo] = BUSCAS[vez % BUSCAS.length];
    const d = await ml(env, `/sites/MLB/search?category=${CATEGORIA_ML}&q=${encodeURIComponent(termo)}&price=*-${TETO}.0&limit=50`);
    let n = 0;
    for (const it of d.results || []) {
      const preco = Number(it.price), orig = Number(it.original_price);
      if (!it.id || conhecidos.has(it.id) || it.condition !== 'new' || !(preco > 0) || preco > TETO) continue;
      if (!(orig > preco)) continue;
      const desconto = Math.round((1 - preco / orig) * 100);
      if (desconto < aj.descontoMin || desconto > 90) continue;
      if (!it.permalink || !/^https:\/\/(www\.|produto\.)?mercadolivre\.com\.br\//.test(it.permalink)) continue;
      conhecidos.add(it.id); n++;
      novos.push({ ml_id: it.id, titulo: String(it.title || '').slice(0, 160), categoria: cat, preco, preco_original: orig, desconto, imagem: fotoGrande(it.thumbnail), url: it.permalink.split('#')[0], frete_gratis: it.shipping && it.shipping.free_shipping ? 1 : 0 });
    }
    log.push(`${termo}: ${n} novas`);
  }
  const agora = agoraIso();
  const st = novos.slice(0, 25).map(x => env.DB.prepare('INSERT OR IGNORE INTO fila (ml_id, titulo, categoria, preco, preco_original, desconto, imagem, url, frete_gratis, status, criada_em, atualizada_em) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(x.ml_id, x.titulo, x.categoria, x.preco, x.preco_original, x.desconto, x.imagem, x.url, x.frete_gratis, 'nova', agora, agora));
  // sugestões sem link há mais de 3 dias saem da fila (o preço já pode ter mudado)
  st.push(env.DB.prepare("UPDATE fila SET status = 'vencida', atualizada_em = ? WHERE status = 'nova' AND criada_em < ?").bind(agora, new Date(Date.now() - 3 * 864e5).toISOString()));
  st.push(gravarConfig(env, 'garimpo_vez', vez), gravarConfig(env, 'garimpo_ultimo', agora));
  await env.DB.batch(st);
  return { novas: Math.min(novos.length, 25), log };
}

// ---------- 2. links que chegam do gerador oficial ----------
export async function receberLinks(env, links) {
  const pend = (await env.DB.prepare("SELECT ml_id, url FROM fila WHERE status IN ('nova','inelegivel')").all()).results;
  const porUrl = Object.fromEntries(pend.map(p => [urlLimpa(p.url), p.ml_id]));
  const agora = agoraIso(), st = [];
  let ok = 0, ruins = 0;
  for (const l of links.slice(0, 50)) {
    const id = porUrl[urlLimpa(l.origin_url)];
    if (!id) continue;
    const curto = String(l.short_url || '');
    if (/^https:\/\/meli\.la\/[A-Za-z0-9]+$/.test(curto)) {
      st.push(env.DB.prepare("UPDATE fila SET status = 'pronta', link = ?, motivo = NULL, atualizada_em = ? WHERE ml_id = ?").bind(curto, agora, id)); ok++;
    } else {
      st.push(env.DB.prepare("UPDATE fila SET status = 'inelegivel', motivo = ?, atualizada_em = ? WHERE ml_id = ?").bind(String(l.message || 'o gerador não aceitou este produto').slice(0, 160), agora, id)); ruins++;
    }
  }
  if (st.length) await env.DB.batch(st);
  return { ok, ruins };
}

// ---------- 3. publicar ----------
export function textoPost(x, link) {
  const linhas = [x.titulo, '', `De ${brl(x.preco_original)} por ${brl(x.preco)} (${x.desconto}% OFF)`];
  if (x.frete_gratis) linhas.push('🚚 Frete grátis');
  linhas.push('', '🛒 ' + link, '', 'Preço conferido agora; pode mudar a qualquer momento.', '#publi');
  return linhas.join('\n');
}
function textoTelegram(x, link) {
  return `<b>${escH(x.titulo)}</b>\n\nDe <s>${brl(x.preco_original)}</s> por <b>${brl(x.preco)}</b> (${x.desconto}% OFF)` +
    (x.frete_gratis ? '\n🚚 Frete grátis' : '') +
    `\n\n🛒 ${escH(link)}\n\n<i>Preço conferido agora; pode mudar a qualquer momento.</i>\n#publi · <a href="${SITE}">mais ofertas no Belezou</a>`;
}
async function enviarTelegram(env, x) {
  if (!env.TELEGRAM_TOKEN) return 'sem token';
  const chat = env.TELEGRAM_CANAL || '@belezou';
  const base = `${env.TELEGRAM_API || 'https://api.telegram.org'}/bot${env.TELEGRAM_TOKEN}/`;
  let r = await fetch(base + 'sendPhoto', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: chat, photo: x.imagem, caption: textoTelegram(x, x.link), parse_mode: 'HTML' }) });
  let d = await r.json().catch(() => ({}));
  if (!d.ok) { // foto recusada: manda só o texto
    r = await fetch(base + 'sendMessage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: chat, text: textoTelegram(x, x.link), parse_mode: 'HTML' }) });
    d = await r.json().catch(() => ({}));
  }
  return d.ok ? 'ok:' + d.result.message_id : 'erro: ' + String(d.description || r.status).slice(0, 120);
}

export async function publicarUma(env, mlId, { forcar = false } = {}) {
  const aj = await ajustes(env);
  const x = mlId
    ? await env.DB.prepare("SELECT * FROM fila WHERE ml_id = ? AND status = 'pronta'").bind(mlId).first()
    : await env.DB.prepare("SELECT * FROM fila WHERE status = 'pronta' ORDER BY desconto DESC, criada_em LIMIT 1").first();
  if (!x) return { publicou: false, motivo: 'nada pronto' };
  if (!forcar) {
    const h = horaBR();
    if (!aj.ligado) return { publicou: false, motivo: 'robô desligado' };
    if (h < aj.inicio || h >= aj.fim) return { publicou: false, motivo: 'fora do horário' };
    const inicioDia = new Date(Date.parse(diaBR() + 'T00:00:00-03:00')).toISOString();
    const hoje = await env.DB.prepare('SELECT COUNT(*) AS n, MAX(publicada_em) AS ult FROM fila WHERE publicada_em >= ?').bind(inicioDia).first();
    if (hoje.n >= aj.porDia) return { publicou: false, motivo: 'limite do dia' };
    const intervalo = Math.max(30, Math.floor((aj.fim - aj.inicio) * 60 / aj.porDia)) * 60e3;
    if (hoje.ult && Date.now() - Date.parse(hoje.ult) < intervalo - 5 * 60e3) return { publicou: false, motivo: 'aguardando intervalo' };
  }
  const agora = agoraIso();
  // confere o preço de novo antes de publicar: nada de anunciar preço velho
  const it = await ml(env, `/items/${encodeURIComponent(x.ml_id)}?attributes=id,price,original_price,status`);
  const preco = Number(it.price), orig = Number(it.original_price);
  const desconto = orig > preco ? Math.round((1 - preco / orig) * 100) : 0;
  if (it.status !== 'active' || !(preco > 0) || preco > TETO || desconto < aj.descontoMin) {
    await env.DB.prepare("UPDATE fila SET status = 'descartada', motivo = ?, atualizada_em = ? WHERE ml_id = ?").bind(`mudou antes de publicar (agora ${brl(preco || 0)}, ${desconto}% off)`, agora, x.ml_id).run();
    return { publicou: false, motivo: 'preço mudou; descartada' };
  }
  Object.assign(x, { preco, preco_original: orig, desconto });
  const id = x.ml_id.toLowerCase().replace(/[^a-z0-9]/g, '');
  let slug = slugify(x.titulo) || id;
  if (await env.DB.prepare('SELECT 1 FROM ofertas WHERE slug = ? AND id != ?').bind(slug, id).first()) slug = slug + '-' + id.slice(-5);
  const o = { id, slug, status: 'ativo', nome: x.titulo, categoria: x.categoria, preco, precoAnterior: { valor: orig, fonte: FONTE }, destaque: '', link: x.link, imagem: x.imagem, cupom: null, freteGratis: x.frete_gratis ? true : null, terminaEm: null, conferidoEm: agora, adicionadoEm: agora };
  const l = paraLinha(o, agora);
  await env.DB.batch([
    env.DB.prepare(`INSERT OR REPLACE INTO ofertas (${COLS.join(',')}) VALUES (${COLS.map(() => '?').join(',')})`).bind(...COLS.map(k => l[k])),
    env.DB.prepare('INSERT INTO historico_precos (oferta_id, data, preco) VALUES (?,?,?)').bind(id, agora, preco),
    env.DB.prepare("UPDATE fila SET status = 'publicada', oferta_id = ?, preco = ?, preco_original = ?, desconto = ?, publicada_em = ?, atualizada_em = ? WHERE ml_id = ?").bind(id, preco, orig, desconto, agora, agora, x.ml_id),
    auditar(env, 'robo_publicou', id, `${x.titulo} · ${brl(preco)} (${desconto}% off)`)
  ]);
  const tg = aj.telegram ? await enviarTelegram(env, x) : 'desligado';
  await env.DB.prepare('UPDATE fila SET telegram = ? WHERE ml_id = ?').bind(tg, x.ml_id).run();
  return { publicou: true, id, telegram: tg };
}

// ---------- 4. reconferir preços do que o robô publicou ----------
export async function conferirPrecos(env) {
  const pub = (await env.DB.prepare("SELECT f.ml_id, f.oferta_id, o.preco, o.status FROM fila f JOIN ofertas o ON o.id = f.oferta_id WHERE f.status = 'publicada' AND o.status = 'ativo' ORDER BY o.conferido_em LIMIT 40").all()).results;
  const agora = agoraIso(), st = [];
  let mudou = 0, saiu = 0;
  for (let i = 0; i < pub.length; i += 20) {
    const grupo = pub.slice(i, i + 20);
    const d = await ml(env, `/items?ids=${grupo.map(g => g.ml_id).join(',')}&attributes=id,price,original_price,status`);
    for (const r of d) {
      const g = grupo.find(x => x.ml_id === (r.body && r.body.id)); if (!g || r.code !== 200) continue;
      const preco = Number(r.body.price), orig = Number(r.body.original_price);
      if (r.body.status !== 'active' || !(preco > 0) || preco > TETO) {
        st.push(env.DB.prepare("UPDATE ofertas SET status = 'expirado', conferido_em = ?, atualizado_em = ? WHERE id = ?").bind(agora, agora, g.oferta_id), auditar(env, 'robo_expirou', g.oferta_id, `saiu do ar ou passou do teto (${brl(preco || 0)})`)); saiu++;
      } else if (preco !== g.preco) {
        st.push(env.DB.prepare('UPDATE ofertas SET preco = ?, preco_anterior = ?, preco_anterior_fonte = ?, conferido_em = ?, atualizado_em = ? WHERE id = ?').bind(preco, orig > preco ? orig : null, orig > preco ? FONTE : null, agora, agora, g.oferta_id),
          env.DB.prepare('INSERT INTO historico_precos (oferta_id, data, preco) VALUES (?,?,?)').bind(g.oferta_id, agora, preco),
          auditar(env, 'robo_preco', g.oferta_id, `${brl(g.preco)} → ${brl(preco)}`)); mudou++;
      } else st.push(env.DB.prepare('UPDATE ofertas SET conferido_em = ? WHERE id = ?').bind(agora, g.oferta_id));
    }
  }
  st.push(gravarConfig(env, 'precos_ultimo', agora));
  await env.DB.batch(st);
  return { conferidas: pub.length, mudou, saiu };
}

// ---------- rodada do relógio (a cada hora) ----------
export async function rodada(env) {
  const c = await lerConfig(env, ['rodada_ultima', 'garimpo_ultimo', 'precos_ultimo', 'ml_refresh']);
  if (c.rodada_ultima && Date.now() - Date.parse(c.rodada_ultima) < 20 * 60e3) return { pulou: 'rodou há menos de 20 minutos' };
  await gravarConfig(env, 'rodada_ultima', agoraIso()).run();
  const res = {};
  if (!c.ml_refresh) return { ...res, aviso: 'Mercado Livre ainda não conectado' };
  const aj = await ajustes(env);
  if (!aj.ligado) return { aviso: 'robô desligado' };
  try { res.publicar = await publicarUma(env); } catch (e) { res.publicar = 'erro: ' + e.message; }
  if (!c.garimpo_ultimo || Date.now() - Date.parse(c.garimpo_ultimo) > 2.5 * 3600e3) { try { res.garimpo = await garimpar(env); } catch (e) { res.garimpo = 'erro: ' + e.message; } }
  if (!c.precos_ultimo || diaBR(Date.parse(c.precos_ultimo)) !== diaBR()) { try { res.precos = await conferirPrecos(env); } catch (e) { res.precos = 'erro: ' + e.message; } }
  await gravarConfig(env, 'rodada_resultado', JSON.stringify({ quando: agoraIso(), ...res }).slice(0, 2000)).run();
  return res;
}
