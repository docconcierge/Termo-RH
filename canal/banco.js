// Persistência do canal em arquivo próprio (data/canal.db), separado dos termos,
// para que nenhuma rota já existente alcance os relatos.
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
const { MAX_ANEXOS, STATUS_ENCERRADOS } = require('./opcoes');

// Sem 0/O e 1/I/L para evitar erro ao copiar o código à mão.
const ALFABETO = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const sortear = tamanho => Array.from({ length: tamanho }, () => ALFABETO[crypto.randomInt(ALFABETO.length)]).join('');
const normalizarChave = chave => String(chave || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
// SHA-256 basta aqui: a chave é aleatória (~79 bits), não uma senha escolhida por alguém.
const hashChave = chave => crypto.createHash('sha256').update(normalizarChave(chave)).digest();
const agora = () => new Date().toISOString();

function criarBanco(caminho) {
  const db = new DatabaseSync(caminho);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS relatos (
      id TEXT PRIMARY KEY,
      protocolo TEXT NOT NULL UNIQUE,
      chave_hash BLOB NOT NULL,
      anonimo INTEGER NOT NULL CHECK (anonimo IN (0, 1)),
      email TEXT NOT NULL,
      tipo TEXT NOT NULL,
      descricao TEXT NOT NULL,
      data_ocorrido TEXT NOT NULL,
      local TEXT NOT NULL,
      pessoas TEXT NOT NULL,
      area TEXT NOT NULL,
      processo TEXT NOT NULL,
      impacto TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'recebido',
      lido INTEGER NOT NULL DEFAULT 0,
      criado_em TEXT NOT NULL,
      atualizado_em TEXT NOT NULL,
      CHECK (anonimo = 0 OR email = '')
    );
    CREATE TABLE IF NOT EXISTS mensagens (
      id TEXT PRIMARY KEY,
      relato_id TEXT NOT NULL REFERENCES relatos(id),
      autor TEXT NOT NULL CHECK (autor IN ('rh', 'relator', 'nota')),
      texto TEXT NOT NULL,
      criado_em TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS anexos (
      id TEXT PRIMARY KEY,
      relato_id TEXT NOT NULL REFERENCES relatos(id),
      nome TEXT NOT NULL,
      mime TEXT NOT NULL,
      tamanho INTEGER NOT NULL,
      conteudo BLOB NOT NULL,
      criado_em TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS auditoria (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      usuario TEXT NOT NULL,
      acao TEXT NOT NULL,
      relato_id TEXT,
      detalhe TEXT NOT NULL,
      criado_em TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_relatos_criado_em ON relatos (criado_em DESC);
    CREATE INDEX IF NOT EXISTS idx_mensagens_relato ON mensagens (relato_id, criado_em);
    CREATE INDEX IF NOT EXISTS idx_anexos_relato ON anexos (relato_id);
  `);

  const sql = {
    inserir: db.prepare(`
      INSERT INTO relatos (id, protocolo, chave_hash, anonimo, email, tipo, descricao, data_ocorrido,
        local, pessoas, area, processo, impacto, criado_em, atualizado_em)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    porProtocolo: db.prepare('SELECT * FROM relatos WHERE protocolo = ?'),
    porId: db.prepare('SELECT * FROM relatos WHERE id = ?'),
    // Filtro vazio equivale a "todos".
    listar: db.prepare(`
      SELECT id, protocolo, anonimo, tipo, status, lido, criado_em
      FROM relatos
      WHERE (? = '' OR status = ?)
        AND (? = '' OR (tipo = 'sugestao') = ?)
      ORDER BY criado_em DESC
      LIMIT ? OFFSET ?
    `),
    contar: db.prepare('SELECT COUNT(*) AS total, COALESCE(SUM(lido = 0), 0) AS naoLidos FROM relatos'),
    marcarLido: db.prepare('UPDATE relatos SET lido = ? WHERE id = ?'),
    mudarStatus: db.prepare('UPDATE relatos SET status = ?, atualizado_em = ? WHERE id = ?'),
    apagarRelato: db.prepare('DELETE FROM relatos WHERE id = ?'),
    apagarMensagens: db.prepare('DELETE FROM mensagens WHERE relato_id = ?'),
    apagarAnexos: db.prepare('DELETE FROM anexos WHERE relato_id = ?'),
    tocar: db.prepare('UPDATE relatos SET atualizado_em = ? WHERE id = ?'),
    inserirMensagem: db.prepare('INSERT INTO mensagens (id, relato_id, autor, texto, criado_em) VALUES (?, ?, ?, ?, ?)'),
    mensagens: db.prepare('SELECT autor, texto, criado_em FROM mensagens WHERE relato_id = ? ORDER BY criado_em, rowid'),
    // A contagem fica no próprio INSERT para o limite valer também em envios simultâneos.
    inserirAnexo: db.prepare(`
      INSERT INTO anexos (id, relato_id, nome, mime, tamanho, conteudo, criado_em)
      SELECT ?, ?, ?, ?, ?, ?, ?
      WHERE (SELECT COUNT(*) FROM anexos WHERE relato_id = ?) < ?
    `),
    anexos: db.prepare('SELECT id, nome, tamanho FROM anexos WHERE relato_id = ? ORDER BY criado_em'),
    anexo: db.prepare('SELECT nome, mime, conteudo FROM anexos WHERE id = ? AND relato_id = ?'),
    auditar: db.prepare('INSERT INTO auditoria (usuario, acao, relato_id, detalhe, criado_em) VALUES (?, ?, ?, ?, ?)')
  };

  function criarRelato(dados) {
    const ano = new Date().getFullYear();
    let protocolo;
    do { protocolo = `CEE-${ano}-${sortear(6)}`; } while (sql.porProtocolo.get(protocolo));
    const chave = sortear(16).match(/.{4}/g).join('-');
    const quando = agora();
    sql.inserir.run(crypto.randomUUID(), protocolo, hashChave(chave), dados.anonimo ? 1 : 0, dados.email, dados.tipo,
      dados.descricao, dados.dataOcorrido, dados.local, dados.pessoas, dados.area, dados.processo, dados.impacto,
      quando, quando);
    return { protocolo, chave };
  }

  // Protocolo inexistente e chave errada devolvem o mesmo resultado (null).
  function autenticarRelator(protocolo, chave) {
    const relato = sql.porProtocolo.get(String(protocolo || '').trim().toUpperCase());
    const esperado = relato ? Buffer.from(relato.chave_hash) : Buffer.alloc(32);
    return crypto.timingSafeEqual(hashChave(chave), esperado) && relato ? relato : null;
  }

  function adicionarMensagem(relatoId, autor, texto) {
    const quando = agora();
    sql.inserirMensagem.run(crypto.randomUUID(), relatoId, autor, texto, quando);
    if (autor !== 'nota') sql.tocar.run(quando, relatoId);
    if (autor === 'relator') sql.marcarLido.run(0, relatoId);
  }

  function adicionarAnexo(relatoId, { nome, mime, conteudo }) {
    const { changes } = sql.inserirAnexo.run(crypto.randomUUID(), relatoId, nome, mime, conteudo.length, conteudo,
      agora(), relatoId, MAX_ANEXOS);
    if (changes) sql.marcarLido.run(0, relatoId);
    return Number(changes) === 1;
  }

  function excluirRelato(relatoId, usuario) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const relato = sql.porId.get(relatoId);
      if (!relato) {
        db.exec('COMMIT');
        return false;
      }
      sql.apagarMensagens.run(relatoId);
      sql.apagarAnexos.run(relatoId);
      sql.apagarRelato.run(relatoId);
      sql.auditar.run(usuario, 'excluiu', relatoId, relato.protocolo, agora());
      db.exec('COMMIT');
      return true;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function listarRelatos({ status = '', categoria = '', limite, deslocamento = 0 }) {
    return sql.listar.all(status, status, categoria, categoria === 'sugestao' ? 1 : 0, limite, deslocamento);
  }

  return {
    criarRelato,
    autenticarRelator,
    adicionarMensagem,
    adicionarAnexo,
    listarRelatos,
    buscarRelato: id => sql.porId.get(id),
    contar: () => sql.contar.get(),
    marcarLido: id => sql.marcarLido.run(1, id),
    mudarStatus: (id, status) => sql.mudarStatus.run(status, agora(), id),
    excluirRelato,
    listarMensagens: id => sql.mensagens.all(id),
    listarAnexos: id => sql.anexos.all(id),
    buscarAnexo: (relatoId, anexoId) => sql.anexo.get(anexoId, relatoId),
    auditar: (usuario, acao, relatoId = null, detalhe = '') => sql.auditar.run(usuario, acao, relatoId, detalhe, agora()),
    encerrado: relato => STATUS_ENCERRADOS.includes(relato.status),
    fechar: () => db.close()
  };
}

module.exports = { criarBanco };
