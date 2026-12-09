// Belezou · API do painel. Toda rota, menos estado/cadastro/entrar, exige sessão válida.
import { preparar, carregarDados, paraLinha, daLinha, auditar, COLS, diaBR } from '../../../lib/db.mjs';
import { validaOferta, TETO } from '../../../lib/site.mjs';
import { bloqueado, falhou, temAdmin, cadastroAberto, criarAdmin, confereSenha, abrirSessao, sessaoValida, fecharSessao, mesmaOrigem } from '../../../lib/auth.mjs';
import { json } from '../../../lib/resp.mjs';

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
