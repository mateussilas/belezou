// Belezou · páginas públicas servidas a partir do banco; se o banco falhar, cai no site estático do build
import { montarSite } from './site.mjs';
import { ASSETS } from './gerado.mjs';
import { preparar, carregarDados } from './db.mjs';
import { html, xml } from './resp.mjs';

export async function servir(ctx, qual) {
  const { request, env, params } = ctx;
  if (!['GET', 'HEAD'].includes(request.method)) return new Response('Método não permitido', { status: 405, headers: { Allow: 'GET, HEAD' } });
  try {
    if (!env.DB) throw new Error('banco D1 não ligado ao projeto');
    await preparar(env, request.url);
    const site = montarSite(await carregarDados(env), ASSETS);
    if (qual === 'home') return html(site.home());
    if (qual === 'sitemap') return xml(site.sitemap());
    const pag = site.oferta(String(params.slug || ''));
    return pag ? html(pag) : html(site.p404(), { status: 404, cache: 'no-store' });
  } catch (e) {
    console.error('Belezou: usando o site estático de reserva.', e && e.message);
    return env.ASSETS.fetch(request);
  }
}
