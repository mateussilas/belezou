# Belezou

Site de ofertas de beleza até R$ 60 com links de afiliado do Mercado Livre.
Publicado em https://belezou.pages.dev pela Cloudflare Pages.

## Como funciona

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

## Etapas seguintes

2. Painel privado (Cloudflare Access + Functions + D1) para cadastrar e editar ofertas sem mexer no JSON.
3. Dashboard de visitas e cliques.
