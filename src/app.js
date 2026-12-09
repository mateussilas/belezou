// Belezou · interações do site público (sem dependências)
(() => {
  'use strict';
  const SITE = '__SITE__';
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];

  // contador próprio (sem cookies): só conta quantos, nunca quem
  const PAG = location.pathname.startsWith('/oferta/') ? 'oferta:' + location.pathname.slice(8).replace(/\/$/, '') : 'home';
  const evento = (t, k, l) => {
    try {
      const corpo = JSON.stringify({ t, k, l, p: PAG, r: t === 'view' ? document.referrer : '', u: t === 'view' ? new URLSearchParams(location.search).get('utm_source') || '' : '' });
      if (!(navigator.sendBeacon && navigator.sendBeacon('/api/evento', new Blob([corpo], { type: 'text/plain' })))) fetch('/api/evento', { method: 'POST', body: corpo, keepalive: true }).catch(() => {});
    } catch (_) {}
  };
  if (location.pathname === '/' || PAG !== 'home') evento('view', PAG);

  // aviso rápido
  const toast = t => { const el = $('#aviso-toast'); if (!el) return; el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 2800); };

  // foto que não carrega vira marcador neutro
  $$('img[data-foto]').forEach(img => {
    const falhou = () => { const s = document.createElement('span'); s.className = 'sem-foto'; s.setAttribute('role', 'img'); s.setAttribute('aria-label', 'Foto indisponível'); s.textContent = 'Foto indisponível'; img.replaceWith(s); };
    if (img.complete && img.naturalWidth === 0) falhou(); else img.addEventListener('error', falhou, { once: true });
  });

  // preço conferido há mais de 48 h ganha alerta
  const LIMITE = 48 * 3600e3;
  $$('[data-conferido]').forEach(el => { if (Date.now() - Date.parse(el.dataset.conferido) > LIMITE) el.classList.add('velho'); });

  // contagem regressiva de promoções com data de término
  const pad = n => String(n).padStart(2, '0');
  const tick = () => $$('[data-termina]').forEach(el => {
    const ms = Date.parse(el.dataset.termina) - Date.now(), sp = el.querySelector('span');
    if (!(ms > 0)) { el.className = 'encerrada'; el.textContent = 'Promoção encerrada'; el.removeAttribute('data-termina'); const c = el.closest('.card,.produto,.destaque'); if (c) c.classList.add('fim'); return; }
    const t = Math.floor(ms / 1000), d = Math.floor(t / 86400), h = Math.floor(t % 86400 / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    sp.textContent = 'termina em ' + (d ? `${d}d ${pad(h)}h ${pad(m)}min` : `${pad(h)}:${pad(m)}:${pad(s)}`);
  });
  if ($('[data-termina]')) { tick(); setInterval(() => { if (!document.hidden) tick(); }, 1000); }

  // copiar cupom
  const copiar = async (txt, ok) => {
    try { await navigator.clipboard.writeText(txt); toast(ok); }
    catch (e) { const i = document.createElement('input'); i.value = txt; document.body.append(i); i.select(); try { document.execCommand('copy'); toast(ok); } catch (_) { toast('Não consegui copiar. Anote o código: ' + txt); } i.remove(); }
  };

  // compartilhar: envia a página da oferta no Belezou
  const partilhar = async b => {
    const url = `${SITE}/oferta/${b.dataset.partilha}`;
    const texto = `${b.dataset.nome} por ${b.dataset.preco} no Mercado Livre`;
    if (navigator.share) { try { await navigator.share({ title: 'Achei no Belezou', text: texto, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    window.open('https://wa.me/?text=' + encodeURIComponent(`${texto}\n${url}`), '_blank', 'noopener');
  };

  // folhas (categorias, canais)
  const abrir = id => { const d = document.getElementById(id); if (!d) return; if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', ''); };
  $$('dialog.folha').forEach(d => d.addEventListener('click', e => { if (e.target === d) d.close(); }));

  // ---------- vitrine: filtros, busca e ordem ----------
  const grade = $('#grade');
  const estado = { cat: 'todas', teto: 60, q: '', ordem: 'desc' };
  const normal = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const aplicar = () => {
    if (!grade) return;
    const cards = $$('.card', grade), q = normal(estado.q);
    let n = 0;
    cards.forEach(c => {
      const ok = (estado.cat === 'todas' || c.dataset.cat === estado.cat) && +c.dataset.preco <= estado.teto && (!q || normal(c.dataset.busca).includes(q));
      c.hidden = !ok; if (ok) n++;
    });
    const chave = { desc: c => -c.dataset.desc, preco: c => +c.dataset.preco, novo: c => -c.dataset.novo }[estado.ordem];
    cards.sort((a, b) => chave(a) - chave(b)).forEach((c, i) => { c.style.order = i; });
    $('#vazio').hidden = n > 0;
    $('#contagem').textContent = `${n} ${n === 1 ? 'oferta' : 'ofertas'}${q ? ` para “${estado.q}”` : ''}`;
    $$('.chip[data-cat]').forEach(b => b.setAttribute('aria-pressed', b.dataset.cat === estado.cat));
    $$('[data-teto]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.teto === estado.teto));
    const sel = $('#ordem'); if (sel) sel.value = estado.ordem;
  };
  const irVitrine = () => { const v = $('#vitrine'); if (v) v.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };

  if (grade) {
    const p = new URLSearchParams(location.search);
    if (p.get('q')) { estado.q = p.get('q').slice(0, 80); $('#q').value = estado.q; }
    if (p.get('cat') && $(`.chip[data-cat="${CSS.escape(p.get('cat'))}"]`)) estado.cat = p.get('cat');
    aplicar();
    if (p.get('q') || p.get('cat')) requestAnimationFrame(irVitrine);
    $('#ordem').addEventListener('change', e => { estado.ordem = e.target.value; aplicar(); });
    // busca no topo filtra ao vivo na página inicial
    const busca = $('.busca');
    busca.addEventListener('submit', e => { e.preventDefault(); estado.q = $('#q').value.slice(0, 80); aplicar(); history.replaceState(null, '', estado.q ? '?q=' + encodeURIComponent(estado.q) + '#vitrine' : location.pathname + '#vitrine'); $('#q').blur(); irVitrine(); });
    let espera; $('#q').addEventListener('input', e => { clearTimeout(espera); espera = setTimeout(() => { estado.q = e.target.value.slice(0, 80); aplicar(); }, 150); });
  }

  // cliques
  document.addEventListener('click', e => {
    const t = e.target.closest('button, a'); if (!t) return;
    if (t.dataset.canal) evento('canal', t.dataset.canal, t.dataset.lugar);
    if (t.dataset.compra) evento('ml', t.dataset.compra);
    if (t.dataset.partilha) evento('partilha', t.dataset.partilha);
    if (t.dataset.copiar) evento('cupom', t.dataset.copiar);
    if (t.dataset.abrir) { e.preventDefault(); abrir(t.dataset.abrir); return; }
    if (t.dataset.copiar) { copiar(t.dataset.copiar, `Cupom ${t.dataset.copiar} copiado. Cole no carrinho do Mercado Livre.`); return; }
    if (t.dataset.partilha) { partilhar(t); return; }
    if (t.hasAttribute('data-fechar')) {
      const d = t.closest('dialog'); if (d) d.close();
      const href = t.getAttribute('href');
      if (grade && href && href.includes('cat=')) { e.preventDefault(); estado.cat = new URL(href, location.href).searchParams.get('cat'); aplicar(); irVitrine(); }
      return;
    }
    if (grade && t.dataset.cat && t.tagName === 'BUTTON') { estado.cat = t.dataset.cat; aplicar(); if (!t.classList.contains('chip')) irVitrine(); return; }
    if (grade && t.dataset.teto) { estado.teto = +t.dataset.teto; aplicar(); return; }
    if (grade && t.dataset.ordem) { estado.ordem = t.dataset.ordem; aplicar(); }
  });
})();
