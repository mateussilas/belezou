import { servir } from '../../lib/publico.mjs';
export const onRequest = ctx => servir(ctx, 'oferta');
