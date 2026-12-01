// Painel do RH em /rh/canal (endereço a cadastrar no GLPI). Login próprio,
// independente das demais telas internas.
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { TIPOS, IMPACTOS, STATUS } = require('./opcoes');
const { ErroCanal, texto, chaveDe } = require('./validacao');
const { criarLimite, cabecalhos, exigirOrigemPropria, tratarErro } = require('./seguranca');

const COOKIE = 'canal_sessao';
const DURACAO_SESSAO_MS = 4 * 60 * 60 * 1000;
const TAMANHO_MIN_SENHA = 12;
const TAMANHO_PAGINA = 50;
const QUINZE_MIN = 15 * 60 * 1000;
const digest = valor => crypto.createHash('sha256').update(String(valor)).digest();
const iguais = (a, b) => crypto.timingSafeEqual(digest(a), digest(b));

function lerCookie(req) {
  const par = (req.get('cookie') || '').split(';').map(p => p.trim()).find(p => p.startsWith(`${COOKIE}=`));
  return par ? par.slice(COOKIE.length + 1) : '';
}

function criarPainel({ banco, notificacoes, usuario, senha, urlPublica = '' }) {
  const router = express.Router();
  // Sem senha forte definida o painel fica fechado, em vez de aceitar um padrão.
  const configurado = Boolean(usuario) && String(senha || '').length >= TAMANHO_MIN_SENHA;
  const sessoes = new Map();

  router.use(cabecalhos);
  router.get('/', (req, res) => res.sendFile(path.join(__dirname, 'painel', 'index.html')));
  router.use(express.static(path.join(__dirname, 'painel'), { index: false, redirect: false }));
  router.use('/api', exigirOrigemPropria, express.json({ limit: '50kb' }));

  const opcoesCookie = req => ({ httpOnly: true, sameSite: 'strict', secure: req.secure, path: '/rh/canal' });

  router.post('/api/login',
    criarLimite({ maximo: 10, janelaMs: QUINZE_MIN }),
    criarLimite({ maximo: 50, janelaMs: QUINZE_MIN, chave: () => 'conta' }),
    (req, res) => {
      if (!configurado) throw new ErroCanal('Painel ainda não configurado. Procure o TI.', 503);
      const usuarioOk = iguais(req.body?.usuario ?? '', usuario);
      const senhaOk = iguais(req.body?.senha ?? '', senha);
      if (!usuarioOk || !senhaOk) {
        banco.auditar('-', 'login_falhou');
        throw new ErroCanal('Usuário ou senha inválidos.', 401);
      }
      const agora = Date.now();
      for (const [id, expira] of sessoes) if (expira <= agora) sessoes.delete(id);
      const token = crypto.randomBytes(32).toString('base64url');
      sessoes.set(digest(token).toString('hex'), agora + DURACAO_SESSAO_MS);
      res.cookie(COOKIE, token, { ...opcoesCookie(req), maxAge: DURACAO_SESSAO_MS });
      banco.auditar(usuario, 'login');
      res.json({ ok: true });
    });

  // Toda rota de API declarada abaixo desta linha exige sessão.
  router.use('/api', (req, res, next) => {
    const id = digest(lerCookie(req)).toString('hex');
    if (!((sessoes.get(id) || 0) > Date.now())) {
      return res.status(401).json({ erro: 'Sessão expirada. Entre novamente.' });
    }
    req.sessaoId = id;
    next();
  });

  router.post('/api/logout', (req, res) => {
    sessoes.delete(req.sessaoId);
    res.clearCookie(COOKIE, opcoesCookie(req));
    banco.auditar(usuario, 'logout');
    res.json({ ok: true });
  });

  router.get('/api/relatos', (req, res) => {
    const status = req.query.status ? chaveDe(STATUS, req.query.status, 'Status') : '';
    const categoria = req.query.categoria
      ? chaveDe({ denuncia: true, sugestao: true }, req.query.categoria, 'Categoria') : '';
    const pagina = Math.min(Math.max(Number.parseInt(req.query.pagina, 10) || 1, 1), 10000);
    const linhas = banco.listarRelatos({
      status, categoria, limite: TAMANHO_PAGINA + 1, deslocamento: (pagina - 1) * TAMANHO_PAGINA
    });
    res.json({
      ...banco.contar(),
      temMais: linhas.length > TAMANHO_PAGINA,
      opcoesStatus: STATUS,
      urlPublica,
      itens: linhas.slice(0, TAMANHO_PAGINA).map(r => ({
        id: r.id, protocolo: r.protocolo, anonimo: Boolean(r.anonimo), tipo: TIPOS[r.tipo],
        status: r.status, lido: Boolean(r.lido), criadoEm: r.criado_em
      }))
    });
  });

  router.param('id', (req, res, next, id) => {
    req.relato = banco.buscarRelato(id);
    if (!req.relato) return res.status(404).json({ erro: 'Relato não encontrado.' });
    next();
  });

  router.get('/api/relatos/:id', (req, res) => {
    const r = req.relato;
    banco.marcarLido(r.id);
    banco.auditar(usuario, 'visualizou', r.id);
    res.json({
      id: r.id, protocolo: r.protocolo, anonimo: Boolean(r.anonimo), email: r.email, tipo: TIPOS[r.tipo],
      descricao: r.descricao, dataOcorrido: r.data_ocorrido, local: r.local, pessoas: r.pessoas,
      area: r.area, processo: r.processo, impacto: IMPACTOS[r.impacto] || '',
      status: r.status, criadoEm: r.criado_em,
      mensagens: banco.listarMensagens(r.id).map(m => ({ autor: m.autor, texto: m.texto, criadoEm: m.criado_em })),
      anexos: banco.listarAnexos(r.id)
    });
  });

  router.post('/api/relatos/:id/status', (req, res) => {
    const status = chaveDe(STATUS, req.body?.status, 'Status');
    if (status !== req.relato.status) {
      banco.mudarStatus(req.relato.id, status);
      banco.auditar(usuario, 'status', req.relato.id, `${req.relato.status} -> ${status}`);
      if (req.relato.email) notificacoes.avisarRelator(req.relato.email, req.relato.protocolo);
    }
    res.json({ ok: true });
  });

  router.delete('/api/relatos/:id', (req, res) => {
    banco.excluirRelato(req.relato.id, usuario);
    res.json({ ok: true });
  });

  router.post('/api/relatos/:id/mensagens', (req, res) => {
    const autor = chaveDe({ rh: true, nota: true }, req.body?.autor, 'Destino');
    banco.adicionarMensagem(req.relato.id, autor, texto(req.body?.texto, 'Mensagem', 3000, true));
    banco.auditar(usuario, autor === 'nota' ? 'nota_interna' : 'respondeu', req.relato.id);
    if (autor === 'rh' && req.relato.email) notificacoes.avisarRelator(req.relato.email, req.relato.protocolo);
    res.status(201).json({ ok: true });
  });

  router.get('/api/relatos/:id/anexos/:anexoId', (req, res) => {
    const anexo = banco.buscarAnexo(req.relato.id, req.params.anexoId);
    if (!anexo) throw new ErroCanal('Anexo não encontrado.', 404);
    banco.auditar(usuario, 'baixou_anexo', req.relato.id, req.params.anexoId);
    // Sempre como download: arquivo de terceiro nunca é aberto na origem do sistema.
    res.attachment(anexo.nome).type(anexo.mime).send(Buffer.from(anexo.conteudo));
  });

  router.use('/api', (req, res) => res.status(404).json({ erro: 'Não encontrado.' }));
  router.use(tratarErro);
  return router;
}

module.exports = { criarPainel };
