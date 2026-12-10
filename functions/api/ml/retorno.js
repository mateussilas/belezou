// Belezou · volta da autorização do Mercado Livre (OAuth). Confere o "state" criado pelo painel.
import { preparar } from '../../../lib/db.mjs';
import { lerConfig, gravarConfig, trocarCodigo } from '../../../lib/robo.mjs';
import { SITE } from '../../../lib/site.mjs';

const volta = (msg) => new Response(null, { status: 303, headers: { Location: '/admin#robo:' + encodeURIComponent(msg), 'Cache-Control': 'no-store' } });

export async function onRequestGet({ request, env }) {
  if (!env.DB) return volta('banco indisponível');
  await preparar(env, request.url);
  const u = new URL(request.url);
  const code = u.searchParams.get('code'), state = u.searchParams.get('state');
  const c = await lerConfig(env, ['ml_estado']);
  const [esperado, validade] = String(c.ml_estado || '').split('|');
  await gravarConfig(env, 'ml_estado', '-').run(); // vale uma vez só
  if (!code || !state || state !== esperado || !(Number(validade) > Date.now())) return volta('Autorização inválida ou vencida. Toque em Conectar de novo.');
  try { await trocarCodigo(env, code, SITE + '/api/ml/retorno'); return volta('ok'); }
  catch (e) { return volta('O Mercado Livre não aceitou: ' + e.message); }
}
