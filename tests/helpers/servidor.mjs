/*
 * Servidor estático dos testes de tela: serve o app com os mesmos cabeçalhos de produção
 * (vercel.json), CSP incluída, como a Vercel faz.
 */

import fs from "node:fs";
import http from "node:http";
import path from "node:path";

export const RAIZ = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "..");
const CABECALHOS = JSON.parse(fs.readFileSync(path.join(RAIZ, "vercel.json"), "utf8")).headers;

const TIPOS = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json"
};

/* Servidor estático que manda os cabeçalhos do vercel.json, como a Vercel. */
export function servir() {
  return http.createServer((req, res) => {
    const caminho = new URL(req.url, "http://x").pathname;
    const arquivo = path.join(RAIZ, caminho === "/" ? "index.html" : caminho);
    if (!arquivo.startsWith(RAIZ) || arquivo.includes("node_modules") || !fs.existsSync(arquivo) || fs.statSync(arquivo).isDirectory()) {
      res.writeHead(404);
      return res.end("não encontrado");
    }
    const cabecalhos = { "Content-Type": TIPOS[path.extname(arquivo)] ?? "application/octet-stream" };
    for (const regra of CABECALHOS) {
      const origem = regra.source === "/(.*)" ? /.*/ : new RegExp(`^${regra.source}$`);
      if (origem.test(caminho)) for (const h of regra.headers) cabecalhos[h.key] = h.value;
    }
    res.writeHead(200, cabecalhos);
    fs.createReadStream(arquivo).pipe(res);
  });
}
