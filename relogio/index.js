// Belezou · relógio: a cada hora acorda o robô de ofertas do site.
export default {
  async scheduled(evento, env, ctx) {
    ctx.waitUntil(fetch('https://belezou.pages.dev/api/robo/rodar', { method: 'POST', headers: { 'User-Agent': 'belezou-relogio' } }).then(r => r.text()).then(t => console.log('robô:', t.slice(0, 500))));
  },
  async fetch() {
    return new Response('Relógio do Belezou: acorda o robô de ofertas a cada hora.');
  }
};
