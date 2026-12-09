// Belezou · página do painel. O conteúdo vem da API, que confere a sessão em cada pedido.
import { ASSETS } from '../../lib/gerado.mjs';
import { html } from '../../lib/resp.mjs';
export const onRequestGet = () => html(`<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Painel · Belezou</title><meta name="robots" content="noindex, nofollow"><meta name="theme-color" content="#FAF5EF">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Serif+Display&family=Jost:wght@500&family=Plus+Jakarta+Sans:wght@400..800&display=swap">
<link rel="stylesheet" href="/assets/${ASSETS.css}"><link rel="stylesheet" href="/assets/${ASSETS.adminCss}">
</head><body class="painel"><div id="app" aria-live="polite"><p class="carregando">Carregando o painel…</p></div>
<div id="aviso-toast" role="status" aria-live="polite"></div>
<script src="/assets/${ASSETS.adminJs}" defer></script></body></html>`, { cache: 'no-store', extra: { 'X-Robots-Tag': 'noindex, nofollow' } });
