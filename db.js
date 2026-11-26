// Camada de persistência: mantém todas as consultas SQLite e a migração
// dos arquivos JSON legados isoladas das regras HTTP da aplicação.
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'termos.db');

const ARQUIVO_PENDENTES = path.join(DATA_DIR, 'pendentes.json');
const ARQUIVO_ASSINATURAS = path.join(DATA_DIR, 'assinaturas.json');
const ARQUIVO_CONCLUIDOS = path.join(DATA_DIR, 'concluidos.json');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS pendentes (
    id TEXT PRIMARY KEY,
    colaborador_json TEXT NOT NULL,
    criado_em TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS assinaturas (
    id TEXT PRIMARY KEY,
    colaborador_json TEXT NOT NULL,
    equipamentos_json TEXT NOT NULL,
    criado_em TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS concluidos (
    id TEXT PRIMARY KEY,
    colaborador_json TEXT NOT NULL,
    equipamentos_json TEXT NOT NULL,
    concluido_em TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS config (
    chave TEXT PRIMARY KEY,
    valor TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS avaliacoes (
    id TEXT PRIMARY KEY,
    colaborador_json TEXT NOT NULL,
    periodo TEXT NOT NULL,
    avaliado_por TEXT NOT NULL,
    criterios_json TEXT NOT NULL,
    pontos_fortes TEXT NOT NULL,
    pontos_melhoria TEXT NOT NULL,
    observacoes TEXT NOT NULL,
    criado_em TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS avaliacoes_concluidas (
    id TEXT PRIMARY KEY,
    colaborador_json TEXT NOT NULL,
    periodo TEXT NOT NULL,
    avaliado_por TEXT NOT NULL,
    criterios_json TEXT NOT NULL,
    pontos_fortes TEXT NOT NULL,
    pontos_melhoria TEXT NOT NULL,
    observacoes TEXT NOT NULL,
    concluido_em TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS disc_avaliacoes (
    id TEXT PRIMARY KEY,
    colaborador_json TEXT NOT NULL,
    criado_em TEXT NOT NULL,
    respondido_em TEXT,
    respostas_json TEXT,
    resultado_json TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_pendentes_criado_em ON pendentes (criado_em DESC);
  CREATE INDEX IF NOT EXISTS idx_assinaturas_criado_em ON assinaturas (criado_em DESC);
  CREATE INDEX IF NOT EXISTS idx_concluidos_concluido_em ON concluidos (concluido_em DESC);
  CREATE INDEX IF NOT EXISTS idx_avaliacoes_criado_em ON avaliacoes (criado_em DESC);
  CREATE INDEX IF NOT EXISTS idx_avaliacoes_concluidas_concluido_em ON avaliacoes_concluidas (concluido_em DESC);
  CREATE INDEX IF NOT EXISTS idx_disc_criado_em ON disc_avaliacoes (criado_em DESC);
`);

const statements = {
  insertPendente: db.prepare(`
    INSERT OR REPLACE INTO pendentes (id, colaborador_json, criado_em)
    VALUES (?, ?, ?)
  `),
  getPendente: db.prepare(`
    SELECT id, colaborador_json, criado_em
    FROM pendentes
    WHERE id = ?
  `),
  deletePendente: db.prepare(`
    DELETE FROM pendentes
    WHERE id = ?
  `),
  listPendentes: db.prepare(`
    SELECT id, colaborador_json, criado_em
    FROM pendentes
    ORDER BY datetime(criado_em) DESC
  `),
  insertAssinatura: db.prepare(`
    INSERT OR REPLACE INTO assinaturas (id, colaborador_json, equipamentos_json, criado_em)
    VALUES (?, ?, ?, ?)
  `),
  getAssinatura: db.prepare(`
    SELECT id, colaborador_json, equipamentos_json, criado_em
    FROM assinaturas
    WHERE id = ?
  `),
  deleteAssinatura: db.prepare(`
    DELETE FROM assinaturas
    WHERE id = ?
  `),
  listAssinaturas: db.prepare(`
    SELECT id, colaborador_json, equipamentos_json, criado_em
    FROM assinaturas
    ORDER BY datetime(criado_em) DESC
  `),
  insertConcluido: db.prepare(`
    INSERT OR REPLACE INTO concluidos (id, colaborador_json, equipamentos_json, concluido_em)
    VALUES (?, ?, ?, ?)
  `),
  deleteConcluido: db.prepare(`
    DELETE FROM concluidos
    WHERE id = ?
  `),
  listConcluidos: db.prepare(`
    SELECT id, colaborador_json, equipamentos_json, concluido_em
    FROM concluidos
    ORDER BY datetime(concluido_em) DESC
  `),
  insertAvaliacao: db.prepare(`
    INSERT OR REPLACE INTO avaliacoes
      (id, colaborador_json, periodo, avaliado_por, criterios_json, pontos_fortes, pontos_melhoria, observacoes, criado_em)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `),
  getAvaliacao: db.prepare(`
    SELECT id, colaborador_json, periodo, avaliado_por, criterios_json, pontos_fortes, pontos_melhoria, observacoes, criado_em
    FROM avaliacoes
    WHERE id = ?
  `),
  deleteAvaliacao: db.prepare(`
    DELETE FROM avaliacoes
    WHERE id = ?
  `),
  listAvaliacoes: db.prepare(`
    SELECT id, colaborador_json, periodo, avaliado_por, criterios_json, pontos_fortes, pontos_melhoria, observacoes, criado_em
    FROM avaliacoes
    ORDER BY datetime(criado_em) DESC
  `),
  insertAvaliacaoConcluida: db.prepare(`
    INSERT OR REPLACE INTO avaliacoes_concluidas
      (id, colaborador_json, periodo, avaliado_por, criterios_json, pontos_fortes, pontos_melhoria, observacoes, concluido_em)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `),
  listAvaliacoesConcluidas: db.prepare(`
    SELECT id, colaborador_json, periodo, avaliado_por, criterios_json, pontos_fortes, pontos_melhoria, observacoes, concluido_em
    FROM avaliacoes_concluidas
    ORDER BY datetime(concluido_em) DESC
  `),
  insertDisc: db.prepare(`INSERT INTO disc_avaliacoes (id, colaborador_json, criado_em) VALUES (?, ?, ?)`),
  getDisc: db.prepare(`SELECT * FROM disc_avaliacoes WHERE id = ?`),
  listDisc: db.prepare(`SELECT * FROM disc_avaliacoes ORDER BY datetime(criado_em) DESC`),
  completeDisc: db.prepare(`UPDATE disc_avaliacoes SET respondido_em = ?, respostas_json = ?, resultado_json = ? WHERE id = ? AND respondido_em IS NULL`)
};

function lerJsonLegado(caminho) {
  if (!fs.existsSync(caminho)) return {};

  try {
    return JSON.parse(fs.readFileSync(caminho, 'utf8'));
  } catch {
    return {};
  }
}

function normalizarColaborador(colaborador = {}) {
  return {
    nome: String(colaborador.nome || '').trim(),
    cargo: String(colaborador.cargo || '').trim(),
    cpf: String(colaborador.cpf || '').trim(),
    email: String(colaborador.email || '').trim(),
    telefone: String(colaborador.telefone || '').trim(),
    dataDocumento: String(colaborador.dataDocumento || '').trim()
  };
}

function normalizarEquipamento(equipamento = {}) {
  return {
    descricao: String(equipamento.descricao || '').trim(),
    patrimonio: String(equipamento.patrimonio || '').trim(),
    marca: String(equipamento.marca || '').trim(),
    modelo: String(equipamento.modelo || '').trim(),
    condicao: String(equipamento.condicao || '').trim(),
    observacao: String(equipamento.observacao || '').trim()
  };
}

function normalizarCriterioAvaliacao(criterio = {}) {
  const nota = Number(criterio.nota);

  return {
    nome: String(criterio.nome || '').trim(),
    nota: Number.isFinite(nota) ? Math.min(5, Math.max(1, Math.round(nota))) : 0,
    comentario: String(criterio.comentario || '').trim()
  };
}

function mapPendente(row) {
  if (!row) return null;

  return {
    id: row.id,
    colaborador: JSON.parse(row.colaborador_json),
    criadoEm: row.criado_em
  };
}

function mapAssinatura(row) {
  if (!row) return null;

  return {
    id: row.id,
    colaborador: JSON.parse(row.colaborador_json),
    equipamentos: JSON.parse(row.equipamentos_json),
    criadoEm: row.criado_em
  };
}

function mapConcluido(row) {
  if (!row) return null;

  return {
    id: row.id,
    colaborador: JSON.parse(row.colaborador_json),
    equipamentos: JSON.parse(row.equipamentos_json),
    concluidoEm: row.concluido_em
  };
}

function mapAvaliacao(row) {
  if (!row) return null;

  return {
    id: row.id,
    colaborador: JSON.parse(row.colaborador_json),
    periodo: row.periodo,
    avaliadoPor: row.avaliado_por,
    criterios: JSON.parse(row.criterios_json),
    pontosFortes: row.pontos_fortes,
    pontosMelhoria: row.pontos_melhoria,
    observacoes: row.observacoes,
    criadoEm: row.criado_em
  };
}

function mapAvaliacaoConcluida(row) {
  if (!row) return null;

  return {
    id: row.id,
    colaborador: JSON.parse(row.colaborador_json),
    periodo: row.periodo,
    avaliadoPor: row.avaliado_por,
    criterios: JSON.parse(row.criterios_json),
    pontosFortes: row.pontos_fortes,
    pontosMelhoria: row.pontos_melhoria,
    observacoes: row.observacoes,
    concluidoEm: row.concluido_em
  };
}

function mapDisc(row) {
  if (!row) return null;
  return {
    id: row.id,
    colaborador: JSON.parse(row.colaborador_json),
    criadoEm: row.criado_em,
    respondidoEm: row.respondido_em,
    respostas: row.respostas_json ? JSON.parse(row.respostas_json) : null,
    resultado: row.resultado_json ? JSON.parse(row.resultado_json) : null
  };
}

function criarDisc({ id, colaborador, criadoEm }) {
  statements.insertDisc.run(id, JSON.stringify(normalizarColaborador(colaborador)), criadoEm);
  return buscarDisc(id);
}

function buscarDisc(id) { return mapDisc(statements.getDisc.get(id)); }
function listarDisc() { return statements.listDisc.all().map(mapDisc); }
function concluirDisc({ id, respostas, resultado, respondidoEm }) {
  const info = statements.completeDisc.run(respondidoEm, JSON.stringify(respostas), JSON.stringify(resultado), id);
  return info.changes ? buscarDisc(id) : null;
}

function migrateLegacyData() {
  const pendentes = lerJsonLegado(ARQUIVO_PENDENTES);
  const assinaturas = lerJsonLegado(ARQUIVO_ASSINATURAS);
  const concluidos = lerJsonLegado(ARQUIVO_CONCLUIDOS);

  executarTransacao(() => {
    for (const [id, item] of Object.entries(pendentes)) {
      statements.insertPendente.run(
        id,
        JSON.stringify(normalizarColaborador(item.colaborador)),
        item.criadoEm || new Date().toISOString()
      );
    }

    for (const [id, item] of Object.entries(assinaturas)) {
      statements.insertAssinatura.run(
        id,
        JSON.stringify(normalizarColaborador(item.colaborador)),
        JSON.stringify((item.equipamentos || []).map(normalizarEquipamento)),
        item.criadoEm || new Date().toISOString()
      );
    }

    for (const [id, item] of Object.entries(concluidos)) {
      statements.insertConcluido.run(
        id,
        JSON.stringify(normalizarColaborador(item.colaborador)),
        JSON.stringify((item.equipamentos || []).map(normalizarEquipamento)),
        item.concluidoEm || new Date().toISOString()
      );
    }
  });
}

migrateLegacyData();

function criarPendente({ id, colaborador, criadoEm }) {
  statements.insertPendente.run(id, JSON.stringify(normalizarColaborador(colaborador)), criadoEm);
  return buscarPendente(id);
}

function buscarPendente(id) {
  return mapPendente(statements.getPendente.get(id));
}

function removerPendente(id) {
  statements.deletePendente.run(id);
}

function listarPendentes() {
  return statements.listPendentes.all().map(mapPendente);
}

function criarAssinatura({ id, colaborador, equipamentos, criadoEm }) {
  statements.insertAssinatura.run(
    id,
    JSON.stringify(normalizarColaborador(colaborador)),
    JSON.stringify((equipamentos || []).map(normalizarEquipamento)),
    criadoEm
  );
  return buscarAssinatura(id);
}

function buscarAssinatura(id) {
  return mapAssinatura(statements.getAssinatura.get(id));
}

function removerAssinatura(id) {
  statements.deleteAssinatura.run(id);
}

function listarAssinaturas() {
  return statements.listAssinaturas.all().map(mapAssinatura);
}

function concluirAssinatura({ id, colaborador, equipamentos, concluidoEm }) {
  return executarTransacao(() => {
    const assinatura = buscarAssinatura(id);

    if (!assinatura) return null;

    statements.insertConcluido.run(
      id,
      JSON.stringify(normalizarColaborador(colaborador)),
      JSON.stringify((equipamentos || []).map(normalizarEquipamento)),
      concluidoEm
    );
    statements.deleteAssinatura.run(id);

    return {
      id,
      colaborador: normalizarColaborador(colaborador),
      equipamentos: (equipamentos || []).map(normalizarEquipamento),
      concluidoEm
    };
  });
}

// Exclui um termo em qualquer etapa (aguardando TI, aguardando assinatura ou assinado).
// Retorna a etapa de onde ele foi removido, ou null se o id nao existir.
function excluirTermo(id) {
  return executarTransacao(() => {
    if (statements.deletePendente.run(id).changes > 0) return 'pendente';
    if (statements.deleteAssinatura.run(id).changes > 0) return 'assinatura';
    if (statements.deleteConcluido.run(id).changes > 0) return 'concluido';
    return null;
  });
}

function listarConcluidos() {
  return statements.listConcluidos.all().map(mapConcluido);
}

function criarAvaliacao({ id, colaborador, periodo, avaliadoPor, criterios, pontosFortes, pontosMelhoria, observacoes, criadoEm }) {
  statements.insertAvaliacao.run(
    id,
    JSON.stringify(normalizarColaborador(colaborador)),
    String(periodo || '').trim(),
    String(avaliadoPor || '').trim(),
    JSON.stringify((criterios || []).map(normalizarCriterioAvaliacao)),
    String(pontosFortes || '').trim(),
    String(pontosMelhoria || '').trim(),
    String(observacoes || '').trim(),
    criadoEm
  );
  return buscarAvaliacao(id);
}

function buscarAvaliacao(id) {
  return mapAvaliacao(statements.getAvaliacao.get(id));
}

function listarAvaliacoes() {
  return statements.listAvaliacoes.all().map(mapAvaliacao);
}

function concluirAvaliacao({ id, colaborador, periodo, avaliadoPor, criterios, pontosFortes, pontosMelhoria, observacoes, concluidoEm }) {
  return executarTransacao(() => {
    const avaliacao = buscarAvaliacao(id);

    if (!avaliacao) return null;

    statements.insertAvaliacaoConcluida.run(
      id,
      JSON.stringify(normalizarColaborador(colaborador)),
      String(periodo || '').trim(),
      String(avaliadoPor || '').trim(),
      JSON.stringify((criterios || []).map(normalizarCriterioAvaliacao)),
      String(pontosFortes || '').trim(),
      String(pontosMelhoria || '').trim(),
      String(observacoes || '').trim(),
      concluidoEm
    );
    statements.deleteAvaliacao.run(id);

    return {
      id,
      colaborador: normalizarColaborador(colaborador),
      periodo: String(periodo || '').trim(),
      avaliadoPor: String(avaliadoPor || '').trim(),
      criterios: (criterios || []).map(normalizarCriterioAvaliacao),
      pontosFortes: String(pontosFortes || '').trim(),
      pontosMelhoria: String(pontosMelhoria || '').trim(),
      observacoes: String(observacoes || '').trim(),
      concluidoEm
    };
  });
}

function listarAvaliacoesConcluidas() {
  return statements.listAvaliacoesConcluidas.all().map(mapAvaliacaoConcluida);
}

function fecharBanco() {
  db.close();
}

function executarTransacao(callback) {
  db.exec('BEGIN IMMEDIATE');

  try {
    const resultado = callback();
    db.exec('COMMIT');
    return resultado;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

const stmtGetConfig = db.prepare(`SELECT valor FROM config WHERE chave = ?`);
const stmtSetConfig = db.prepare(`INSERT OR REPLACE INTO config (chave, valor) VALUES (?, ?)`);

function getConfig(chave, padrao = '') {
  const row = stmtGetConfig.get(chave);
  return row ? row.valor : padrao;
}

function setConfig(chave, valor) {
  stmtSetConfig.run(chave, String(valor));
}

module.exports = {
  buscarAssinatura,
  buscarAvaliacao,
  buscarPendente,
  buscarDisc,
  concluirAssinatura,
  concluirAvaliacao,
  concluirDisc,
  criarAssinatura,
  criarAvaliacao,
  criarPendente,
  criarDisc,
  excluirTermo,
  fecharBanco,
  getConfig,
  listarAssinaturas,
  listarAvaliacoes,
  listarAvaliacoesConcluidas,
  listarConcluidos,
  listarPendentes,
  listarDisc,
  normalizarColaborador,
  normalizarCriterioAvaliacao,
  normalizarEquipamento,
  removerAssinatura,
  removerPendente,
  setConfig
};
