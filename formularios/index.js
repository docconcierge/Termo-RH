const crypto = require('crypto');
const express = require('express');
const path = require('path');
const banco = require('./banco');
const { iniciarDocumentos } = require('../documentos');

const DIRETORIO_ADMIN = path.join(__dirname, 'admin');
const DIRETORIO_PUBLICO = path.join(__dirname, 'public');
const DURACAO_SESSAO = 4 * 60 * 60 * 1000;
const MAX_LOTE = 25;
const TIPO_PERGUNTA = new Set(['curta', 'longa', 'unica', 'multipla', 'simnao', 'nota']);
const hash = valor => crypto.createHash('sha256').update(String(valor)).digest();
const tokenHash = token => hash(token).toString('hex');
const igual = (a, b) => crypto.timingSafeEqual(hash(a), hash(b));
const validoEmail = email => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const limitarTexto = (valor, max) => String(valor ?? '').trim().slice(0, max);
const escaparHtml = valor => String(valor).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function validarPerguntas(entrada) {
  if (!Array.isArray(entrada) || entrada.length < 1 || entrada.length > 50) throw new Error('Adicione de 1 a 50 perguntas.');
  return entrada.map((pergunta, indice) => {
    const tipo = String(pergunta?.tipo || '');
    const texto = limitarTexto(pergunta?.texto, 300);
    if (!TIPO_PERGUNTA.has(tipo) || !texto) throw new Error(`Revise a pergunta ${indice + 1}.`);
    const opcoes = ['unica', 'multipla'].includes(tipo)
      ? (Array.isArray(pergunta.opcoes) ? pergunta.opcoes : []).map(v => limitarTexto(v, 150)).filter(Boolean)
      : [];
    if (['unica', 'multipla'].includes(tipo) && (opcoes.length < 2 || opcoes.length > 20)) {
      throw new Error(`A pergunta ${indice + 1} precisa ter de 2 a 20 opções.`);
    }
    return { id: crypto.randomUUID(), texto, tipo, obrigatoria: Boolean(pergunta.obrigatoria), opcoes };
  });
}

function validarRespostas(formulario, entrada) {
  if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada)) throw new Error('Respostas inválidas.');
  const resposta = {};
  for (const pergunta of formulario.perguntas) {
    let valor = entrada[pergunta.id];
    if (pergunta.tipo === 'multipla') {
      if (!Array.isArray(valor)) valor = [];
      valor = [...new Set(valor.map(v => limitarTexto(v, 150)))];
      if (valor.some(v => !pergunta.opcoes.includes(v))) throw new Error('Há uma opção inválida.');
    } else if (pergunta.tipo === 'nota') {
      if (valor === '' || valor === undefined || valor === null) valor = '';
      else {
        valor = Number(valor);
        if (!Number.isInteger(valor) || valor < 1 || valor > 5) throw new Error('Use uma nota de 1 a 5.');
      }
    } else {
      valor = limitarTexto(valor, pergunta.tipo === 'longa' ? 5000 : 500);
      if (pergunta.tipo === 'unica' && valor && !pergunta.opcoes.includes(valor)) throw new Error('Há uma opção inválida.');
      if (pergunta.tipo === 'simnao' && valor && !['sim', 'nao'].includes(valor)) throw new Error('Resposta inválida.');
    }
    const vazio = Array.isArray(valor) ? valor.length === 0 : valor === '';
    if (pergunta.obrigatoria && vazio) throw new Error(`Responda: ${pergunta.texto}`);
    resposta[pergunta.id] = valor;
  }
  return resposta;
}

function criarLimitePublico() {
  const acessos = new Map();
  setInterval(() => {
    const agora = Date.now();
    for (const [chave, item] of acessos) if (item.expira < agora) acessos.delete(chave);
  }, 60_000).unref();
  return (req, res, next) => {
    const chave = hash(`${req.ip}:${req.params.id || ''}`).toString('hex');
    const agora = Date.now();
    const item = acessos.get(chave);
    if (item && item.expira > agora && item.total >= 100) return res.status(429).json({ erro: 'Muitas tentativas. Aguarde um minuto.' });
    if (!item || item.expira <= agora) acessos.set(chave, { total: 1, expira: agora + 60_000 });
    else item.total += 1;
    next();
  };
}

function criarAdmin({ criarTransporter, documentos }) {
  const router = express.Router();
  const sessoes = new Map();
  const tentativas = new Map();
  router.use((req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
    });
    next();
  });
  router.get('/', (req, res) => res.sendFile(path.join(DIRETORIO_ADMIN, 'index.html')));
  router.use(express.static(DIRETORIO_ADMIN, { index: false, redirect: false }));
  router.use('/api', express.json({ limit: '15mb' }));
  router.use('/api', (req, res, next) => {
    if (req.method === 'GET' || req.get('X-Formularios') === '1') return next();
    res.status(403).json({ erro: 'Requisição não autorizada.' });
  });
  const cookie = req => (req.get('cookie') || '').split(';').map(v => v.trim()).find(v => v.startsWith('rh_forms='))?.slice(9) || '';
  const opcoesCookie = req => ({ httpOnly: true, sameSite: 'strict', secure: req.secure, path: '/rh/formularios', maxAge: DURACAO_SESSAO });

  router.post('/api/login', (req, res) => {
    const ip = req.ip || 'desconhecido';
    const tentativa = tentativas.get(ip);
    if (tentativa && tentativa.bloqueadoAte > Date.now()) return res.status(429).json({ erro: 'Muitas tentativas. Aguarde alguns minutos.' });
    const usuario = process.env.RH_USERNAME || '';
    const senha = process.env.RH_PASSWORD || '';
    if (!usuario || !senha || senha.length < 12) return res.status(503).json({ erro: 'Configure RH_USERNAME e uma RH_PASSWORD com pelo menos 12 caracteres no servidor.' });
    const usuarioOk = igual(req.body?.usuario || '', usuario);
    const senhaOk = igual(req.body?.senha || '', senha);
    if (!usuarioOk || !senhaOk) {
      const falhas = (tentativa?.falhas || 0) + 1;
      tentativas.set(ip, { falhas, bloqueadoAte: falhas >= 10 ? Date.now() + 15 * 60 * 1000 : 0 });
      return res.status(401).json({ erro: 'Usuário ou senha inválidos.' });
    }
    tentativas.delete(ip);
    const token = crypto.randomBytes(32).toString('base64url');
    for (const [id, expira] of sessoes) if (expira <= Date.now()) sessoes.delete(id);
    sessoes.set(tokenHash(token), Date.now() + DURACAO_SESSAO);
    res.cookie('rh_forms', token, opcoesCookie(req)).json({ ok: true });
  });

  router.use('/api', (req, res, next) => {
    const id = tokenHash(cookie(req));
    if ((sessoes.get(id) || 0) <= Date.now()) return res.status(401).json({ erro: 'Entre novamente no painel RH.' });
    next();
  });
  router.use('/api/documentos', documentos.admin);
  router.post('/api/logout', (req, res) => {
    sessoes.delete(tokenHash(cookie(req)));
    res.clearCookie('rh_forms', opcoesCookie(req)).json({ ok: true });
  });
  router.get('/api/contatos', (req, res) => res.json(banco.listarContatos()));
  router.post('/api/contatos/importar', (req, res) => {
    const lista = req.body?.contatos;
    if (!Array.isArray(lista) || lista.length > 5000) return res.status(400).json({ erro: 'Envie até 5.000 contatos por importação.' });
    const contatos = [];
    const vistos = new Set();
    for (const item of lista) {
      const email = limitarTexto(item?.email, 254).toLowerCase();
      const nome = limitarTexto(item?.nome, 200) || email;
      if (!validoEmail(email)) return res.status(400).json({ erro: `E-mail inválido: ${email || '(vazio)'}` });
      if (!vistos.has(email)) { vistos.add(email); contatos.push({ email, nome }); }
    }
    banco.importarContatos(contatos);
    res.json({ ok: true, importados: contatos.length, total: banco.listarContatos().length });
  });
  router.delete('/api/contatos/:email', (req, res) => res.json({ ok: banco.excluirContato(req.params.email.toLowerCase()) }));
  router.get('/api/formularios', (req, res) => res.json(banco.listarFormularios()));
  router.post('/api/formularios', (req, res) => {
    try {
      const titulo = limitarTexto(req.body?.titulo, 150);
      const descricao = limitarTexto(req.body?.descricao, 2000);
      if (!titulo) return res.status(400).json({ erro: 'Informe o título do formulário.' });
      const formulario = banco.criarFormulario({
        id: crypto.randomUUID(), titulo, descricao, anonimo: Boolean(req.body?.anonimo),
        perguntas: validarPerguntas(req.body?.perguntas)
      });
      res.status(201).json(formulario);
    } catch (error) { res.status(400).json({ erro: error.message }); }
  });
  router.post('/api/formularios/:id/ativo', (req, res) => {
    const ok = banco.definirAtivo(req.params.id, Boolean(req.body?.ativo));
    res.status(ok ? 200 : 404).json({ ok });
  });
  router.get('/api/formularios/:id/respostas', (req, res) => {
    const formulario = banco.buscarFormulario(req.params.id);
    if (!formulario) return res.status(404).json({ erro: 'Formulário não encontrado.' });
    const respostas = banco.listarRespostas(formulario.id).map(item => ({
      ...item, ...(formulario.anonimo ? { nome: '', email: '' } : {})
    }));
    res.json({ formulario, respostas });
  });
  router.post('/api/formularios/:id/enviar', async (req, res) => {
    const formulario = banco.buscarFormulario(req.params.id);
    if (!formulario || !formulario.ativo) return res.status(404).json({ erro: 'Formulário não encontrado ou fechado.' });
    const emails = [...new Set((Array.isArray(req.body?.emails) ? req.body.emails : []).map(v => limitarTexto(v, 254).toLowerCase()))];
    if (!emails.length || emails.length > MAX_LOTE) return res.status(400).json({ erro: `Selecione de 1 a ${MAX_LOTE} destinatários por lote.` });
    const contatos = new Map(banco.listarContatos().map(c => [c.email, c]));
    if (emails.some(email => !contatos.has(email))) return res.status(400).json({ erro: 'A lista contém e-mail que não está nos contatos importados.' });
    const host = `${req.protocol}://${req.get('host')}`;
    let enviados = 0;
    const falhas = [];
    const ignorados = [];
    for (const email of emails) {
      const contato = contatos.get(email);
      if (!formulario.anonimo && banco.convitePorEmail(formulario.id, email)?.respondido_em) {
        ignorados.push(email);
        continue;
      }
      const token = crypto.randomBytes(32).toString('base64url');
      const link = `${host}/formularios/${formulario.id}/${token}`;
      try {
        await criarTransporter().sendMail({
          from: `"${process.env.REMETENTE_NOME || 'RH'}" <${process.env.SMTP_USER}>`,
          to: email,
          subject: `Formulário do RH: ${formulario.titulo}`,
          text: `${contato.nome},\n\nO RH solicita sua resposta ao formulário "${formulario.titulo}".${formulario.descricao ? `\n\n${formulario.descricao}` : ''}\n\nAcesse: ${link}`,
          html: `<p>Olá, <strong>${escaparHtml(contato.nome)}</strong>.</p><p>O RH solicita sua resposta ao formulário <strong>${escaparHtml(formulario.titulo)}</strong>.</p>${formulario.descricao ? `<p>${escaparHtml(formulario.descricao)}</p>` : ''}<p><a href="${escaparHtml(link)}">Responder formulário</a></p>`
        });
        if (formulario.anonimo) banco.salvarTokenAnonimo(tokenHash(token), formulario.id);
        else banco.salvarConvite({ tokenHash: tokenHash(token), formularioId: formulario.id, email, nome: contato.nome });
        enviados += 1;
      } catch (error) {
        console.warn('[formularios] falha ao enviar convite:', error.code || 'SMTP');
        falhas.push(email);
      }
    }
    res.json({ ok: true, enviados, falhas, ignorados });
  });
  router.post('/api/email', async (req, res) => {
    const emails = [...new Set((Array.isArray(req.body?.emails) ? req.body.emails : []).map(v => limitarTexto(v, 254).toLowerCase()))];
    const assunto = limitarTexto(req.body?.assunto, 200);
    const mensagem = String(req.body?.mensagem ?? '').trim().slice(0, 10000);
    if (!assunto || !mensagem || !emails.length || emails.length > MAX_LOTE) return res.status(400).json({ erro: `Informe assunto, mensagem e selecione de 1 a ${MAX_LOTE} destinatários por lote.` });
    const contatos = new Map(banco.listarContatos().map(c => [c.email, c]));
    if (emails.some(email => !contatos.has(email))) return res.status(400).json({ erro: 'A lista contém e-mail que não está nos contatos importados.' });
    let enviados = 0;
    const falhas = [];
    for (const email of emails) {
      const nome = contatos.get(email).nome;
      const personalizada = mensagem.replaceAll('{{nome}}', nome).replaceAll('{{email}}', email);
      try {
        await criarTransporter().sendMail({
          from: `"${process.env.REMETENTE_NOME || 'RH'}" <${process.env.SMTP_USER}>`,
          to: email, subject: assunto.replaceAll('{{nome}}', nome).replaceAll('{{email}}', email), text: personalizada
        });
        enviados += 1;
      } catch (error) {
        console.warn('[formularios] falha em e-mail em massa:', error.code || 'SMTP');
        falhas.push(email);
      }
    }
    res.json({ ok: true, enviados, falhas });
  });
  return router;
}

function criarPublico() {
  const router = express.Router();
  const limitar = criarLimitePublico();
  router.use((req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
    });
    next();
  });
  router.use(express.static(DIRETORIO_PUBLICO, { index: false, redirect: false }));
  router.use('/api', express.json({ limit: '50kb' }));
  router.use('/api', (req, res, next) => {
    if (req.method === 'GET' || req.get('X-Formularios-Publico') === '1') return next();
    res.status(403).json({ erro: 'Requisição inválida.' });
  });
  router.get('/api/:id', limitar, (req, res) => {
    const formulario = banco.buscarFormulario(req.params.id);
    if (!formulario || !formulario.ativo) return res.status(404).json({ erro: 'Formulário não encontrado ou encerrado.' });
    const token = limitarTexto(req.get('X-Formularios-Token'), 100);
    const credencial = token
      ? (formulario.anonimo ? banco.buscarTokenAnonimo(tokenHash(token)) : banco.buscarConvite(tokenHash(token)))
      : null;
    if (!credencial || credencial.formulario_id !== formulario.id || (formulario.anonimo ? credencial.usado_em : credencial.respondido_em)) {
      return res.status(404).json({ erro: 'Link inválido ou já respondido.' });
    }
    res.json({ id: formulario.id, titulo: formulario.titulo, descricao: formulario.descricao, anonimo: formulario.anonimo, perguntas: formulario.perguntas });
  });
  router.post('/api/:id/respostas', limitar, (req, res) => {
    const formulario = banco.buscarFormulario(req.params.id);
    if (!formulario || !formulario.ativo) return res.status(404).json({ erro: 'Formulário não encontrado ou encerrado.' });
    try {
      const token = limitarTexto(req.body?.token, 100);
      const credencial = token
        ? (formulario.anonimo ? banco.buscarTokenAnonimo(tokenHash(token)) : banco.buscarConvite(tokenHash(token)))
        : null;
      if (!credencial || credencial.formulario_id !== formulario.id || (formulario.anonimo ? credencial.usado_em : credencial.respondido_em)) {
        return res.status(404).json({ erro: 'Link inválido ou já respondido.' });
      }
      const respostas = validarRespostas(formulario, req.body?.respostas);
      const salvo = banco.registrarResposta({
        id: crypto.randomUUID(), formulario, respostas, tokenHash: tokenHash(token),
        email: formulario.anonimo ? '' : credencial.email, nome: formulario.anonimo ? '' : credencial.nome
      });
      if (!salvo) return res.status(409).json({ erro: 'Este formulário já foi respondido.' });
      res.status(201).json({ ok: true });
    } catch (error) { res.status(400).json({ erro: error.message }); }
  });
  router.get('/:id/:token?', (req, res) => res.sendFile(path.join(DIRETORIO_PUBLICO, 'responder.html')));
  return router;
}

function iniciarFormularios({ criarTransporter, getConfig }) {
  const documentos = iniciarDocumentos({ criarTransporter, getConfig });
  return {
    admin: criarAdmin({ criarTransporter, documentos }),
    publico: criarPublico(),
    assinaturas: documentos.publico,
    encerrar: () => { banco.fechar(); documentos.fechar(); }
  };
}

module.exports = { iniciarFormularios };
