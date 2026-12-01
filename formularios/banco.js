const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const pasta = path.join(__dirname, '..', 'data');
fs.mkdirSync(pasta, { recursive: true });
const db = new DatabaseSync(path.join(pasta, 'formularios.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS formularios (
    id TEXT PRIMARY KEY,
    titulo TEXT NOT NULL,
    descricao TEXT NOT NULL,
    anonimo INTEGER NOT NULL CHECK (anonimo IN (0, 1)),
    perguntas_json TEXT NOT NULL,
    ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
    criado_em TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS contatos (
    email TEXT PRIMARY KEY,
    nome TEXT NOT NULL,
    atualizado_em TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS convites (
    token_hash TEXT PRIMARY KEY,
    formulario_id TEXT NOT NULL REFERENCES formularios(id),
    email TEXT NOT NULL,
    nome TEXT NOT NULL,
    enviado_em TEXT NOT NULL,
    respondido_em TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_convites_form_email ON convites(formulario_id, email);
  CREATE TABLE IF NOT EXISTS tokens_anonimos (
    token_hash TEXT PRIMARY KEY,
    formulario_id TEXT NOT NULL REFERENCES formularios(id),
    usado_em TEXT
  );
  CREATE TABLE IF NOT EXISTS respostas (
    id TEXT PRIMARY KEY,
    formulario_id TEXT NOT NULL REFERENCES formularios(id),
    email TEXT NOT NULL DEFAULT '',
    nome TEXT NOT NULL DEFAULT '',
    respostas_json TEXT NOT NULL,
    criado_em TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_respostas_form ON respostas(formulario_id, criado_em DESC);
`);

const stmt = {
  criarFormulario: db.prepare(`INSERT INTO formularios
    (id, titulo, descricao, anonimo, perguntas_json, criado_em) VALUES (?, ?, ?, ?, ?, ?)`),
  formulario: db.prepare('SELECT * FROM formularios WHERE id = ?'),
  formularios: db.prepare('SELECT * FROM formularios ORDER BY criado_em DESC'),
  fecharFormulario: db.prepare('UPDATE formularios SET ativo = ? WHERE id = ?'),
  importarContato: db.prepare(`INSERT INTO contatos (email, nome, atualizado_em) VALUES (?, ?, ?)
    ON CONFLICT(email) DO UPDATE SET nome = excluded.nome, atualizado_em = excluded.atualizado_em`),
  contatos: db.prepare('SELECT email, nome, atualizado_em FROM contatos ORDER BY nome COLLATE NOCASE, email'),
  contato: db.prepare('SELECT email, nome FROM contatos WHERE email = ?'),
  excluirContato: db.prepare('DELETE FROM contatos WHERE email = ?'),
  convitePorEmail: db.prepare('SELECT token_hash, respondido_em FROM convites WHERE formulario_id = ? AND email = ? ORDER BY enviado_em DESC LIMIT 1'),
  inserirConvite: db.prepare(`INSERT INTO convites (token_hash, formulario_id, email, nome, enviado_em)
    VALUES (?, ?, ?, ?, ?)`),
  excluirConvitesPendentes: db.prepare('DELETE FROM convites WHERE formulario_id = ? AND email = ? AND respondido_em IS NULL'),
  convite: db.prepare('SELECT formulario_id, email, nome, respondido_em FROM convites WHERE token_hash = ?'),
  marcarConvite: db.prepare('UPDATE convites SET respondido_em = ? WHERE token_hash = ? AND respondido_em IS NULL'),
  inserirTokenAnonimo: db.prepare('INSERT INTO tokens_anonimos (token_hash, formulario_id) VALUES (?, ?)'),
  tokenAnonimo: db.prepare('SELECT formulario_id, usado_em FROM tokens_anonimos WHERE token_hash = ?'),
  marcarTokenAnonimo: db.prepare('UPDATE tokens_anonimos SET usado_em = ? WHERE token_hash = ? AND formulario_id = ? AND usado_em IS NULL'),
  contarRespostas: db.prepare('SELECT COUNT(*) AS total FROM respostas WHERE formulario_id = ?'),
  respostas: db.prepare('SELECT id, email, nome, respostas_json, criado_em FROM respostas WHERE formulario_id = ? ORDER BY criado_em DESC'),
  inserirResposta: db.prepare('INSERT INTO respostas (id, formulario_id, email, nome, respostas_json, criado_em) VALUES (?, ?, ?, ?, ?, ?)')
};

const mapFormulario = row => row && ({
  id: row.id, titulo: row.titulo, descricao: row.descricao, anonimo: Boolean(row.anonimo),
  perguntas: JSON.parse(row.perguntas_json), ativo: Boolean(row.ativo), criadoEm: row.criado_em
});

function transacao(callback) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const valor = callback();
    db.exec('COMMIT');
    return valor;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

module.exports = {
  criarFormulario(dados) {
    stmt.criarFormulario.run(dados.id, dados.titulo, dados.descricao, dados.anonimo ? 1 : 0,
      JSON.stringify(dados.perguntas), new Date().toISOString());
    return this.buscarFormulario(dados.id);
  },
  buscarFormulario(id) { return mapFormulario(stmt.formulario.get(id)); },
  listarFormularios() {
    return stmt.formularios.all().map(row => ({ ...mapFormulario(row), respostas: stmt.contarRespostas.get(row.id).total }));
  },
  definirAtivo(id, ativo) { return stmt.fecharFormulario.run(ativo ? 1 : 0, id).changes === 1; },
  importarContatos(contatos) {
    const agora = new Date().toISOString();
    transacao(() => contatos.forEach(({ email, nome }) => stmt.importarContato.run(email, nome, agora)));
    return contatos.length;
  },
  listarContatos() { return stmt.contatos.all(); },
  buscarContato(email) { return stmt.contato.get(email); },
  excluirContato(email) { return stmt.excluirContato.run(email).changes === 1; },
  convitePorEmail(formId, email) { return stmt.convitePorEmail.get(formId, email); },
  salvarConvite({ tokenHash, formularioId, email, nome }) {
    transacao(() => {
      stmt.excluirConvitesPendentes.run(formularioId, email);
      stmt.inserirConvite.run(tokenHash, formularioId, email, nome, new Date().toISOString());
    });
  },
  salvarTokenAnonimo(token, formularioId) { stmt.inserirTokenAnonimo.run(token, formularioId); },
  buscarConvite(tokenHash) { return stmt.convite.get(tokenHash); },
  buscarTokenAnonimo(tokenHash) { return stmt.tokenAnonimo.get(tokenHash); },
  registrarResposta({ id, formulario, email = '', nome = '', respostas, tokenHash = '' }) {
    return transacao(() => {
      const mudou = formulario.anonimo
        ? stmt.marcarTokenAnonimo.run(new Date().toISOString(), tokenHash, formulario.id).changes
        : stmt.marcarConvite.run(new Date().toISOString(), tokenHash).changes;
      if (mudou !== 1) return false;
      stmt.inserirResposta.run(id, formulario.id, email, nome, JSON.stringify(respostas), new Date().toISOString());
      return true;
    });
  },
  listarRespostas(formId) {
    return stmt.respostas.all(formId).map(row => ({
      id: row.id, email: row.email, nome: row.nome, respostas: JSON.parse(row.respostas_json), criadoEm: row.criado_em
    }));
  },
  fechar() { db.close(); }
};
