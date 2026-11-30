import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const fonte = fs.readFileSync(new URL("../service-worker.js", import.meta.url), "utf8");
const versao = fonte.match(/const VERSAO = "([^"]+)"/)[1];
const origem = "https://nutri.example";
const css = origem + "/assets/css/style.css";

function ambiente({ resposta, pagina, rede = async () => { throw new Error("offline"); } } = {}) {
  const eventos = new Map();
  const chamadas = { baixados: [], abertos: [], removidos: [], claim: 0, rede: [] };
  const cache = {
    async addAll(pedidos) { chamadas.baixados = Array.from(pedidos); },
    async match(chave) { return chave === css ? resposta : chave === origem + "/index.html" ? pagina : undefined; }
  };
  const self = {
    registration: { scope: origem + "/" },
    location: { origin: origem },
    clients: { async claim() { chamadas.claim++; } },
    skipWaiting() { throw new Error("não deve forçar atualização"); },
    addEventListener(nome, fn) { eventos.set(nome, fn); }
  };
  vm.runInNewContext(fonte, {
    self, URL, Request,
    caches: {
      async open(nome) { chamadas.abertos.push(nome); return cache; },
      async keys() { return ["nutrijm-v0", versao, "outro-app"]; },
      async delete(nome) { chamadas.removidos.push(nome); }
    },
    async fetch(pedido) { chamadas.rede.push(pedido.url); return rede(pedido); }
  });

  function ciclo(nome) {
    let trabalho;
    eventos.get(nome)({ waitUntil(p) { trabalho = p; } });
    return trabalho;
  }
  function requisitar(url, { method = "GET", mode = "cors" } = {}) {
    let resposta;
    eventos.get("fetch")({
      request: { url, method, mode },
      respondWith(p) { resposta = p; }
    });
    return resposta;
  }
  return { ciclo, requisitar, chamadas };
}

test("instala uma lista de recursos com reload, sem forçar a ativação", async () => {
  const a = ambiente();
  await a.ciclo("install");
  assert.deepEqual(a.chamadas.abertos, [versao]);
  assert.ok(a.chamadas.baixados.length > 20);
  assert.ok(a.chamadas.baixados.every((r) => r.cache === "reload" && new URL(r.url).origin === origem));
  assert.ok(a.chamadas.baixados.some((r) => r.url === css));
});

test("ativação limpa apenas versões antigas do Nutri JM", async () => {
  const a = ambiente();
  await a.ciclo("activate");
  assert.deepEqual(a.chamadas.removidos, ["nutrijm-v0"]);
  assert.equal(a.chamadas.claim, 1);
});

test("recurso conhecido usa exclusivamente o cache da versão instalada quando disponível", async () => {
  const resposta = new Response("conteúdo da versão instalada");
  const a = ambiente({ resposta });
  assert.equal(await a.requisitar(css), resposta);
  assert.deepEqual(a.chamadas.abertos, [versao]);
  assert.deepEqual(a.chamadas.rede, []);
});

test("recurso conhecido ausente tenta rede sem devolver index.html no lugar de CSS", async () => {
  const a = ambiente();
  await assert.rejects(a.requisitar(css), /offline/);
  assert.deepEqual(a.chamadas.rede, [css]);

  const resposta = new Response("css recuperado");
  const b = ambiente({ rede: async () => resposta });
  assert.equal(await b.requisitar(css), resposta);
  assert.deepEqual(b.chamadas.rede, [css]);
});

test("ignora outros domínios, POST, recursos desconhecidos e query de asset não listado", () => {
  const a = ambiente();
  assert.equal(a.requisitar("https://outro.example/"), undefined);
  assert.equal(a.requisitar(css, { method: "POST" }), undefined);
  assert.equal(a.requisitar(origem + "/nao-existe.js"), undefined);
  assert.equal(a.requisitar(css + "?versao=outra"), undefined);
  assert.deepEqual(a.chamadas.abertos, []);
});

test("navegação offline para rotas hash e parâmetros usa o HTML da versão instalada", async () => {
  const pagina = new Response("<html>Nutri JM</html>", { headers: { "Content-Type": "text/html" } });
  const a = ambiente({ pagina });
  for (const caminho of ["/", "/#dieta", "/?origem=pwa#corpo", "/index.html#compras"]) {
    assert.equal(await a.requisitar(origem + caminho, { mode: "navigate" }), pagina);
  }
  assert.equal(a.requisitar(origem + "/nao-existe", { mode: "navigate" }), undefined);
  assert.deepEqual(a.chamadas.rede, []);
});
