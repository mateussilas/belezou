// Belezou · contador próprio de desempenho. Sem cookies e sem guardar IP:
// cada visitante vira um código diário (hash de IP + navegador + dia) que não dá para reverter.
import { preparar, diaBR } from '../../lib/db.mjs';

const TIPOS = new Set(['view', 'ml', 'canal', 'partilha', 'cupom']);
const CANAIS = new Set(['whatsapp', 'telegram', 'instagram']);
const LUGARES = new Set(['topo', 'rodape', 'barra', 'lista', 'banner']);
const ROBO = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp\/|telegrambot|headless|lighthouse|pingdom|monitor/i;
const nada = () => new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
const limpa = (v, max = 80) => String(v ?? '').toLowerCase().replace(/[^a-z0-9:_-]/g, '').slice(0, max);

// de onde a pessoa chegou: utm_source tem prioridade, depois o site de origem
function origemDe(utm, ref, host) {
  const u = limpa(utm, 30);
  if (u) return /insta|ig/.test(u) ? 'instagram' : /whats|wa/.test(u) ? 'whatsapp' : /tele|tg/.test(u) ? 'telegram' : /tiktok/.test(u) ? 'tiktok' : /face|fb/.test(u) ? 'facebook' : 'outro';
  let h = '';
  try { h = new URL(String(ref || '')).hostname.replace(/^www\./, ''); } catch (_) {}
  if (!h) return 'direto';
  if (h === host) return 'interno';
  if (/instagram\.com$|^l\.instagram\.com$/.test(h)) return 'instagram';
  if (/whatsapp\.com$|wa\.me$/.test(h)) return 'whatsapp';
  if (/t\.me$|telegram\.(org|me)$/.test(h)) return 'telegram';
  if (/(^|\.)google\./.test(h)) return 'google';
  if (/facebook\.com$|fb\.com$/.test(h)) return 'facebook';
  if (/tiktok\.com$/.test(h)) return 'tiktok';
  if (/bing\.com$|duckduckgo\.com$|yahoo\./.test(h)) return 'busca';
  return 'outro';
}

async function codigoVisitante(req, dia, sal) {
  const base = [req.headers.get('CF-Connecting-IP') || '', req.headers.get('User-Agent') || '', dia, sal].join('|');
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(base));
  return [...new Uint8Array(h)].slice(0, 10).map(x => x.toString(16).padStart(2, '0')).join('');
}

export async function onRequestPost({ request, env }) {
  try {
    const url = new URL(request.url);
    if (request.headers.get('Origin') !== url.origin) return nada();
    if (ROBO.test(request.headers.get('User-Agent') || '')) return nada();
    const txt = await request.text();
    if (txt.length > 1500 || !env.DB) return nada();
    const b = JSON.parse(txt);
    const tipo = limpa(b.t, 10);
    if (!TIPOS.has(tipo)) return nada();
    const pag = String(b.p || '').startsWith('oferta:') ? 'oferta:' + limpa(String(b.p).slice(7), 80) : 'home';
    const tipoPag = pag === 'home' ? 'home' : 'oferta';
    let chave, origem;
    if (tipo === 'view') { chave = pag; origem = origemDe(b.u, b.r, url.hostname); }
    else if (tipo === 'canal') { chave = limpa(b.k, 12); if (!CANAIS.has(chave)) return nada(); const l = limpa(b.l, 10); origem = tipoPag + ':' + (LUGARES.has(l) ? l : 'outro'); }
    else { chave = limpa(b.k, 80); if (!chave) return nada(); origem = tipoPag; }

    await preparar(env, request.url);
    const dia = diaBR();
    const st = [env.DB.prepare('INSERT INTO metricas (dia, tipo, chave, origem, n) VALUES (?,?,?,?,1) ON CONFLICT (dia, tipo, chave, origem) DO UPDATE SET n = n + 1').bind(dia, tipo, chave, origem)];
    if (tipo === 'view') {
      const h = await codigoVisitante(request, dia, env.METRICAS_SAL || 'belezou-metricas');
      st.push(env.DB.prepare('INSERT OR IGNORE INTO visitantes (dia, h, origem) VALUES (?,?,?)').bind(dia, h, origem));
    }
    await env.DB.batch(st);
  } catch (e) { console.error('evento', e && e.message); }
  return nada();
}

export const onRequest = () => new Response('Método não permitido', { status: 405, headers: { Allow: 'POST' } });
