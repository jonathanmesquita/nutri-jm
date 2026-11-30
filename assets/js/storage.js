/*
 * Única porta para o localStorage (especificação, item 23). Chaves com
 * prefixo, valores em JSON, e falha de armazenamento nunca derruba o app
 * (modo privado, cota cheia, armazenamento bloqueado).
 */

const PREFIXO = "nutrijm:";

export const storage = {
  get(chave, padrao = null) {
    try {
      const bruto = localStorage.getItem(PREFIXO + chave);
      return bruto === null ? padrao : JSON.parse(bruto);
    } catch {
      return padrao;
    }
  },

  /* Leitura estrita para operações que não podem confundir erro com ausência. */
  read(chave) {
    try {
      const bruto = localStorage.getItem(PREFIXO + chave);
      return bruto === null
        ? { ok: true, exists: false }
        : { ok: true, exists: true, value: JSON.parse(bruto) };
    } catch {
      return { ok: false };
    }
  },

  set(chave, valor) {
    try {
      localStorage.setItem(PREFIXO + chave, JSON.stringify(valor));
      return true;
    } catch {
      return false;
    }
  },

  remove(chave) {
    try {
      localStorage.removeItem(PREFIXO + chave);
      return true;
    } catch {
      return false;
    }
  }
};
