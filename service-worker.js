/*
 * Cache dos arquivos estáticos para abrir offline depois do primeiro acesso.
 * Ao mudar qualquer arquivo listado, suba a VERSAO: o cache antigo é apagado
 * na ativação e o novo é baixado inteiro. A atualização aguarda o fechamento
 * das páginas controladas pela versão anterior.
 */

const VERSAO = "nutrijm-v14";

const ARQUIVOS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./favicon.ico",
  "./favicon.ico?v=2",
  "./assets/icons/icon-32.png?v=2",
  "./assets/icons/icon-192.png?v=2",
  "./assets/icons/icon-512.png?v=2",
  "./assets/icons/apple-touch-icon.png?v=2",
  "./assets/css/style.css",
  "./assets/js/app.js",
  "./assets/js/storage.js",
  "./assets/js/calculations.js",
  "./assets/js/foods.js",
  "./assets/js/tela-alimentos.js",
  "./assets/js/catalogo.js",
  "./assets/js/diet.js",
  "./assets/js/tela-dieta.js",
  "./assets/js/body.js",
  "./assets/js/tela-corpo.js",
  "./assets/js/meds.js",
  "./assets/js/tela-medicacao.js",
  "./assets/js/shopping.js",
  "./assets/js/tela-compras.js",
  "./assets/js/backup.js",
  "./data/foods.js",
  "./data/default-data.js"
];

/* Cada versão tem sua própria lista de URLs e cache. */
const URLS = new Set(ARQUIVOS.map((arquivo) => new URL(arquivo, self.registration.scope).href));

self.addEventListener("install", (evento) => {
  evento.waitUntil(caches.open(VERSAO).then((cache) =>
    cache.addAll(ARQUIVOS.map((arquivo) =>
      new Request(new URL(arquivo, self.registration.scope), { cache: "reload" })
    ))
  ));
  // Sem skipWaiting: as páginas abertas continuam com a versão anterior.
});

self.addEventListener("activate", (evento) => {
  evento.waitUntil((async () => {
    const chaves = await caches.keys();
    await Promise.all(chaves.filter((c) => /^nutrijm-v\d+$/.test(c) && c !== VERSAO).map((c) => caches.delete(c)));
    await self.clients.claim();
  })());
});

/*
 * Cache primeiro apenas para os arquivos da versão instalada. Não sobrescreve
 * o cache com recursos de um deploy posterior. Se houver perda de cache, a
 * rede é a última tentativa; não devolve HTML no lugar de JS/CSS.
 */
self.addEventListener("fetch", (evento) => {
  const pedido = evento.request;
  if (pedido.method !== "GET" || new URL(pedido.url).origin !== self.location.origin) return;
  const url = new URL(pedido.url);
  url.hash = "";
  if (pedido.mode === "navigate") {
    const raiz = new URL("./", self.registration.scope);
    const index = new URL("./index.html", self.registration.scope);
    if (url.pathname === raiz.pathname || url.pathname === index.pathname) {
      evento.respondWith((async () => {
        const cache = await caches.open(VERSAO);
        return (await cache.match(index.href)) ?? (await cache.match(raiz.href)) ?? fetch(pedido);
      })());
      return;
    }
  }
  if (!URLS.has(url.href)) return;
  evento.respondWith((async () => {
    const cache = await caches.open(VERSAO);
    return (await cache.match(url.href)) ?? fetch(pedido);
  })());
});
