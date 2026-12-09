// Belezou · painel privado (sem dependências). Todo texto vindo do banco passa por esc().
(() => {
  'use strict';
  const app = document.getElementById('app');
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const brl = n => 'R$ ' + Number(n).toFixed(2).replace('.', ',');
  const toast = t => { const el = document.getElementById('aviso-toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 3200); };
  const fmt = iso => iso ? new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)) : '—';
  const idade = iso => { const h = (Date.now() - Date.parse(iso)) / 3600e3; return h < 1 ? 'agora há pouco' : h < 24 ? `há ${Math.round(h)} h` : `há ${Math.round(h / 24)} dia(s)`; };
  const pct = o => o.precoAnterior && o.precoAnterior.valor > o.preco ? Math.round((1 - o.preco / o.precoAnterior.valor) * 100) : 0;
  const paraLocal = iso => { if (!iso) return ''; const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

  async function api(caminho, metodo = 'GET', corpo) {
    const r = await fetch('/api/admin/' + caminho, { method: metodo, credentials: 'same-origin', headers: corpo ? { 'Content-Type': 'application/json' } : {}, body: corpo ? JSON.stringify(corpo) : undefined });
    let d = {}; try { d = await r.json(); } catch (_) {}
    if (r.status === 401 && caminho !== 'entrar') { iniciar(); throw new Error(d.erro || 'Sessão expirada.'); }
    if (!r.ok) throw new Error(d.erro || 'Erro ' + r.status);
    return d;
  }

  let dados = { categorias: {}, ofertas: [] }, aba = 'ofertas', filtro = 'ativo', busca = '', periodo = 7, serie = 'canal';

  // ---------- acesso ----------
  const telaAcesso = (fase) => {
    const cad = fase === 'cadastro';
    app.innerHTML = `<main class="acesso"><div class="cartao">
      <a class="marca" href="/"><b>Belezou</b></a>
      <h1>${cad ? 'Criar a senha do painel' : fase === 'fechado' ? 'Painel fechado' : 'Entrar no painel'}</h1>
      ${fase === 'fechado' ? '<p>O acesso ainda não foi criado e o período de cadastro está fechado. Peça para abrir o cadastro nas configurações da Cloudflare.</p>' : `
      <p>${cad ? 'Escolha uma senha forte, com pelo menos 10 caracteres. Só você vai usar. Guarde-a num gerenciador de senhas.' : 'Área restrita ao dono do Belezou.'}</p>
      <form id="f-acesso" novalidate>
        <label>Senha<input type="password" id="senha" autocomplete="${cad ? 'new-password' : 'current-password'}" required minlength="10" maxlength="200"></label>
        ${cad ? '<label>Repita a senha<input type="password" id="senha2" autocomplete="new-password" required></label>' : ''}
        <p class="erro" id="erro" hidden></p>
        <button class="btn cheio" type="submit">${cad ? 'Criar senha e entrar' : 'Entrar'}</button>
      </form>`}
    </div></main>`;
    const f = document.getElementById('f-acesso'); if (!f) return;
    document.getElementById('senha').focus();
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const s = document.getElementById('senha').value, er = document.getElementById('erro');
      er.hidden = true;
      if (cad && s !== document.getElementById('senha2').value) { er.textContent = 'As senhas não são iguais.'; er.hidden = false; return; }
      if (s.length < 10) { er.textContent = 'Use pelo menos 10 caracteres.'; er.hidden = false; return; }
      try { await api(cad ? 'cadastro' : 'entrar', 'POST', { senha: s }); iniciar(); }
      catch (x) { er.textContent = x.message; er.hidden = false; }
    });
  };

  // ---------- estrutura do painel ----------
  const moldura = conteudo => `
    <header class="p-topo"><div class="wrap">
      <a class="marca" href="/" target="_blank" rel="noopener"><b>Belezou</b><span class="selo-p">Painel</span></a>
      <nav class="p-abas" aria-label="Seções do painel">
        ${[['desempenho', 'Desempenho'], ['ofertas', 'Ofertas'], ['categorias', 'Categorias'], ['posts', 'Posts'], ['historico', 'Histórico']].map(([k, v]) => `<button type="button" data-aba="${k}" ${aba === k ? 'aria-current="page"' : ''}>${v}</button>`).join('')}
      </nav>
      <button class="btn claro sair" type="button" data-acao="sair">Sair</button>
    </div></header>
    <main class="wrap p-main">${conteudo}</main>`;

  const estadoDe = o => o.status === 'pausado' ? 'pausado' : (o.status === 'expirado' || (o.terminaEm && Date.parse(o.terminaEm) < Date.now())) ? 'expirado' : 'ativo';
  const ROT = { ativo: 'No ar', pausado: 'Pausada', expirado: 'Encerrada' };

  function telaOfertas() {
    const q = busca.trim().toLowerCase();
    const lista = dados.ofertas.filter(o => (filtro === 'todas' || estadoDe(o) === filtro) && (!q || o.nome.toLowerCase().includes(q))).sort((a, b) => Date.parse(a.conferidoEm) - Date.parse(b.conferidoEm));
    const cont = k => dados.ofertas.filter(o => k === 'todas' || estadoDe(o) === k).length;
    const velhas = dados.ofertas.filter(o => estadoDe(o) === 'ativo' && Date.now() - Date.parse(o.conferidoEm) > 48 * 3600e3).length;
    app.innerHTML = moldura(`
      <div class="p-cab"><div><h1>Ofertas</h1><p>${cont('ativo')} no ar · ${cont('pausado')} pausadas · ${cont('expirado')} encerradas${velhas ? ` · <b class="alerta">${velhas} com preço conferido há mais de 48 h</b>` : ''}</p></div>
        <div class="p-acoes"><a class="btn claro" href="/api/admin/exportar" download="ofertas.json">Baixar cópia</a><button class="btn cheio" type="button" data-acao="nova">Nova oferta</button></div></div>
      <div class="p-filtros">
        <div class="chips" role="group" aria-label="Situação">${[['ativo', 'No ar'], ['pausado', 'Pausadas'], ['expirado', 'Encerradas'], ['todas', 'Todas']].map(([k, v]) => `<button class="chip" type="button" data-filtro="${k}" aria-pressed="${filtro === k}">${v} (${cont(k)})</button>`).join('')}</div>
        <label class="sr" for="p-busca">Buscar</label><input id="p-busca" type="search" placeholder="Buscar pelo nome" value="${esc(busca)}">
      </div>
      <p class="dica-ordem">Ordenadas pela conferência mais antiga primeiro: confira de cima para baixo.</p>
      ${lista.length ? `<ul class="p-lista">${lista.map(o => {
        const st = estadoDe(o), velho = Date.now() - Date.parse(o.conferidoEm) > 48 * 3600e3;
        return `<li class="p-item ${st}">
          <span class="p-foto">${o.imagem ? `<img src="${esc(o.imagem)}" alt="" loading="lazy">` : ''}</span>
          <div class="p-info">
            <span class="p-st ${st}">${ROT[st]}</span> <span class="cat">${esc(dados.categorias[o.categoria] || o.categoria)}</span>
            <h2>${esc(o.nome)}</h2>
            <p><b class="preco-p">${brl(o.preco)}</b>${o.precoAnterior ? ` <s>${brl(o.precoAnterior.valor)}</s> <span class="off">−${pct(o)}%</span>` : ''}${o.cupom ? ` · cupom ${esc(o.cupom.codigo || o.cupom.desconto)}` : ''}</p>
            <p class="${velho && st === 'ativo' ? 'alerta' : 'suave'}">Conferido ${fmt(o.conferidoEm)} (${idade(o.conferidoEm)})${o.terminaEm ? ` · termina ${fmt(o.terminaEm)}` : ''}</p>
          </div>
          <div class="p-botoes">
            <button class="btn cheio" type="button" data-acao="preco" data-id="${o.id}">Atualizar preço</button>
            <button class="btn claro" type="button" data-acao="conferir" data-id="${o.id}" title="O preço continua o mesmo: só registra que foi conferido agora">Preço igual</button>
            <button class="btn claro" type="button" data-acao="editar" data-id="${o.id}">Editar</button>
            <button class="btn claro" type="button" data-acao="${st === 'pausado' ? 'publicar' : 'pausar'}" data-id="${o.id}">${st === 'pausado' ? 'Publicar' : 'Pausar'}</button>
            <a class="btn claro" href="/oferta/${esc(o.slug)}" target="_blank" rel="noopener">Ver</a>
            <button class="btn perigo" type="button" data-acao="excluir" data-id="${o.id}">Excluir</button>
          </div></li>`;
      }).join('')}</ul>` : '<div class="vazio"><b>Nenhuma oferta aqui.</b>Use “Nova oferta” para cadastrar.</div>'}`);
    const b = document.getElementById('p-busca');
    b.addEventListener('input', () => { busca = b.value; const pos = b.selectionStart; telaOfertas(); const nb = document.getElementById('p-busca'); nb.focus(); nb.setSelectionRange(pos, pos); });
  }

  // ---------- formulário de oferta ----------
  function abrirForm(o) {
    const novo = !o; o = o || { status: 'ativo', categoria: Object.keys(dados.categorias)[0] };
    const d = document.createElement('dialog'); d.className = 'folha p-form';
    d.innerHTML = `<form method="dialog" id="f-oferta" novalidate>
      <h2>${novo ? 'Nova oferta' : 'Editar oferta'}</h2>
      <label>Link de afiliado do Mercado Livre <small>o link gerado em Compartilhar, sem alteração</small><span class="linha"><input name="link" type="url" required value="${esc(o.link)}" placeholder="https://meli.la/…"><button class="btn claro" type="button" data-acao="verificar">Verificar</button></span></label>
      <p class="info-link" id="info-link" hidden></p>
      <label>Nome do produto<input name="nome" required maxlength="160" value="${esc(o.nome)}"></label>
      <div class="duas">
        <label>Categoria<select name="categoria">${Object.entries(dados.categorias).map(([k, v]) => `<option value="${esc(k)}" ${o.categoria === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
        <label>Situação<select name="status">${Object.entries(ROT).map(([k, v]) => `<option value="${k}" ${o.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      </div>
      <div class="duas">
        <label>Preço atual (R$)<input name="preco" inputmode="decimal" required value="${o.preco != null ? String(o.preco).replace('.', ',') : ''}" placeholder="49,90"></label>
        <label>Preço anterior riscado no anúncio <small>só se aparecer no anúncio</small><input name="precoAnterior" inputmode="decimal" value="${o.precoAnterior ? String(o.precoAnterior.valor).replace('.', ',') : ''}" placeholder="vazio = sem preço anterior"></label>
      </div>
      <p class="calc" id="calc"></p>
      <label>Foto (endereço da imagem no Mercado Livre)<input name="imagem" type="url" value="${esc(o.imagem)}" placeholder="https://http2.mlstatic.com/…"></label>
      <label>Por que vale a pena <small>1 frase, sem inventar nota ou avaliação</small><input name="destaque" maxlength="200" value="${esc(o.destaque)}"></label>
      <fieldset><legend>Cupom <small>só se você testou no anúncio</small></legend>
        <div class="tres"><label>Desconto<input name="cupomDesconto" maxlength="80" value="${esc(o.cupom && o.cupom.desconto)}" placeholder="10% OFF"></label>
        <label>Código <small>vazio se não tiver</small><input name="cupomCodigo" maxlength="40" value="${esc(o.cupom && o.cupom.codigo)}" placeholder="BELEZA10"></label>
        <label>Condições<input name="cupomCondicoes" maxlength="160" value="${esc(o.cupom && o.cupom.condicoes)}" placeholder="acima de R$ 39"></label></div>
      </fieldset>
      <div class="duas">
        <label>Promoção termina em <small>opcional</small><input name="terminaEm" type="datetime-local" value="${paraLocal(o.terminaEm)}"></label>
        <label class="marcar"><input name="freteGratis" type="checkbox" ${o.freteGratis ? 'checked' : ''}> Frete grátis confirmado no anúncio</label>
      </div>
      ${novo ? '' : `<label>Endereço da página <small>belezou.pages.dev/oferta/…</small><input name="slug" value="${esc(o.slug)}" pattern="[a-z0-9-]+"></label>`}
      <p class="erro" id="erro-form" hidden></p>
      <div class="p-rodape-form"><button class="btn" type="button" data-fechar>Cancelar</button><button class="btn cheio" type="submit">${novo ? 'Publicar oferta' : 'Salvar'}</button></div>
    </form>`;
    document.body.append(d); d.showModal();
    const f = d.querySelector('form');
    const n = v => parseFloat(String(v || '').replace(/\./g, '').replace(',', '.'));
    const calc = () => { const p = n(f.preco.value), a = n(f.precoAnterior.value); const el = d.querySelector('#calc'); el.textContent = p > 60 ? 'Acima do teto de R$ 60: não pode ser publicada.' : a > p ? `Desconto calculado: ${Math.round((1 - p / a) * 100)}%` : a && a <= p ? 'O preço anterior precisa ser maior que o atual.' : ''; };
    f.addEventListener('input', calc); calc();
    d.addEventListener('close', () => d.remove());
    d.addEventListener('click', async e => {
      if (e.target.closest('[data-fechar]')) { d.close(); return; }
      if (e.target.closest('[data-acao="verificar"]')) {
        const info = d.querySelector('#info-link'); info.hidden = false; info.className = 'info-link'; info.textContent = 'Verificando…';
        try { const r = await api('verificar-link', 'POST', { link: f.link.value }); info.textContent = r.ok ? `Link funcionando: abre ${r.destino}${r.afiliado ? ' (com marca de afiliado)' : ''}.` : (r.motivo || `O link respondeu com erro ${r.status}.`); info.classList.add(r.ok ? 'ok' : 'ruim'); }
        catch (x) { info.textContent = x.message; info.classList.add('ruim'); }
      }
    });
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const c = Object.fromEntries(new FormData(f)); c.freteGratis = f.freteGratis.checked;
      if (c.terminaEm) c.terminaEm = new Date(c.terminaEm).toISOString();
      const er = d.querySelector('#erro-form'); er.hidden = true;
      try { await api(novo ? 'ofertas' : 'ofertas/' + o.id, novo ? 'POST' : 'PUT', c); d.close(); toast(novo ? 'Oferta publicada.' : 'Oferta salva.'); await recarregar(); }
      catch (x) { er.textContent = x.message; er.hidden = false; er.scrollIntoView({ block: 'nearest' }); }
    });
  }

  function abrirPreco(o) {
    const d = document.createElement('dialog'); d.className = 'folha p-form';
    d.innerHTML = `<form id="f-preco" novalidate><h2>Atualizar preço</h2><p>${esc(o.nome)}<br><small>Agora: ${brl(o.preco)}${o.precoAnterior ? `, antes ${brl(o.precoAnterior.valor)}` : ''} · conferido ${fmt(o.conferidoEm)}</small></p>
      <div class="duas"><label>Preço novo (R$)<input name="preco" inputmode="decimal" required autofocus></label>
      <label>Preço riscado no anúncio <small>vazio = não mostra</small><input name="precoAnterior" inputmode="decimal" value="${o.precoAnterior ? String(o.precoAnterior.valor).replace('.', ',') : ''}"></label></div>
      <p class="nota">A data de conferência vira agora e o preço entra no histórico.</p>
      <p class="erro" hidden></p>
      <div class="p-rodape-form"><button class="btn" type="button" data-fechar>Cancelar</button><button class="btn cheio" type="submit">Salvar preço</button></div></form>`;
    document.body.append(d); d.showModal(); d.addEventListener('close', () => d.remove());
    d.addEventListener('click', e => { if (e.target.closest('[data-fechar]')) d.close(); });
    d.querySelector('form').addEventListener('submit', async e => {
      e.preventDefault(); const f = e.target, er = d.querySelector('.erro');
      try { await api(`ofertas/${o.id}/preco`, 'POST', { preco: f.preco.value, precoAnterior: f.precoAnterior.value }); d.close(); toast('Preço atualizado.'); await recarregar(); }
      catch (x) { er.textContent = x.message; er.hidden = false; }
    });
  }

  // ---------- categorias ----------
  function telaCategorias() {
    const cont = k => dados.ofertas.filter(o => o.categoria === k).length;
    app.innerHTML = moldura(`<div class="p-cab"><div><h1>Categorias</h1><p>Aparecem no site na ordem desta lista.</p></div></div>
      <ul class="p-cats">${Object.entries(dados.categorias).map(([k, v], i, arr) => `<li><input aria-label="Nome da categoria ${esc(v)}" value="${esc(v)}" data-cat="${esc(k)}" maxlength="40"><span class="suave">${cont(k)} oferta(s)</span>
        <button class="btn claro" type="button" data-acao="cat-subir" data-chave="${esc(k)}" ${i === 0 ? 'disabled' : ''} aria-label="Subir">↑</button>
        <button class="btn claro" type="button" data-acao="cat-salvar" data-chave="${esc(k)}">Salvar nome</button>
        <button class="btn perigo" type="button" data-acao="cat-excluir" data-chave="${esc(k)}" ${cont(k) ? 'disabled title="Tem ofertas nesta categoria"' : ''}>Excluir</button></li>`).join('')}</ul>
      <form id="f-cat" class="p-nova-cat"><label>Nova categoria<input name="nome" maxlength="40" required placeholder="Ex.: Infantil"></label><button class="btn cheio" type="submit">Adicionar</button></form>`);
    document.getElementById('f-cat').addEventListener('submit', async e => { e.preventDefault(); try { await api('categorias', 'POST', { nome: e.target.nome.value }); toast('Categoria criada.'); await recarregar(); } catch (x) { toast(x.message); } });
  }

  // ---------- posts para os canais ----------
  function telaPosts() {
    const ativas = dados.ofertas.filter(o => estadoDe(o) === 'ativo');
    app.innerHTML = moldura(`<div class="p-cab"><div><h1>Posts para os canais</h1><p>Escolha uma oferta e copie o texto pronto. Ele já leva o aviso de publicidade.</p></div></div>
      <label>Oferta<select id="p-post">${ativas.map(o => `<option value="${o.id}">${esc(o.nome)} · ${brl(o.preco)}</option>`).join('')}</select></label>
      <div class="p-posts"><section><h2>Telegram</h2><pre id="t-tg"></pre><button class="btn cheio" type="button" data-copiar-de="t-tg">Copiar</button></section>
      <section><h2>WhatsApp</h2><pre id="t-wa"></pre><button class="btn cheio" type="button" data-copiar-de="t-wa">Copiar</button></section></div>`);
    const s = document.getElementById('p-post');
    const gerar = () => {
      const o = dados.ofertas.find(x => x.id === s.value); if (!o) return;
      const p = pct(o), url = `https://belezou.pages.dev/oferta/${o.slug}`;
      const linhas = [`💄 ${o.nome}`, '', `🔥 ${brl(o.preco)}${o.precoAnterior ? ` (antes ${brl(o.precoAnterior.valor)}, −${p}%)` : ''}`, o.destaque ? `✨ ${o.destaque}` : null, o.cupom ? `🎟️ Cupom ${o.cupom.codigo || ''} ${o.cupom.desconto}${o.cupom.condicoes ? ' · ' + o.cupom.condicoes : ''}`.replace('  ', ' ') : null, o.freteGratis ? '🚚 Frete grátis' : null, '', `🛒 ${o.link}`, '', `Preço conferido em ${fmt(o.conferidoEm)}, pode mudar a qualquer momento.`, '#publi · link de afiliado'].filter(x => x !== null);
      document.getElementById('t-tg').textContent = linhas.join('\n');
      document.getElementById('t-wa').textContent = linhas.map(l => l.replace(/^💄 (.*)/, '*$1*')).join('\n') + `\n\nMais ofertas: ${url.replace(/\/oferta\/.*/, '')}`;
    };
    s.addEventListener('change', gerar); gerar();
  }

  // ---------- histórico ----------
  async function telaHistorico() {
    app.innerHTML = moldura('<h1>Histórico de alterações</h1><p class="carregando">Carregando…</p>');
    const { itens } = await api('auditoria');
    const ACAO = { criou: 'Criou', editou: 'Editou', excluiu: 'Excluiu', status: 'Mudou a situação', preco: 'Atualizou o preço', conferiu: 'Conferiu (preço igual)', importacao: 'Importação', acesso_criado: 'Acesso criado', categoria_criada: 'Criou categoria', categoria_editada: 'Editou categoria', categoria_excluida: 'Excluiu categoria' };
    app.innerHTML = moldura(`<div class="p-cab"><div><h1>Histórico de alterações</h1><p>As 200 últimas ações no painel.</p></div></div>
      <table class="historico"><thead><tr><th>Quando</th><th>Ação</th><th>Detalhe</th></tr></thead><tbody>${itens.map(i => `<tr><td>${fmt(i.quando)}</td><td>${esc(ACAO[i.acao] || i.acao)}</td><td>${esc(i.resumo)}</td></tr>`).join('')}</tbody></table>`);
  }

  // ---------- desempenho ----------
  const NOME_ORIGEM = { instagram: 'Instagram', whatsapp: 'WhatsApp', telegram: 'Telegram', google: 'Google', busca: 'Outros buscadores', facebook: 'Facebook', tiktok: 'TikTok', direto: 'Direto ou app sem origem', interno: 'Navegação no próprio site', outro: 'Outros sites' };
  const NOME_LUGAR = { barra: 'botões fixos do celular', lista: 'lista de canais', banner: 'convite do banner', topo: 'botão do topo', rodape: 'rodapé', outro: 'outro lugar' };
  const n0 = v => Number(v || 0).toLocaleString('pt-BR');
  const taxa = (a, b) => b ? (a / b * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' : '—';
  const variacao = (agora, antes) => {
    if (!antes) return '';
    const d = Math.round((agora - antes) / antes * 100);
    return `<small class="var ${d >= 0 ? 'sobe' : 'desce'}">${d >= 0 ? '▲' : '▼'} ${Math.abs(d)}% vs. ${periodo} dias antes</small>`;
  };
  const diaCurto = d => d.slice(8, 10) + '/' + d.slice(5, 7);

  async function telaDesempenho() {
    app.innerHTML = moldura('<h1>Desempenho</h1><p class="carregando">Carregando…</p>');
    const d = await api('desempenho?dias=' + periodo);
    const soma = (tipo, filtro = () => true) => d.metricas.filter(r => r.tipo === tipo && filtro(r)).reduce((a, r) => a + r.n, 0);
    const vis = d.visitantesDia.reduce((a, r) => a + r.n, 0);
    const views = soma('view'), ml = soma('ml');
    const wa = soma('canal', r => r.chave === 'whatsapp'), tg = soma('canal', r => r.chave === 'telegram'), ig = soma('canal', r => r.chave === 'instagram');
    const canais = wa + tg;

    // série diária
    const dias = []; for (let i = d.dias - 1; i >= 0; i--) { const t = new Date(Date.parse(d.fim + 'T12:00:00Z') - i * 864e5); dias.push(t.toISOString().slice(0, 10)); }
    const porDia = {
      canal: Object.fromEntries(dias.map(x => [x, soma('canal', r => r.dia === x && r.chave !== 'instagram')])),
      visitantes: Object.fromEntries(dias.map(x => [x, (d.visitantesDia.find(r => r.dia === x) || {}).n || 0])),
      ml: Object.fromEntries(dias.map(x => [x, soma('ml', r => r.dia === x)]))
    };
    const ROT = { canal: 'Cliques para entrar no WhatsApp ou Telegram', visitantes: 'Visitantes', ml: 'Cliques para o Mercado Livre' };
    const vals = dias.map(x => porDia[serie][x]), max = Math.max(1, ...vals);
    const grafico = `<figure class="graf" aria-label="${ROT[serie]} por dia">
      <figcaption><b>${ROT[serie]} por dia</b><span>máximo ${n0(Math.max(...vals))}</span></figcaption>
      <div class="barras ${dias.length > 40 ? 'densas' : ''}" role="list">${dias.map((x, i) => `<div class="col" role="listitem" tabindex="0" data-dica="${diaCurto(x)}: ${n0(vals[i])}" aria-label="${diaCurto(x)}: ${n0(vals[i])}"><i data-h="${vals[i] ? Math.max(3, vals[i] / max * 100).toFixed(1) : 0}"></i></div>`).join('')}</div>
      <div class="eixo"><span>${diaCurto(dias[0])}</span><span>${diaCurto(dias[Math.floor(dias.length / 2)])}</span><span>${diaCurto(dias[dias.length - 1])}</span></div>
      <div class="dica" hidden></div>
    </figure>`;

    // onde clicam para entrar
    const lugares = {};
    d.metricas.filter(r => r.tipo === 'canal' && r.chave !== 'instagram').forEach(r => { const [pg, lg] = r.origem.split(':'); const k = (NOME_LUGAR[lg] || lg) + (pg === 'oferta' ? ' (página de oferta)' : ' (página inicial)'); lugares[k] = lugares[k] || { wa: 0, tg: 0 }; lugares[k][r.chave === 'whatsapp' ? 'wa' : 'tg'] += r.n; });
    const linLug = Object.entries(lugares).sort((a, b) => (b[1].wa + b[1].tg) - (a[1].wa + a[1].tg));

    // ofertas
    const porId = Object.fromEntries(d.ofertas.map(o => [o.id, o])), porSlug = Object.fromEntries(d.ofertas.map(o => [o.slug, o]));
    const ofs = {};
    const of = o => (ofs[o.id] = ofs[o.id] || { o, ml: 0, views: 0, part: 0 });
    d.metricas.forEach(r => {
      if (r.tipo === 'ml' && porId[r.chave]) of(porId[r.chave]).ml += r.n;
      if (r.tipo === 'view' && r.chave.startsWith('oferta:') && porSlug[r.chave.slice(7)]) of(porSlug[r.chave.slice(7)]).views += r.n;
      if (r.tipo === 'partilha' && porSlug[r.chave]) of(porSlug[r.chave]).part += r.n;
    });
    const linOf = Object.values(ofs).sort((a, b) => b.ml - a.ml || b.views - a.views).slice(0, 15);
    const totOrig = d.origens.reduce((a, r) => a + r.n, 0);
    const semDados = !vis && !views && !canais && !ml;

    app.innerHTML = moldura(`
      <div class="p-cab"><div><h1>Desempenho</h1><p>${diaCurto(d.inicio)} a ${diaCurto(d.fim)} · horário de Brasília</p></div>
        <div class="seg" role="group" aria-label="Período">${[7, 30, 90].map(p => `<button type="button" data-periodo="${p}" aria-pressed="${p === periodo}">${p} dias</button>`).join('')}</div></div>
      ${semDados ? '<p class="aviso-p">Ainda não há números neste período. A contagem começou com esta versão do site: abra o site no celular e toque num botão de canal para ver o primeiro registro aparecer.</p>' : ''}
      <div class="kpis">
        <div class="kpi principal"><span>Cliques para entrar nos canais</span><b>${n0(canais)}</b><small>WhatsApp ${n0(wa)} · Telegram ${n0(tg)}${ig ? ` · Instagram ${n0(ig)}` : ''}</small>${variacao(canais, d.anterior.canal)}</div>
        <div class="kpi"><span>Visitantes</span><b>${n0(vis)}</b><small>pessoas diferentes por dia, somadas</small>${variacao(vis, d.anterior.visitantes)}</div>
        <div class="kpi"><span>Taxa de entrada</span><b>${taxa(canais, vis)}</b><small>cliques nos canais ÷ visitantes</small></div>
        <div class="kpi"><span>Páginas vistas</span><b>${n0(views)}</b>${variacao(views, d.anterior.view)}</div>
        <div class="kpi"><span>Cliques para o Mercado Livre</span><b>${n0(ml)}</b><small>${taxa(ml, vis)} dos visitantes</small>${variacao(ml, d.anterior.ml)}</div>
      </div>
      <div class="seg serie" role="group" aria-label="O que mostrar no gráfico">${Object.entries({ canal: 'Canais', visitantes: 'Visitantes', ml: 'Mercado Livre' }).map(([k, v]) => `<button type="button" data-serie="${k}" aria-pressed="${k === serie}">${v}</button>`).join('')}</div>
      ${grafico}
      <div class="duas">
        <section class="bloco"><h2>De onde vêm os visitantes</h2>
          ${d.origens.length ? `<table class="tab-p"><thead><tr><th>Origem</th><th>Visitantes</th><th>%</th></tr></thead><tbody>${d.origens.map(r => `<tr><td>${esc(NOME_ORIGEM[r.origem] || r.origem)}</td><td>${n0(r.n)}</td><td>${taxa(r.n, totOrig)}</td></tr>`).join('')}</tbody></table>` : '<p class="vazio-p">Sem visitas no período.</p>'}
          <p class="nota">Para saber quem veio do Instagram mesmo quando o app esconde a origem, use na bio: <code>belezou.pages.dev/?utm_source=instagram</code></p>
        </section>
        <section class="bloco"><h2>Onde clicam para entrar nos canais</h2>
          ${linLug.length ? `<table class="tab-p"><thead><tr><th>Lugar</th><th>WhatsApp</th><th>Telegram</th></tr></thead><tbody>${linLug.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${n0(v.wa)}</td><td>${n0(v.tg)}</td></tr>`).join('')}</tbody></table>` : '<p class="vazio-p">Nenhum clique nos canais no período.</p>'}
        </section>
      </div>
      <section class="bloco"><h2>Ofertas mais clicadas</h2>
        ${linOf.length ? `<table class="tab-p"><thead><tr><th>Oferta</th><th>Cliques no ML</th><th>Visitas</th><th class="opc">Compart.</th></tr></thead><tbody>${linOf.map(x => `<tr><td>${esc(x.o.nome)}${x.o.status !== 'ativo' ? ' <small>(fora do site)</small>' : ''}</td><td>${n0(x.ml)}</td><td>${n0(x.views)}</td><td class="opc">${n0(x.part)}</td></tr>`).join('')}</tbody></table>` : '<p class="vazio-p">Nenhum clique em ofertas no período.</p>'}
      </section>
      <section class="bloco notas"><h2>Como ler estes números</h2><ul>
        <li><b>Canais:</b> contamos o toque no botão. Quem de fato entrou você vê no próprio WhatsApp e Telegram (número de seguidores do canal).</li>
        <li><b>Vendas e comissões não aparecem aqui</b>, e o painel não faz estimativas. Os números reais estão no painel de afiliados do Mercado Livre.</li>
        <li>A contagem não usa cookies nem guarda IP. Bloqueadores de anúncio e robôs ficam de fora, então os números podem ser um pouco menores que a realidade.</li>
      </ul></section>`);

    const fig = app.querySelector('.graf'), dica = fig.querySelector('.dica');
    fig.querySelectorAll('i[data-h]').forEach(i => { i.style.height = i.dataset.h + '%'; });
    const mostra = el => { const r = el.getBoundingClientRect(), f = fig.getBoundingClientRect(); dica.textContent = el.dataset.dica; dica.hidden = false; dica.style.left = Math.min(Math.max(r.left - f.left + r.width / 2, 40), f.width - 40) + 'px'; el.classList.add('on'); };
    const esconde = el => { dica.hidden = true; el.classList.remove('on'); };
    fig.querySelectorAll('.col').forEach(el => { el.addEventListener('pointerenter', () => mostra(el)); el.addEventListener('pointerleave', () => esconde(el)); el.addEventListener('focus', () => mostra(el)); el.addEventListener('blur', () => esconde(el)); });
  }

  // ---------- navegação ----------
  const desenhar = () => ({ desempenho: telaDesempenho, ofertas: telaOfertas, categorias: telaCategorias, posts: telaPosts, historico: telaHistorico }[aba])();
  async function recarregar() { dados = await api('ofertas'); desenhar(); }
  async function iniciar() {
    try { const { fase } = await api('estado'); if (fase !== 'painel') return telaAcesso(fase); await recarregar(); }
    catch (x) { app.innerHTML = `<main class="acesso"><div class="cartao"><h1>Não consegui abrir o painel</h1><p>${esc(x.message)}</p><button class="btn cheio" type="button" data-acao="recarregar">Tentar de novo</button></div></main>`; }
  }

  document.addEventListener('click', async e => {
    const t = e.target.closest('button, a'); if (!t || t.closest('dialog')) return;
    if (t.dataset.aba) { aba = t.dataset.aba; desenhar(); return; }
    if (t.dataset.filtro) { filtro = t.dataset.filtro; telaOfertas(); return; }
    if (t.dataset.periodo) { periodo = +t.dataset.periodo; telaDesempenho().catch(x => toast(x.message)); return; }
    if (t.dataset.serie) { serie = t.dataset.serie; telaDesempenho().catch(x => toast(x.message)); return; }
    if (t.dataset.copiarDe) { try { await navigator.clipboard.writeText(document.getElementById(t.dataset.copiarDe).textContent); toast('Texto copiado.'); } catch (_) { toast('Selecione o texto e copie.'); } return; }
    const a = t.dataset.acao; if (!a) return;
    const o = dados.ofertas.find(x => x.id === t.dataset.id);
    try {
      if (a === 'recarregar') location.reload();
      if (a === 'sair') { await api('sair', 'POST', {}); iniciar(); }
      if (a === 'nova') abrirForm();
      if (a === 'editar') abrirForm(o);
      if (a === 'preco') abrirPreco(o);
      if (a === 'conferir') { await api(`ofertas/${o.id}/conferir`, 'POST', {}); toast('Conferência registrada.'); await recarregar(); }
      if (a === 'pausar' || a === 'publicar') { await api(`ofertas/${o.id}/status`, 'POST', { status: a === 'pausar' ? 'pausado' : 'ativo' }); toast(a === 'pausar' ? 'Oferta pausada: saiu do site.' : 'Oferta publicada.'); await recarregar(); }
      if (a === 'excluir' && confirm(`Excluir “${o.nome}” de vez? O histórico de preço dela também será apagado. Para só tirar do site, use Pausar.`)) { await api('ofertas/' + o.id, 'DELETE', {}); toast('Oferta excluída.'); await recarregar(); }
      if (a === 'cat-salvar') { const inp = document.querySelector(`input[data-cat="${CSS.escape(t.dataset.chave)}"]`); await api('categorias/' + t.dataset.chave, 'PUT', { nome: inp.value }); toast('Nome salvo.'); await recarregar(); }
      if (a === 'cat-subir') { const ks = Object.keys(dados.categorias), i = ks.indexOf(t.dataset.chave); [ks[i - 1], ks[i]] = [ks[i], ks[i - 1]]; for (const [j, k] of ks.entries()) await api('categorias/' + k, 'PUT', { nome: dados.categorias[k], ordem: j }); await recarregar(); }
      if (a === 'cat-excluir' && confirm('Excluir esta categoria?')) { await api('categorias/' + t.dataset.chave, 'DELETE', {}); toast('Categoria excluída.'); await recarregar(); }
    } catch (x) { toast(x.message); }
  });

  iniciar();
})();
