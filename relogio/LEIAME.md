# Relógio do Belezou

Worker `belezou-relogio` na Cloudflare. A cada hora (minuto 7) chama `https://belezou.pages.dev/api/robo/rodar`, que publica, garimpa e confere preços quando for a hora.
A rota aceita no máximo 1 rodada a cada 20 minutos.
