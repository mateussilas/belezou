# Belezou

Site de ofertas de beleza até R$ 60 com links de afiliado do Mercado Livre.
Publicado em https://belezou.pages.dev pela Cloudflare Pages.

## Como funciona

Desde a etapa 2 as ofertas ficam no banco **D1** (`DB`) e são editadas pelo painel em `/admin`.
As páginas `/`, `/oferta/<slug>` e `/sitemap.xml` são montadas pelas Functions a partir do banco (`lib/publico.mjs`).
Se o banco falhar, as Functions entregam o site estático gerado pelo build a partir de `data/ofertas.json`.

- `functions/`: rotas do servidor (páginas públicas, painel e `api/admin`).
- `lib/site.mjs`: montagem do HTML público e validação das ofertas, usada pelo build e pelas Functions.
- `lib/db.mjs`: tabelas, primeira carga do banco e conversões. `lib/auth.mjs`: senha (PBKDF2), sessão e limite de tentativas.
- Painel: senha criada pelo dono na primeira visita a `/admin`, só enquanto a variável `ADMIN_CADASTRO_ATE` (data ISO) estiver no futuro e ainda não existir senha. Para trocar a senha esquecida: apagar a linha da tabela `admin` no D1 e abrir de novo a janela de cadastro.
- `GET /api/admin/exportar` baixa as ofertas no formato de `data/ofertas.json` (cópia de segurança).

- `data/ofertas.json` guarda as ofertas: uma por produto, com preço, preço anterior (só quando aparece no anúncio), link de afiliado, imagem, cupom, data da conferência e histórico.
- `build.mjs` valida as ofertas e gera o site estático em `dist/`: página inicial, uma página por oferta (`/oferta/<slug>`), `sitemap.xml`, `robots.txt` e `404.html`. Se alguma oferta estiver com problema (link fora do Mercado Livre, preço inválido, sem data de conferência), o build para e o site no ar não muda.
- `src/` tem o CSS, o JavaScript, o favicon, o ícone e o `_headers` (cabeçalhos de segurança e cache).

Configuração na Cloudflare Pages: comando de build `node build.mjs`, diretório de saída `dist`.

## Campos de cada oferta

| campo | obrigatório | observação |
|---|---|---|
| id, slug, nome, categoria | sim | slug vira o endereço da página |
| status | sim | `ativo`, `pausado` (não aparece) ou `expirado` (só a página, com aviso) |
| preco | sim | preço visto no anúncio |
| precoAnterior | não | `{valor, fonte}`: só o preço riscado exibido pelo próprio Mercado Livre |
| link | sim | link de afiliado do Mercado Livre (meli.la ou mercadolivre.com.br), usado sem alteração |
| imagem | não | sem imagem, aparece um marcador neutro |
| cupom | não | `{codigo, desconto, condicoes}` |
| freteGratis | não | só `true` quando confirmado no anúncio |
| terminaEm | não | data e hora do fim da promoção; mostra contagem regressiva |
| conferidoEm | sim | data e hora da conferência deste produto |
| adicionadoEm | sim | quando entrou no site |
| historico | sim | lista de `{data, preco}` das conferências |

## Configuração na Cloudflare

- Ligação D1: variável `DB` apontando para o banco `belezou`.
- Variável `ADMIN_CADASTRO_ATE`: só durante a criação da senha; depois pode ser apagada.

## Próxima etapa

3. Dashboard de visitas e cliques.
