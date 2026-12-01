const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const pasta = path.join(__dirname, '..', 'data');
fs.mkdirSync(pasta, { recursive: true });
const db = new DatabaseSync(path.join(pasta, 'documentos.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS documentos_assinatura (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL,
    titulo TEXT NOT NULL,
    tipo TEXT NOT NULL CHECK (tipo IN ('termo', 'contrato')),
    nome TEXT NOT NULL,
    email TEXT NOT NULL,
    arquivo_nome TEXT NOT NULL,
    original_pdf BLOB NOT NULL,
    pdf_assinado BLOB,
    assinatura_png BLOB,
    status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'assinado')),
    criado_em TEXT NOT NULL,
    assinado_em TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_documentos_status ON documentos_assinatura(status, criado_em DESC);
`);

const sql = {
  criar: db.prepare(`INSERT INTO documentos_assinatura
    (id, token_hash, titulo, tipo, nome, email, arquivo_nome, original_pdf, criado_em)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`),
  porId: db.prepare('SELECT * FROM documentos_assinatura WHERE id = ?'),
  porToken: db.prepare('SELECT * FROM documentos_assinatura WHERE id = ? AND token_hash = ?'),
  listar: db.prepare(`SELECT id, titulo, tipo, nome, email, arquivo_nome, status, criado_em, assinado_em
    FROM documentos_assinatura ORDER BY criado_em DESC`),
  assinar: db.prepare(`UPDATE documentos_assinatura SET pdf_assinado = ?, assinatura_png = ?, status = 'assinado', assinado_em = ?
    WHERE id = ? AND token_hash = ? AND status = 'pendente'`),
  novoToken: db.prepare(`UPDATE documentos_assinatura SET token_hash = ? WHERE id = ? AND status = 'pendente'`)
};

module.exports = {
  criar({ id, tokenHash, titulo, tipo, nome, email, arquivoNome, pdf }) {
    sql.criar.run(id, tokenHash, titulo, tipo, nome, email, arquivoNome, pdf, new Date().toISOString());
  },
  buscar(id) { return sql.porId.get(id); },
  buscarPorToken(id, tokenHash) { return sql.porToken.get(id, tokenHash); },
  listar() { return sql.listar.all(); },
  renovarToken(id, tokenHash) { return sql.novoToken.run(tokenHash, id).changes === 1; },
  finalizar({ id, tokenHash, pdfAssinado, assinaturaPng }) {
    return sql.assinar.run(pdfAssinado, assinaturaPng, new Date().toISOString(), id, tokenHash).changes === 1;
  },
  fechar() { db.close(); }
};
