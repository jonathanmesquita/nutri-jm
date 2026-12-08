import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { CHAVES, nomeArquivo, exportar, lerBackup, importar, apagarTudo, resumo } from "../assets/js/backup.js";
import { PERFIL_DEMONSTRACAO } from "../data/default-data.js";
import { diaDeExemplo } from "../assets/js/diet.js";
import { medicoesDeExemplo } from "../assets/js/body.js";

const HOJE = new Date(2026, 10, 20, 12, 0);

/* storage em memória, com a mesma interface do de verdade */
function memoria(inicial = {}) {
  const m = new Map(Object.entries(inicial).map(([k, v]) => [k, JSON.stringify(v)]));
  return {
    get: (k, padrao = null) => (m.has(k) ? JSON.parse(m.get(k)) : padrao),
    set: (k, v) => (m.set(k, JSON.stringify(v)), true),
    read: (k) => m.has(k) ? { ok: true, exists: true, value: JSON.parse(m.get(k)) } : { ok: true, exists: false },
    remove: (k) => (m.delete(k), true),
    chaves: () => [...m.keys()].sort()
  };
}

const cheio = () =>
  memoria({
    perfil: PERFIL_DEMONSTRACAO,
    dieta: diaDeExemplo(),
    medicoes: medicoesDeExemplo(HOJE),
    preferencias: { avatar: false },
    compras: { versao: 1, diasGerados: 7, itens: [{ id: "m1", nome: "Creatina", grupo: "suplementos", status: "comprar", origem: "manual" }] },
    alimentos: [{ id: "proprio-1", nome: "Pasta de amendoim", categoria: "fat", tipoProteina: "vegetable", unidadePadrao: "g", medidas: [], por100: { kcal: 600, proteina: 25, carboidrato: 20, gordura: 50, fibra: null, sodio: null }, proprio: true }],
    medicacao: { versao: 1, config: { intervaloDias: 7, avisoDoses: 1 }, canetas: [{ id: "c1", nome: "Caneta", apresentacao: "dose-unica", volumeTotalMl: 2, doseMg: 5, volumePorDoseMl: 0.5, ativa: true }], aplicacoes: [], sintomas: [] }
  });

test("nome do arquivo com a data, como na especificação", () => {
  assert.equal(nomeArquivo(HOJE), "nutri-jm-backup-2026-11-20.json");
});

test("toda chave que o código grava está no backup", () => {
  const pasta = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../assets/js");
  const usadas = new Set();
  for (const arq of fs.readdirSync(pasta).filter((f) => f.endsWith(".js"))) {
    const fonte = fs.readFileSync(path.join(pasta, arq), "utf8");
    for (const [, k] of fonte.matchAll(/storage\.(?:set|get)\("([a-z]+)"/g)) usadas.add(k);
    for (const [, k] of fonte.matchAll(/const CHAVE[A-Z_]* = "([a-z]+)"/g)) usadas.add(k);
  }
  assert.ok(usadas.size >= 7, [...usadas].join(", "));
  for (const k of usadas) assert.ok(CHAVES.includes(k), `chave "${k}" fora do backup`);
});

test("ida e volta: exportar → ler → importar deixa tudo igual", () => {
  const origem = cheio();
  const arquivo = JSON.stringify(exportar(origem, HOJE));
  const lido = lerBackup(arquivo, HOJE);
  assert.equal(lido.ok, true, lido.erro);
  assert.deepEqual(lido.resumo, { perfil: 1, refeicoes: 4, alimentosProprios: 1, medicoes: 3, itensDeCompra: 1, canetas: 1, aplicacoes: 0 });
  const destino = memoria({ perfil: { nome: "outro" }, lixo: 1 });
  assert.equal(importar(destino, lido.dados), true);
  for (const k of CHAVES) assert.deepEqual(destino.get(k), JSON.parse(JSON.stringify(origem.get(k))), k);
  assert.equal(destino.get("lixo"), 1, "chave que não é do app não é tocada");
});

test("importar substitui: o que não está no backup é apagado", () => {
  const destino = cheio();
  const lido = lerBackup(JSON.stringify({ app: "nutri-jm", versao: 1, dados: { perfil: PERFIL_DEMONSTRACAO } }), HOJE);
  importar(destino, lido.dados);
  assert.deepEqual(destino.chaves(), ["perfil"]);
});

test("arquivo errado é recusado com o motivo, sem gravar nada", () => {
  const casos = [
    ["", /vazio/],
    ["{não é json", /JSON válido/],
    [JSON.stringify({ app: "outro", versao: 1, dados: {} }), /não é um backup/],
    [JSON.stringify({ app: "nutri-jm", versao: 2, dados: {} }), /Versão de backup 2/],
    [JSON.stringify({ app: "nutri-jm", versao: 1, dados: { perfil: { ...PERFIL_DEMONSTRACAO, peso: 5 } } }), /perfil.*peso/],
    [JSON.stringify({ app: "nutri-jm", versao: 1, dados: { medicoes: [{ id: "a", data: "2099-01-01", peso: 70 }] } }), /Medição inválida/],
    [JSON.stringify({ app: "nutri-jm", versao: 1, dados: { dieta: { refeicoes: "x" } } }), /dieta/],
    [JSON.stringify({ app: "nutri-jm", versao: 1, dados: { alimentos: [{ id: "x", nome: "", categoria: "fat", por100: {} }] } }), /Alimento/],
    ["x".repeat(5 * 1024 * 1024 + 1), /grande demais/]
  ];
  for (const [texto, motivo] of casos) {
    const r = lerBackup(texto, HOJE);
    assert.equal(r.ok, false, texto.slice(0, 40));
    assert.match(r.erro, motivo);
  }
});

test("apagar tudo remove só as chaves do app", () => {
  const s = cheio();
  s.set("outra-coisa", 1);
  apagarTudo(s);
  assert.deepEqual(s.chaves(), ["outra-coisa"]);
});

test("resumo de backup vazio", () => {
  assert.deepEqual(Object.values(resumo({})), [0, 0, 0, 0, 0, 0, 0]);
});

test("falha de leitura impede qualquer alteração", () => {
  const destino = cheio();
  const antes = exportar(destino, HOJE);
  const read = destino.read;
  destino.read = (k) => k === "dieta" ? { ok: false } : read(k);
  assert.equal(importar(destino, { perfil: { nome: "novo" } }), false);
  destino.read = read;
  assert.deepEqual(exportar(destino, HOJE), antes);
});

test("falha de gravação restaura chaves alteradas e preserva as demais", () => {
  const destino = memoria({ perfil: { nome: "anterior" }, compras: { itens: [] }, lixo: 1 });
  const antes = exportar(destino, HOJE);
  const set = destino.set;
  destino.set = (k, v) => k === "medicoes" ? false : set(k, v);
  assert.equal(importar(destino, { perfil: { nome: "novo" }, dieta: { refeicoes: [] }, medicoes: [] }), false);
  assert.deepEqual(exportar(destino, HOJE), antes);
  assert.equal(destino.get("lixo"), 1);
});

test("falha ao remover chave restaura valores escritos e removidos antes da falha", () => {
  const destino = memoria({ perfil: { nome: "anterior" }, dieta: { refeicoes: [] }, compras: { itens: [] } });
  const antes = exportar(destino, HOJE);
  const remove = destino.remove;
  destino.remove = (k) => k === "compras" ? false : remove(k);
  assert.equal(importar(destino, { perfil: { nome: "novo" } }), false);
  assert.deepEqual(exportar(destino, HOJE), antes);
});

test("falha persistente de restauração não é informada como sucesso", () => {
  const destino = memoria({ perfil: { nome: "anterior" } });
  const set = destino.set;
  let chamadas = 0;
  destino.set = (k, v) => ++chamadas > 1 ? false : set(k, v);
  assert.equal(importar(destino, { perfil: { nome: "novo" }, dieta: { refeicoes: [] } }), false);
});

/* Fixtures fictícias: validação estrutural, não orientação médica. */
const medicacaoTeste = () => ({
  versao: 1, config: { intervaloDias: null, avisoDoses: 1 },
  canetas: [{ id: "c1", nome: "Teste", apresentacao: "multidose", volumeTotalMl: 2, volumePorDoseMl: 0.5, doseMg: 5, ativa: true }],
  aplicacoes: [{ id: "a1", canetaId: "c1", dataHora: "2026-11-15T08:00", local: "coxa-direita", doseMg: 5, volumeMl: 0.5 }],
  sintomas: [{ id: "s1", data: "2026-11-15", itens: ["nenhum"], observacao: "" }]
});
const lerMedicacao = (medicacao) => lerBackup(JSON.stringify({ app: "nutri-jm", versao: 1, dados: { medicacao } }), HOJE);

test("backup de medicação válido preserva os valores sem normalização", () => {
  const m = medicacaoTeste();
  const r = lerMedicacao(m);
  assert.equal(r.ok, true, r.erro);
  assert.deepEqual(r.dados.medicacao, m);
});
test("histórico de caneta removida e registro fora do estoque são preservados", () => {
  const m = medicacaoTeste();
  m.canetas = [];
  m.aplicacoes.push({ id: "a2", canetaId: null, dataHora: "2026-11-16T08:00", local: "coxa-esquerda", doseMg: null, volumeMl: 0 });
  const r = lerMedicacao(m);
  assert.equal(r.ok, true, r.erro);
  assert.deepEqual(r.dados.medicacao, m);
});
test("backup recusa estrutura de medicação inválida", () => {
  for (const m of [null, [], {}, { ...medicacaoTeste(), versao: 2 }, { ...medicacaoTeste(), aplicacoes: null }]) {
    const r = lerMedicacao(m);
    assert.equal(r.ok, false);
    assert.match(r.erro, /Medicação/);
  }
});
test("backup recusa registros inconsistentes sem descartá-los silenciosamente", () => {
  const casos = [
    m => { m.config.intervaloDias = -1; },
    m => { m.canetas[0].nome = 42; },
    m => { m.canetas[0].volumeTotalMl = "2"; },
    m => { m.canetas.push({ ...m.canetas[0] }); },
    m => { m.canetas.push({ ...m.canetas[0], id: "c2" }); },
    m => { m.aplicacoes[0].volumeMl = -1; },
    m => { m.aplicacoes[0].doseMg = "5"; },
    m => { m.aplicacoes[0].dataHora = "2099-01-01T08:00"; },
    m => { m.aplicacoes[0].local = "constructor"; },
    m => { m.aplicacoes.push({ ...m.aplicacoes[0] }); },
    m => { m.sintomas[0].itens = ["nenhum", "azia"]; },
    m => { m.sintomas[0].itens = ["desconhecido"]; }
  ];
  for (const alterar of casos) {
    const m = medicacaoTeste();
    alterar(m);
    const r = lerMedicacao(m);
    assert.equal(r.ok, false, String(alterar));
    assert.match(r.erro, /Medicação/);
  }
});

test("exportação não cria backup parcial quando uma chave não pode ser lida", () => {
  const s = cheio();
  const read = s.read;
  s.read = (k) => k === "medicacao" ? { ok: false } : read(k);
  assert.throws(() => exportar(s, HOJE), /ler todos os dados/);
});
test("exclusão retorna sucesso somente depois de confirmar todas as chaves", () => {
  const s = cheio();
  s.set("externo", 1);
  assert.equal(apagarTudo(s), true);
  assert.deepEqual(s.chaves(), ["externo"]);
});
test("exclusão parcial é informada e as demais chaves ainda são removidas", () => {
  const s = cheio();
  const remove = s.remove;
  s.remove = (k) => k === "medicacao" ? false : remove(k);
  assert.equal(apagarTudo(s), false);
  assert.deepEqual(s.chaves(), ["medicacao"]);
});
test("exclusão não confirma sucesso se não for possível verificar a leitura", () => {
  const s = cheio();
  s.read = () => ({ ok: false });
  assert.equal(apagarTudo(s), false);
});
test("limite de backup conta bytes UTF-8, não apenas caracteres", () => {
  const r = lerBackup("é".repeat(3 * 1024 * 1024), HOJE);
  assert.equal(r.ok, false);
  assert.match(r.erro, /grande demais/);
});
test("backup com nome de alimento de tipo inválido é recusado sem exceção", () => {
  const r = lerBackup(JSON.stringify({ app: "nutri-jm", versao: 1, dados: { alimentos: [{ id: "x", nome: 123, categoria: "fat" }] } }), HOJE);
  assert.equal(r.ok, false);
  assert.match(r.erro, /Alimento/);
});
