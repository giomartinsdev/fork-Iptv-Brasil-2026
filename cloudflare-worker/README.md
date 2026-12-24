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

## Estado atual (já configurado)

A migração já está feita e no ar:

- `PROXY_ORIGIN` em `assets/js/core.js` aponta para `https://mobtv-proxy.mobtvapp.workers.dev`;
- o antigo `api/proxy.js` e seu bloco em `vercel.json` já foram removidos — **toda a mídia passa pelo Worker**.

Para apontar para outro Worker, basta trocar `PROXY_ORIGIN` em `assets/js/core.js` e fazer deploy do site.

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
