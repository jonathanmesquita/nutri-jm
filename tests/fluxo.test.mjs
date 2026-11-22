/*
 * Fluxo de uso de ponta a ponta, no Chromium e no tamanho de um celular: o que uma pessoa faz
 * nos primeiros dias, e sobretudo o ciclo que protege os dados de saúde dela — exportar o
 * backup, apagar tudo e importar de volta. Roda com `npm run test:tela` e em todo pull request.
 *
 * Os dados vêm dos botões "de exemplo" do próprio app (todos fictícios).
 */

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { servir } from "./helpers/servidor.mjs";

let servidor;
let navegador;
let base;

before(async () => {
  servidor = servir();
  await new Promise((ok) => servidor.listen(0, ok));
  base = `http://localhost:${servidor.address().port}`;
  navegador = await chromium.launch();
});

after(async () => {
  await navegador?.close();
  await new Promise((ok) => (servidor ? servidor.close(ok) : ok()));
});

test("perfil, dieta, corpo e compras de exemplo; backup exportado, apagado e importado de volta", async () => {
  const context = await navegador.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
  const page = await context.newPage();
  const erros = [];
  page.on("console", (m) => m.type() === "error" && erros.push(m.text()));
  page.on("pageerror", (e) => erros.push(e.message));

  let mensagemDeConfirmacao = "";
  page.on("dialog", async (dialogo) => {
    mensagemDeConfirmacao = dialogo.message();
    await dialogo.accept();
  });

  const texto = async () => (await page.locator("#conteudo").innerText()).replace(/\s+/g, " ");
  const ir = async (hash) => {
    await page.goto(`${base}/${hash}`);
    await page.waitForSelector("#conteudo h1");
  };

  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "nutrijm-"));
  try {
    /* Sem dados, o app abre nas boas-vindas. */
    await ir("");
    assert.match(await texto(), /Bem-vindo/);

    await page.getByRole("button", { name: "Ver com perfil de demonstração" }).click();
    await page.waitForSelector("#conteudo h1");
    assert.match(await texto(), /kcal/i, "Hoje deve mostrar as metas em kcal");

    await ir("#dieta");
    await page.getByRole("button", { name: "Preencher com um dia de exemplo" }).click();
    const dieta = await texto();
    assert.match(dieta, /arroz/i, "a dieta de exemplo deve ter alimentos");
    assert.match(dieta, /kcal/i, "a dieta deve mostrar totais");

    await ir("#corpo");
    await page.getByRole("button", { name: "Preencher com medições de exemplo" }).click();
    assert.match(await texto(), /IMC/);

    await ir("#compras");
    await page.getByRole("button", { name: /Gerar (da dieta|lista)/ }).first().click();
    assert.match(await texto(), /comprar/i, "a lista gerada deve ter itens com status");

    /* Exportar. */
    await ir("#configuracoes");
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Exportar backup (JSON)" }).click()
    ]);
    const arquivo = path.join(pasta, "backup.json");
    await download.saveAs(arquivo);
    assert.match(download.suggestedFilename(), /^nutri-jm-backup-\d{4}-\d{2}-\d{2}\.json$/);
    assert.ok(Object.keys(JSON.parse(fs.readFileSync(arquivo, "utf8"))).length > 0, "o backup deve ser um JSON com conteúdo");

    /* Apagar tudo volta para as boas-vindas. */
    await page.getByRole("button", { name: "Apagar todos os meus dados" }).click();
    await ir("");
    assert.match(await texto(), /Bem-vindo/, "depois de apagar não pode sobrar dado");

    /* Importar mostra o resumo e devolve tudo. */
    await ir("#configuracoes");
    await page.setInputFiles("#backup-arquivo", arquivo);
    await page.waitForFunction(() => location.hash === "#hoje");
    assert.match(mensagemDeConfirmacao, /Importar o backup/);
    assert.match(mensagemDeConfirmacao, /refeições: [1-9]/, "o resumo deve contar as refeições do backup");
    assert.match(mensagemDeConfirmacao, /substituídos/, "deve avisar que os dados atuais serão substituídos");

    await ir("#dieta");
    assert.match(await texto(), /arroz/i, "a dieta deve voltar depois de importar");
    await ir("#corpo");
    assert.match(await texto(), /IMC/, "as medições devem voltar depois de importar");

    /* E ficam depois de recarregar. */
    await page.reload();
    await page.waitForSelector("#conteudo h1");
    assert.match(await texto(), /IMC/, "os dados devem persistir depois de recarregar");

    assert.deepEqual(erros, [], "erros no console durante o fluxo");
  } finally {
    fs.rmSync(pasta, { recursive: true, force: true });
    await context.close();
  }
});
