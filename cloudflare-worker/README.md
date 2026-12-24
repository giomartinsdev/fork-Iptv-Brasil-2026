# MobTV — Proxy de mídia no Cloudflare Worker

Substitui o `api/proxy.js` do Vercel. Mesma lógica (http→https, CORS, reescrita
de HLS), mas rodando no Cloudflare: a banda de vídeo deixa de passar pelo Vercel
(onde era metrada) e some do custo.

## Deploy (uma vez)

Precisa de uma conta Cloudflare grátis. No seu computador:

```bash
npm install -g wrangler
cd cloudflare-worker
wrangler login        # abre o navegador para você autorizar a SUA conta
wrangler deploy
```

No fim o Wrangler imprime a URL publicada, algo como:

```
https://mobtv-proxy.SEU-SUBDOMINIO.workers.dev
```

## Virar a chave no app

1. Abra `assets/app.js`.
2. Na linha `const PROXY_ORIGIN = '';`, cole a URL do Worker:
   ```js
   const PROXY_ORIGIN = 'https://mobtv-proxy.SEU-SUBDOMINIO.workers.dev';
   ```
3. Faça commit/deploy do site. A partir daí **todo o vídeo passa pelo Worker**.

## Limpeza final (só depois de confirmar que o Worker funciona)

Com o Worker no ar e a chave virada, o proxy do Vercel vira peso morto:

- apague `api/proxy.js`;
- remova o bloco `"functions": { "api/proxy.js": ... }` de `vercel.json`.

## Limites do free tier (plano "Worker puro")

- **100.000 requisições/dia** somando todos os usuários. Cada segmento HLS é
  1 requisição → ~700–1.200 req por hora assistida. Só conta enquanto alguém
  está assistindo; app parado não gasta nada.
- Se estourar, o plano **Workers Paid (US$5/mês)** sobe para 10 milhões/dia.
- O ToS do Cloudflare restringe servir muito vídeo não-HTML por Worker; monitore
  o uso no painel (Workers & Pages → mobtv-proxy → Metrics).

## Teste local da lógica

```bash
cd cloudflare-worker
node test.mjs
```
