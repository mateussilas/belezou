// Belezou · rotas públicas do robô.
// rodar: chamada pelo relógio da Cloudflare a cada hora (no máximo 1 rodada a cada 20 min, então é inofensiva).
// fila/links: usadas pelo botão "Belezou" na página do gerador de links do Mercado Livre, com a chave do botão.
import { preparar } from '../../../lib/db.mjs';
import { rodada, lerConfig, receberLinks, receberColeta, receberPrecos, ajustes } from '../../../lib/robo.mjs';

const ORIGEM_ML = 'https://www.mercadolivre.com.br';
const cors = { 'Access-Control-Allow-Origin': ORIGEM_ML, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '600', Vary: 'Origin' };
const resp = (obj, status = 200, extra = {}) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra } });
const hash = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');

export async function onRequest({ request, env, params }) {
  const caminho = [].concat(params.path || []).join('/');
  const m = request.method;
  if (!env.DB) return resp({ erro: 'banco indisponível' }, 503);

  if (caminho === 'rodar') {
    if (m !== 'POST' && m !== 'GET') return resp({ erro: 'método' }, 405);
    await preparar(env, request.url);
    try { return resp({ ok: true, ...(await rodada(env)) }); } catch (e) { return resp({ ok: false, erro: e.message }, 500); }
  }

  if (['fila', 'links', 'inicio', 'coleta', 'precos'].includes(caminho)) {
    if (m === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (m !== 'POST') return resp({ erro: 'método' }, 405, cors);
    const origem = request.headers.get('Origin');
    if (origem && origem !== ORIGEM_ML) return resp({ erro: 'origem não permitida' }, 403);
    let b; try { const t = await request.text(); if (t.length > 200000) throw 0; b = JSON.parse(t); } catch { return resp({ erro: 'pedido inválido' }, 400, cors); }
    await preparar(env, request.url);
    const c = await lerConfig(env, ['robo_chave_hash']);
    if (!c.robo_chave_hash || typeof b.chave !== 'string' || (await hash(b.chave)) !== c.robo_chave_hash) return resp({ erro: 'Botão desatualizado: gere um novo no painel do Belezou (aba Robô).' }, 401, cors);
    if (caminho === 'fila') {
      const r = await env.DB.prepare("SELECT ml_id, url, titulo FROM fila WHERE status = 'nova' ORDER BY desconto DESC, criada_em LIMIT 20").all();
      return resp({ itens: r.results }, 200, cors);
    }
    if (caminho === 'inicio') {
      const [k, p] = await env.DB.batch([
        env.DB.prepare('SELECT ml_id FROM fila'),
        env.DB.prepare("SELECT f.ml_id, f.url FROM fila f JOIN ofertas o ON o.id = f.oferta_id WHERE f.status = 'publicada' AND o.status = 'ativo' ORDER BY o.conferido_em LIMIT 30")
      ]);
      return resp({ conhecidos: k.results.map(r => r.ml_id), conferir: p.results, descontoMin: (await ajustes(env)).descontoMin }, 200, cors);
    }
    const lista = k => Array.isArray(b[k]) ? b[k].filter(l => l && typeof l === 'object') : [];
    if (caminho === 'coleta') return resp(await receberColeta(env, lista('itens')), 200, cors);
    if (caminho === 'precos') return resp(await receberPrecos(env, lista('precos')), 200, cors);
    const links = Array.isArray(b.links) ? b.links.filter(l => l && typeof l === 'object') : [];
    return resp(await receberLinks(env, links), 200, cors);
  }
  return resp({ erro: 'rota não encontrada' }, 404);
}
