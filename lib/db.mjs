// Belezou · banco D1 (ofertas, histórico, categorias, auditoria, acesso ao painel)
export const ESQUEMA = [
  `CREATE TABLE IF NOT EXISTS categorias (chave TEXT PRIMARY KEY, nome TEXT NOT NULL, ordem INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS ofertas (
    id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'ativo',
    nome TEXT NOT NULL, categoria TEXT NOT NULL, preco REAL NOT NULL,
    preco_anterior REAL, preco_anterior_fonte TEXT, destaque TEXT, link TEXT NOT NULL, imagem TEXT,
    cupom_codigo TEXT, cupom_desconto TEXT, cupom_condicoes TEXT,
    frete_gratis INTEGER, termina_em TEXT, conferido_em TEXT NOT NULL, adicionado_em TEXT NOT NULL, atualizado_em TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS historico_precos (id INTEGER PRIMARY KEY AUTOINCREMENT, oferta_id TEXT NOT NULL, data TEXT NOT NULL, preco REAL NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS hp_oferta ON historico_precos (oferta_id, data)`,
  `CREATE TABLE IF NOT EXISTS auditoria (id INTEGER PRIMARY KEY AUTOINCREMENT, quando TEXT NOT NULL, acao TEXT NOT NULL, oferta_id TEXT, resumo TEXT, antes TEXT, depois TEXT)`,
  `CREATE TABLE IF NOT EXISTS admin (id INTEGER PRIMARY KEY CHECK (id = 1), hash TEXT NOT NULL, sal TEXT NOT NULL, iteracoes INTEGER NOT NULL, criado_em TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessoes (token_hash TEXT PRIMARY KEY, criada_em TEXT NOT NULL, expira_em TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS tentativas (ip TEXT NOT NULL, quando INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS tent_ip ON tentativas (ip, quando)`,
  // desempenho: contagens por dia, sem cookies e sem guardar IP
  `CREATE TABLE IF NOT EXISTS metricas (dia TEXT NOT NULL, tipo TEXT NOT NULL, chave TEXT NOT NULL, origem TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (dia, tipo, chave, origem)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS visitantes (dia TEXT NOT NULL, h TEXT NOT NULL, origem TEXT NOT NULL, PRIMARY KEY (dia, h)) WITHOUT ROWID`,
  // robô de ofertas: ajustes/conexões e fila de sugestões vindas do Mercado Livre
  `CREATE TABLE IF NOT EXISTS config (chave TEXT PRIMARY KEY, valor TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS fila (ml_id TEXT PRIMARY KEY, titulo TEXT NOT NULL, categoria TEXT NOT NULL, preco REAL NOT NULL, preco_original REAL, desconto INTEGER NOT NULL, imagem TEXT, url TEXT NOT NULL, frete_gratis INTEGER, status TEXT NOT NULL, link TEXT, motivo TEXT, oferta_id TEXT, telegram TEXT, criada_em TEXT NOT NULL, atualizada_em TEXT NOT NULL, publicada_em TEXT)`,
  `CREATE INDEX IF NOT EXISTS fila_status ON fila (status, criada_em)`
];

// dia no horário de Brasília (UTC-3, sem horário de verão)
export const diaBR = (ms = Date.now()) => new Date(ms - 3 * 3600e3).toISOString().slice(0, 10);

let pronto = false;
// cria as tabelas na primeira chamada e, se o banco estiver vazio, carrega a cópia do build
export async function preparar(env, origem) {
  if (pronto) return;
  await env.DB.batch(ESQUEMA.map(s => env.DB.prepare(s)));
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM categorias').first();
  if (!n) {
    const r = await env.ASSETS.fetch(new URL('/dados-iniciais.json', origem));
    if (r.ok) {
      const d = await r.json();
      const agora = new Date().toISOString();
      const st = Object.entries(d.categorias).map(([k, v], i) => env.DB.prepare('INSERT OR IGNORE INTO categorias VALUES (?,?,?)').bind(k, v, i));
      for (const o of d.ofertas) {
        const lin = paraLinha(o, agora);
        st.push(env.DB.prepare(`INSERT OR IGNORE INTO ofertas (${COLS.join(',')}) VALUES (${COLS.map(() => '?').join(',')})`).bind(...COLS.map(c => lin[c])));
        for (const h of o.historico || []) st.push(env.DB.prepare('INSERT INTO historico_precos (oferta_id, data, preco) VALUES (?,?,?)').bind(o.id, h.data, h.preco));
      }
      st.push(env.DB.prepare('INSERT INTO auditoria (quando, acao, resumo) VALUES (?,?,?)').bind(agora, 'importacao', `Importadas ${d.ofertas.length} ofertas de data/ofertas.json`));
      await env.DB.batch(st);
    }
  }
  pronto = true;
}

export const COLS = ['id', 'slug', 'status', 'nome', 'categoria', 'preco', 'preco_anterior', 'preco_anterior_fonte', 'destaque', 'link', 'imagem', 'cupom_codigo', 'cupom_desconto', 'cupom_condicoes', 'frete_gratis', 'termina_em', 'conferido_em', 'adicionado_em', 'atualizado_em'];

export const paraLinha = (o, agora) => ({
  id: o.id, slug: o.slug, status: o.status, nome: o.nome, categoria: o.categoria, preco: o.preco,
  preco_anterior: o.precoAnterior ? o.precoAnterior.valor : null,
  preco_anterior_fonte: o.precoAnterior ? o.precoAnterior.fonte : null,
  destaque: o.destaque || null, link: o.link, imagem: o.imagem || null,
  cupom_codigo: o.cupom ? o.cupom.codigo || null : null,
  cupom_desconto: o.cupom ? o.cupom.desconto || null : null,
  cupom_condicoes: o.cupom ? o.cupom.condicoes || null : null,
  frete_gratis: o.freteGratis === true ? 1 : null,
  termina_em: o.terminaEm || null, conferido_em: o.conferidoEm, adicionado_em: o.adicionadoEm || agora, atualizado_em: agora
});

export const daLinha = (r, historico = []) => ({
  id: r.id, slug: r.slug, status: r.status, nome: r.nome, categoria: r.categoria, preco: r.preco,
  precoAnterior: r.preco_anterior ? { valor: r.preco_anterior, fonte: r.preco_anterior_fonte || 'Preço riscado exibido no anúncio do Mercado Livre na conferência' } : null,
  destaque: r.destaque || '', link: r.link, imagem: r.imagem || '',
  cupom: r.cupom_desconto ? { codigo: r.cupom_codigo || '', desconto: r.cupom_desconto, condicoes: r.cupom_condicoes || '' } : null,
  freteGratis: r.frete_gratis === 1 ? true : null, terminaEm: r.termina_em || null,
  conferidoEm: r.conferido_em, adicionadoEm: r.adicionado_em, atualizadoEm: r.atualizado_em, historico
});

// tudo o que o site público precisa, em uma ida ao banco
export async function carregarDados(env, { incluirPausadas = false } = {}) {
  const [cats, ofs, hist] = await env.DB.batch([
    env.DB.prepare('SELECT chave, nome FROM categorias ORDER BY ordem, nome'),
    env.DB.prepare(incluirPausadas ? 'SELECT * FROM ofertas' : "SELECT * FROM ofertas WHERE status != 'pausado'"),
    env.DB.prepare('SELECT oferta_id, data, preco FROM historico_precos ORDER BY data')
  ]);
  const porOferta = {};
  for (const h of hist.results) (porOferta[h.oferta_id] ||= []).push({ data: h.data, preco: h.preco });
  return {
    categorias: Object.fromEntries(cats.results.map(c => [c.chave, c.nome])),
    ofertas: ofs.results.map(r => daLinha(r, porOferta[r.id] || []))
  };
}

export const auditar = (env, acao, ofertaId, resumo, antes, depois) =>
  env.DB.prepare('INSERT INTO auditoria (quando, acao, oferta_id, resumo, antes, depois) VALUES (?,?,?,?,?,?)')
    .bind(new Date().toISOString(), acao, ofertaId || null, resumo || null, antes ? JSON.stringify(antes) : null, depois ? JSON.stringify(depois) : null);
