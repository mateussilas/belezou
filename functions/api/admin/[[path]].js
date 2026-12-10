// Belezou · API do painel. Toda rota, menos estado/cadastro/entrar, exige sessão válida.
import { preparar, carregarDados, paraLinha, daLinha, auditar, COLS, diaBR } from '../../../lib/db.mjs';
import { validaOferta, TETO } from '../../../lib/site.mjs';
import { bloqueado, falhou, temAdmin, cadastroAberto, criarAdmin, confereSenha, abrirSessao, sessaoValida, fecharSessao, mesmaOrigem } from '../../../lib/auth.mjs';
import { json } from '../../../lib/resp.mjs';
import { SITE } from '../../../lib/site.mjs';
import { ajustes, AJUSTES_PADRAO, lerConfig, gravarConfig, garimpar, publicarUma, conferirPrecos, textoPost, tokenML } from '../../../lib/robo.mjs';

const erro = (msg, status = 400, extra) => json({ erro: msg, ...extra }, status);
const agoraIso = () => new Date().toISOString();
const slugify = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').split('-').filter(Boolean).slice(0, 8).join('-');
const txt = (v, max = 300) => (v == null ? '' : String(v)).trim().slice(0, max);
const num = v => { const n = typeof v === 'number' ? v : parseFloat(String(v || '').replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN; };
const dataOuNulo = v => { const s = txt(v, 40); if (!s) return null; const t = Date.parse(s); return Number.isNaN(t) ? 'inválida' : new Date(t).toISOString(); };

// monta uma oferta a partir do formulário, sem confiar em nada do que veio
function montarOferta(b, base = {}) {
  const precoAnterior = num(b.precoAnterior);
  const cupomDesc = txt(b.cupomDesconto, 80);
  return {
    id: base.id, slug: slugify(b.slug || b.nome || base.slug), status: ['ativo', 'pausado', 'expirado'].includes(b.status) ? b.status : (base.status || 'ativo'),
    nome: txt(b.nome, 160), categoria: txt(b.categoria, 40), preco: num(b.preco),
    precoAnterior: precoAnterior > 0 ? { valor: precoAnterior, fonte: 'Preço riscado exibido no anúncio do Mercado Livre na conferência' } : null,
    destaque: txt(b.destaque, 200), link: txt(b.link, 500), imagem: txt(b.imagem, 500),
    cupom: cupomDesc ? { codigo: txt(b.cupomCodigo, 40).toUpperCase(), desconto: cupomDesc, condicoes: txt(b.cupomCondicoes, 160) } : null,
    freteGratis: b.freteGratis === true ? true : null,
    terminaEm: dataOuNulo(b.terminaEm), conferidoEm: base.conferidoEm || agoraIso(), adicionadoEm: base.adicionadoEm || agoraIso()
  };
}

async function validar(env, o, idAtual) {
  const cats = Object.fromEntries((await env.DB.prepare('SELECT chave, nome FROM categorias').all()).results.map(c => [c.chave, c.nome]));
  const e = validaOferta(o, cats);
  if (o.terminaEm === 'inválida') e.push('data de término inválida');
  if (o.preco > TETO) e.push(`preço acima do teto de R$ ${TETO}`);
  if (o.cupom && o.cupom.codigo && !/^[A-Z0-9_-]{3,40}$/.test(o.cupom.codigo)) e.push('código de cupom com caracteres inválidos');
  const dono = await env.DB.prepare('SELECT id FROM ofertas WHERE slug = ?').bind(o.slug).first();
  if (dono && dono.id !== idAtual) e.push('já existe outra oferta com esse endereço (slug)');
  return e;
}

const gravar = (env, o, agora) => { const l = paraLinha(o, agora); return env.DB.prepare(`INSERT OR REPLACE INTO ofertas (${COLS.join(',')}) VALUES (${COLS.map(() => '?').join(',')})`).bind(...COLS.map(c => l[c])); };
const buscar = async (env, id) => { const r = await env.DB.prepare('SELECT * FROM ofertas WHERE id = ?').bind(id).first(); return r ? daLinha(r) : null; };

export async function onRequest(ctx) {
  const { request, env, params } = ctx;
  if (!env.DB) return erro('O banco de dados ainda não foi ligado ao projeto.', 503);
  await preparar(env, request.url);
  const caminho = [].concat(params.path || []).join('/');
  const m = request.method;
  const muda = m !== 'GET' && m !== 'HEAD';
  if (muda) {
    if (!mesmaOrigem(request)) return erro('Origem não permitida.', 403);
    if (!(request.headers.get('Content-Type') || '').startsWith('application/json')) return erro('Envie JSON.', 415);
  }
  let b = {};
  if (muda) { try { const t = await request.text(); if (t.length > 20000) return erro('Pedido grande demais.', 413); b = t ? JSON.parse(t) : {}; } catch { return erro('JSON inválido.'); } }

  // ---------- acesso ----------
  if (caminho === 'estado' && m === 'GET') {
    const admin = await temAdmin(env);
    const fase = !admin ? (cadastroAberto(env) ? 'cadastro' : 'fechado') : (await sessaoValida(env, request) ? 'painel' : 'login');
    return json({ fase });
  }
  if (caminho === 'cadastro' && m === 'POST') {
    if (await temAdmin(env)) return erro('O acesso já foi criado.', 409);
    if (!cadastroAberto(env)) return erro('O cadastro do acesso está fechado.', 403);
    const s = String(b.senha || '');
    if (s.length < 10 || s.length > 200) return erro('A senha precisa ter de 10 a 200 caracteres.');
    await criarAdmin(env, s);
    await auditar(env, 'acesso_criado', null, 'Senha do painel criada').run();
    return json({ ok: true }, 200, { 'Set-Cookie': await abrirSessao(env) });
  }
  if (caminho === 'entrar' && m === 'POST') {
    if (await bloqueado(env, request)) return erro('Muitas tentativas. Espere 15 minutos.', 429);
    if (!(await confereSenha(env, String(b.senha || '').slice(0, 200)))) { await falhou(env, request); return erro('Senha incorreta.', 401); }
    return json({ ok: true }, 200, { 'Set-Cookie': await abrirSessao(env) });
  }
  if (caminho === 'sair' && m === 'POST') return json({ ok: true }, 200, { 'Set-Cookie': await fecharSessao(env, request) });

  if (!(await sessaoValida(env, request))) return erro('Sessão expirada. Entre de novo.', 401);
  const agora = agoraIso();

  // ---------- ofertas ----------
  if (caminho === 'ofertas' && m === 'GET') return json(await carregarDados(env, { incluirPausadas: true }));

  if (caminho === 'ofertas' && m === 'POST') {
    const o = montarOferta(b);
    o.id = 'of' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const e = await validar(env, o); if (e.length) return erro('Corrija: ' + e.join('; '), 422, { problemas: e });
    await env.DB.batch([gravar(env, o, agora), env.DB.prepare('INSERT INTO historico_precos (oferta_id, data, preco) VALUES (?,?,?)').bind(o.id, o.conferidoEm, o.preco), auditar(env, 'criou', o.id, o.nome, null, o)]);
    return json({ ok: true, oferta: await buscar(env, o.id) }, 201);
  }

  const mo = caminho.match(/^ofertas\/([a-z0-9]+)(?:\/(status|preco|conferir))?$/);
  if (mo) {
    const [, id, acao] = mo;
    const antes = await buscar(env, id); if (!antes) return erro('Oferta não encontrada.', 404);
    if (!acao && m === 'PUT') {
      const o = montarOferta(b, antes);
      const mudouPreco = o.preco !== antes.preco;
      if (mudouPreco) o.conferidoEm = agora;
      const e = await validar(env, o, id); if (e.length) return erro('Corrija: ' + e.join('; '), 422, { problemas: e });
      const st = [gravar(env, o, agora), auditar(env, 'editou', id, o.nome, antes, o)];
      if (mudouPreco) st.push(env.DB.prepare('INSERT INTO historico_precos (oferta_id, data, preco) VALUES (?,?,?)').bind(id, agora, o.preco));
      await env.DB.batch(st);
      return json({ ok: true, oferta: await buscar(env, id) });
    }
    if (!acao && m === 'DELETE') {
      await env.DB.batch([env.DB.prepare('DELETE FROM ofertas WHERE id = ?').bind(id), env.DB.prepare('DELETE FROM historico_precos WHERE oferta_id = ?').bind(id), auditar(env, 'excluiu', id, antes.nome, antes, null)]);
      return json({ ok: true });
    }
    if (acao === 'status' && m === 'POST') {
      if (!['ativo', 'pausado', 'expirado'].includes(b.status)) return erro('Status inválido.');
      await env.DB.batch([env.DB.prepare('UPDATE ofertas SET status = ?, atualizado_em = ? WHERE id = ?').bind(b.status, agora, id), auditar(env, 'status', id, `${antes.nome}: ${antes.status} → ${b.status}`)]);
      return json({ ok: true, oferta: await buscar(env, id) });
    }
    if ((acao === 'preco' || acao === 'conferir') && m === 'POST') {
      const preco = acao === 'conferir' ? antes.preco : num(b.preco);
      if (!(preco > 0) || preco > TETO) return erro(`Preço inválido (precisa ser maior que zero e até R$ ${TETO}).`);
      let anterior = antes.precoAnterior ? antes.precoAnterior.valor : null;
      if (acao === 'preco' && b.precoAnterior !== undefined) { const pa = num(b.precoAnterior); anterior = pa > 0 ? pa : null; }
      if (anterior !== null && !(anterior > preco)) return erro('O preço anterior precisa ser maior que o atual. Deixe em branco se o anúncio não mostra preço riscado.');
      await env.DB.batch([
        env.DB.prepare('UPDATE ofertas SET preco = ?, preco_anterior = ?, conferido_em = ?, atualizado_em = ? WHERE id = ?').bind(preco, anterior, agora, agora, id),
        env.DB.prepare('INSERT INTO historico_precos (oferta_id, data, preco) VALUES (?,?,?)').bind(id, agora, preco),
        auditar(env, acao === 'preco' ? 'preco' : 'conferiu', id, `${antes.nome}: R$ ${antes.preco.toFixed(2)} → R$ ${preco.toFixed(2)}`)
      ]);
      return json({ ok: true, oferta: await buscar(env, id) });
    }
    return erro('Rota não encontrada.', 404);
  }

  // ---------- categorias ----------
  if (caminho === 'categorias' && m === 'POST') {
    const chave = slugify(b.chave || b.nome).slice(0, 30), nome = txt(b.nome, 40);
    if (!chave || !nome) return erro('Informe o nome da categoria.');
    const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM categorias').first();
    const r = await env.DB.prepare('INSERT OR IGNORE INTO categorias VALUES (?,?,?)').bind(chave, nome, n).run();
    if (!r.meta.changes) return erro('Essa categoria já existe.', 409);
    await auditar(env, 'categoria_criada', null, nome).run();
    return json({ ok: true }, 201);
  }
  const mc = caminho.match(/^categorias\/([a-z0-9-]+)$/);
  if (mc && m === 'PUT') {
    const nome = txt(b.nome, 40), ordem = Number.isInteger(b.ordem) ? b.ordem : null;
    if (!nome) return erro('Informe o nome.');
    const r = await env.DB.prepare('UPDATE categorias SET nome = ?, ordem = COALESCE(?, ordem) WHERE chave = ?').bind(nome, ordem, mc[1]).run();
    if (!r.meta.changes) return erro('Categoria não encontrada.', 404);
    await auditar(env, 'categoria_editada', null, `${mc[1]} → ${nome}`).run();
    return json({ ok: true });
  }
  if (mc && m === 'DELETE') {
    const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM ofertas WHERE categoria = ?').bind(mc[1]).first();
    if (n) return erro(`Essa categoria tem ${n} oferta(s). Mude a categoria delas antes de excluir.`, 409);
    await env.DB.batch([env.DB.prepare('DELETE FROM categorias WHERE chave = ?').bind(mc[1]), auditar(env, 'categoria_excluida', null, mc[1])]);
    return json({ ok: true });
  }

  // ---------- histórico de alterações, verificação de link e cópia de segurança ----------
  if (caminho === 'auditoria' && m === 'GET') {
    const r = await env.DB.prepare('SELECT id, quando, acao, oferta_id, resumo FROM auditoria ORDER BY id DESC LIMIT 200').all();
    return json({ itens: r.results });
  }
  // ---------- desempenho (só contagens reais; vendas não aparecem aqui) ----------
  if (caminho === 'desempenho' && m === 'GET') {
    const dias = [7, 30, 90].includes(+new URL(request.url).searchParams.get('dias')) ? +new URL(request.url).searchParams.get('dias') : 7;
    const hoje = Date.now(), inicio = diaBR(hoje - (dias - 1) * 864e5), antes = diaBR(hoje - (2 * dias - 1) * 864e5);
    const [vd, vo, mt, va, ma, of] = await env.DB.batch([
      env.DB.prepare('SELECT dia, COUNT(*) AS n FROM visitantes WHERE dia >= ? GROUP BY dia').bind(inicio),
      env.DB.prepare('SELECT origem, COUNT(*) AS n FROM visitantes WHERE dia >= ? GROUP BY origem ORDER BY n DESC').bind(inicio),
      env.DB.prepare('SELECT dia, tipo, chave, origem, n FROM metricas WHERE dia >= ?').bind(inicio),
      env.DB.prepare('SELECT COUNT(*) AS n FROM visitantes WHERE dia >= ? AND dia < ?').bind(antes, inicio),
      env.DB.prepare("SELECT tipo, SUM(n) AS n FROM metricas WHERE dia >= ? AND dia < ? AND NOT (tipo = 'canal' AND chave = 'instagram') GROUP BY tipo").bind(antes, inicio),
      env.DB.prepare('SELECT id, slug, nome, status FROM ofertas')
    ]);
    // limpeza ocasional: códigos diários de visitantes com mais de 400 dias
    if (Math.random() < 0.05) ctx.waitUntil(env.DB.prepare('DELETE FROM visitantes WHERE dia < ?').bind(diaBR(hoje - 400 * 864e5)).run());
    const anterior = { visitantes: va.results[0]?.n || 0, ...Object.fromEntries(ma.results.map(r => [r.tipo, r.n])) };
    return json({ dias, inicio, fim: diaBR(hoje), visitantesDia: vd.results, origens: vo.results, metricas: mt.results, anterior, ofertas: of.results });
  }
  // ---------- robô de ofertas ----------
  if (caminho === 'robo' && m === 'GET') {
    const c = await lerConfig(env, ['ml_refresh', 'ml_conectado_em', 'robo_chave_hash', 'rodada_resultado', 'garimpo_ultimo', 'precos_ultimo']);
    const [cont, fila, pub] = await env.DB.batch([
      env.DB.prepare('SELECT status, COUNT(*) AS n FROM fila GROUP BY status'),
      env.DB.prepare("SELECT * FROM fila WHERE status IN ('nova','pronta','inelegivel') ORDER BY CASE status WHEN 'pronta' THEN 0 WHEN 'nova' THEN 1 ELSE 2 END, desconto DESC LIMIT 60"),
      env.DB.prepare("SELECT * FROM fila WHERE status = 'publicada' ORDER BY publicada_em DESC LIMIT 15")
    ]);
    let resultado = null; try { resultado = JSON.parse(c.rodada_resultado || 'null'); } catch {}
    return json({
      ml: { appId: env.ML_APP_ID || '', segredo: !!env.ML_CLIENT_SECRET, conectado: !!c.ml_refresh, conectadoEm: c.ml_conectado_em || null },
      telegram: { token: !!env.TELEGRAM_TOKEN, canal: env.TELEGRAM_CANAL || '@belezou' },
      botao: !!c.robo_chave_hash, ajustes: await ajustes(env), resultado, garimpoUltimo: c.garimpo_ultimo || null, precosUltimo: c.precos_ultimo || null,
      contagem: Object.fromEntries(cont.results.map(r => [r.status, r.n])),
      fila: fila.results, publicadas: pub.results.map(x => ({ ...x, whatsapp: textoPost(x, x.link) }))
    });
  }
  if (caminho === 'robo/ajustes' && m === 'POST') {
    const a = { ...AJUSTES_PADRAO, ...(await ajustes(env)) };
    const int = (v, min, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null; };
    if (typeof b.ligado === 'boolean') a.ligado = b.ligado;
    if (typeof b.telegram === 'boolean') a.telegram = b.telegram;
    if (int(b.descontoMin, 5, 80) !== null) a.descontoMin = int(b.descontoMin, 5, 80);
    if (int(b.porDia, 1, 24) !== null) a.porDia = int(b.porDia, 1, 24);
    if (int(b.inicio, 0, 23) !== null) a.inicio = int(b.inicio, 0, 23);
    if (int(b.fim, 1, 24) !== null) a.fim = int(b.fim, 1, 24);
    if (a.fim <= a.inicio) return erro('O horário final precisa ser depois do inicial.');
    await env.DB.batch([gravarConfig(env, 'ajustes', JSON.stringify(a)), auditar(env, 'robo_ajustes', null, JSON.stringify(a))]);
    return json({ ok: true, ajustes: a });
  }
  if (caminho === 'robo/chave' && m === 'POST') {
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    const chave = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(chave)))].map(x => x.toString(16).padStart(2, '0')).join('');
    await env.DB.batch([gravarConfig(env, 'robo_chave_hash', h), auditar(env, 'robo_botao', null, 'Novo botão do gerador criado (o anterior deixou de valer)')]);
    return json({ ok: true, chave, site: SITE });
  }
  if (caminho === 'robo/ml/conectar' && m === 'POST') {
    if (!env.ML_APP_ID || !env.ML_CLIENT_SECRET) return erro('Antes, coloque ML_APP_ID e ML_CLIENT_SECRET nas variáveis do projeto na Cloudflare.');
    const st = [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, '0')).join('');
    await gravarConfig(env, 'ml_estado', st + '|' + (Date.now() + 10 * 60e3)).run();
    return json({ url: `https://auth.mercadolivre.com.br/authorization?response_type=code&client_id=${encodeURIComponent(env.ML_APP_ID)}&redirect_uri=${encodeURIComponent(SITE + '/api/ml/retorno')}&state=${st}` });
  }
  if (caminho === 'robo/telegram/conferir' && m === 'POST') {
    if (!env.TELEGRAM_TOKEN) return json({ ok: false, motivo: 'Falta TELEGRAM_TOKEN nas variáveis do projeto na Cloudflare.' });
    const base = `${env.TELEGRAM_API || 'https://api.telegram.org'}/bot${env.TELEGRAM_TOKEN}/`;
    const eu = await (await fetch(base + 'getMe')).json().catch(() => ({}));
    if (!eu.ok) return json({ ok: false, motivo: 'O Telegram não reconheceu o token do robô.' });
    const mb = await (await fetch(base + 'getChatMember?chat_id=' + encodeURIComponent(env.TELEGRAM_CANAL || '@belezou') + '&user_id=' + eu.result.id)).json().catch(() => ({}));
    const pode = mb.ok && (mb.result.status === 'creator' || (mb.result.status === 'administrator' && mb.result.can_post_messages !== false));
    return json({ ok: pode, robo: '@' + eu.result.username, motivo: pode ? '' : 'O robô ainda não é administrador do canal com permissão de publicar.' });
  }
  if (caminho === 'robo/sonda' && m === 'POST') {
    // diagnóstico: testa rotas de LEITURA da API do Mercado Livre com o acesso do robô
    const c = txt(b.caminho, 300);
    if (!/^\/(products|highlights|sites|items|categories|users\/me|trends)[\/?]/.test(c + '/')) return erro('Rota não permitida no teste.');
    try {
      const tok = await tokenML(env);
      const r = await fetch('https://api.mercadolibre.com' + c, { headers: { Authorization: 'Bearer ' + tok, Accept: 'application/json' } });
      return json({ status: r.status, corpo: (await r.text()).slice(0, 4000) });
    } catch (e) { return erro(e.message, 502); }
  }
  if (caminho === 'robo/rodar' && m === 'POST') {
    try {
      if (b.acao === 'garimpar') return json({ ok: true, ...(await garimpar(env, { buscas: 3 })) });
      if (b.acao === 'precos') return json({ ok: true, ...(await conferirPrecos(env)) });
      return erro('Ação desconhecida.');
    } catch (e) { return erro(e.message, 502); }
  }
  const mf = caminho.match(/^robo\/fila\/([A-Z]{3}[A-Z0-9]{3,20})\/(descartar|link|publicar|voltar)$/);
  if (mf && m === 'POST') {
    const [, mlId, acao] = mf;
    const x = await env.DB.prepare('SELECT * FROM fila WHERE ml_id = ?').bind(mlId).first();
    if (!x) return erro('Sugestão não encontrada.', 404);
    if (acao === 'descartar') { await env.DB.prepare("UPDATE fila SET status = 'descartada', motivo = 'descartada por você', atualizada_em = ? WHERE ml_id = ?").bind(agora, mlId).run(); return json({ ok: true }); }
    if (acao === 'voltar') { await env.DB.prepare("UPDATE fila SET status = 'nova', motivo = NULL, atualizada_em = ? WHERE ml_id = ?").bind(agora, mlId).run(); return json({ ok: true }); }
    if (acao === 'link') {
      const link = txt(b.link, 200);
      if (!/^https:\/\/meli\.la\/[A-Za-z0-9]+$/.test(link)) return erro('Cole o link curto do gerador, no formato https://meli.la/...');
      await env.DB.prepare("UPDATE fila SET status = 'pronta', link = ?, motivo = NULL, atualizada_em = ? WHERE ml_id = ?").bind(link, agora, mlId).run();
      return json({ ok: true });
    }
    try { return json({ ok: true, ...(await publicarUma(env, mlId, { forcar: true })) }); } catch (e) { return erro(e.message, 502); }
  }
  if (caminho === 'verificar-link' && m === 'POST') {
    const link = txt(b.link, 500);
    if (!/^https:\/\/(meli\.la|(www\.)?mercadolivre\.com\.br)\//.test(link)) return json({ ok: false, motivo: 'O link precisa ser do Mercado Livre (meli.la ou mercadolivre.com.br).' });
    try {
      let url = link, passos = 0, r;
      while (passos++ < 5) {
        r = await fetch(url, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (verificador Belezou)' } });
        const loc = r.headers.get('Location');
        if (r.status >= 300 && r.status < 400 && loc) { url = new URL(loc, url).toString(); continue; }
        break;
      }
      const destino = new URL(url);
      const doML = /(^|\.)mercadolivre\.com\.br$|(^|\.)mercadolibre\.com$/.test(destino.hostname);
      return json({ ok: r.status < 400 && doML, status: r.status, destino: destino.origin + destino.pathname, afiliado: /matt_tool|matt_word|social\//.test(url) });
    } catch (e) { return json({ ok: false, motivo: 'Não consegui abrir o link agora: ' + e.message }); }
  }
  if (caminho === 'exportar' && m === 'GET') {
    const d = await carregarDados(env, { incluirPausadas: true });
    d.ofertas = d.ofertas.map(({ atualizadoEm, ...o }) => o);
    return json({ atualizado: agora, ...d }, 200, { 'Content-Disposition': 'attachment; filename="ofertas.json"' });
  }
  return erro('Rota não encontrada.', 404);
}
