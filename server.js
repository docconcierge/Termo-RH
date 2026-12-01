// Ponto de entrada HTTP: coordena o fluxo RH -> TI -> colaborador,
// integra os serviços externos e delega a persistência ao módulo db.js.
require('dotenv').config();
const express = require('express');
const puppeteer = require('puppeteer');
const nodemailer = require('nodemailer');
const ejs = require('ejs');
const path = require('path');
const crypto = require('crypto');
const {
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
  removerPendente,
  setConfig
} = require('./db');
const DISC_DATA = require('./public/disc-data');
const { iniciarCanal, trustProxy } = require('./canal');
const { iniciarFormularios } = require('./formularios');

const app = express();
const PORT = process.env.PORT || 3000;
// Dias ate o link de assinatura expirar
const EXPIRACAO_DIAS = 7;

app.set('trust proxy', trustProxy());
// Antes do parser global: o painel usa limite de corpo e cabeçalhos próprios.
const canal = iniciarCanal({ criarTransporter });
app.use('/rh/canal', canal.painel);
const formularios = iniciarFormularios({ criarTransporter, getConfig });
app.use('/rh/formularios', formularios.admin);
app.use('/formularios', formularios.publico);
app.use('/assinar-documento', formularios.assinaturas);

app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public'), { index: false }));

app.get('/', (req, res) => res.redirect('/login'));

app.get('/login', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

// ============================================================
// ETAPA 1 - RH
// POST /enviar-para-ti
// Salva os dados iniciais do colaborador e envia o link para o TI.
// ============================================================
app.post('/enviar-para-ti', async (req, res) => {
  try {
    const colaborador = normalizarColaborador(req.body?.colaborador);

    if (!colaborador.nome || !colaborador.cargo || !colaborador.cpf) {
      return res.status(400).json({ erro: 'Preencha todos os campos obrigatorios (*).' });
    }

    const id = crypto.randomUUID();
    criarPendente({ id, colaborador, criadoEm: new Date().toISOString() });

    const host = `${req.protocol}://${req.get('host')}`;
    const link = `${host}/ti/${id}`;

    if (process.env.EMAIL_TI) {
      enviarEmailTI(colaborador, link).catch(err =>
        console.warn('Aviso: falha ao enviar e-mail para o TI:', err.message)
      );
    }

    res.json({ sucesso: true, link, nomeColaborador: colaborador.nome });
  } catch (error) {
    console.error('Erro em /enviar-para-ti:', error.message);
    res.status(500).json({ erro: error.message });
  }
});

// ============================================================
// GET /api/pendente/:id
// Retorna dados do colaborador para a pagina do TI.
// ============================================================
app.get('/api/pendente/:id', (req, res) => {
  const item = buscarPendente(req.params.id);
  if (!item) return res.status(404).json({ erro: 'Solicitacao nao encontrada ou ja processada.' });
  res.json({ colaborador: item.colaborador });
});

// ============================================================
// ETAPA 2 - TI
// POST /gerar-termos/:id
// TI preenche o e-mail e os equipamentos, cria a conta no Zoho
// (opcional) e gera o PDF rascunho para envio.
// ============================================================
app.post('/gerar-termos/:id', async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim();
    const equipamentos = Array.isArray(req.body?.equipamentos)
      ? req.body.equipamentos.map(normalizarEquipamento).filter(eq => eq.descricao)
      : [];
    const id = req.params.id;

    const item = buscarPendente(id);

    if (!item) return res.status(404).json({ erro: 'Solicitacao nao encontrada ou ja processada.' });
    if (!email) {
      return res.status(400).json({ erro: 'Informe o e-mail do colaborador.' });
    }
    if (equipamentos.length === 0) {
      return res.status(400).json({ erro: 'Informe pelo menos um equipamento.' });
    }

    const colaborador = normalizarColaborador({ ...item.colaborador, email });

    if (zohoAutoCriacaoAtiva()) {
      await criarContaZoho(colaborador);
    }

    const empresa = dadosEmpresa();

    const pdfSemAssinatura = await gerarPDF({ colaborador, equipamentos, empresa, assinatura: null });

    const signingId = crypto.randomUUID();
    criarAssinatura({
      id: signingId,
      colaborador,
      equipamentos,
      criadoEm: new Date().toISOString()
    });

    removerPendente(id);

    const host = `${req.protocol}://${req.get('host')}`;
    const linkAssinatura = `${host}/assinar/${signingId}`;
    const nomeArquivo = `Rascunho_${nomeArquivoSeguro(colaborador.nome)}.pdf`;

    res.json({
      sucesso: true,
      mensagem: `Link de assinatura enviado para ${colaborador.email}. Aguardando assinatura do colaborador.`,
      pdf: pdfSemAssinatura.toString('base64'),
      nomeArquivo,
      linkAssinatura
    });

    enviarEmailAssinatura(colaborador, linkAssinatura).catch(err =>
      console.warn('Aviso: falha ao enviar e-mail de assinatura:', err.message)
    );
  } catch (error) {
    console.error('Erro em /gerar-termos:', error.message);
    res.status(500).json({ erro: error.message });
  }
});

// ============================================================
// GET /api/assinatura/:id/documento
// Retorna o HTML do documento para exibir na pagina de assinatura.
// ============================================================
app.get('/api/assinatura/:id/documento', async (req, res) => {
  try {
    const item = obterAssinaturaValida(req.params.id);

    const html = await ejs.renderFile(
      path.join(__dirname, 'templates', 'termos.ejs'),
      {
        colaborador: item.colaborador,
        equipamentos: item.equipamentos,
        empresa: dadosEmpresa(),
        dataAtual: dataDoDocumento(item.colaborador),
        assinatura: null
      }
    );

    res.send(html);
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).send(error.message || 'Erro ao carregar o documento.');
  }
});

// ============================================================
// GET /api/assinatura/:id
// Retorna os dados para a pagina de assinatura do colaborador.
// ============================================================
app.get('/api/assinatura/:id', (req, res) => {
  try {
    const item = obterAssinaturaValida(req.params.id);

    res.json({
      colaborador: item.colaborador,
      equipamentos: item.equipamentos
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({ erro: error.message });
  }
});

// ============================================================
// ETAPA 3 - COLABORADOR
// POST /confirmar-assinatura/:id
// Recebe a assinatura desenhada, gera o PDF assinado e envia
// para o RH com copia ao colaborador.
// ============================================================
app.post('/confirmar-assinatura/:id', async (req, res) => {
  try {
    const assinaturaImagem = req.body?.assinaturaImagem;
    const id = req.params.id;

    if (!assinaturaImagem) {
      return res.status(400).json({ erro: 'Nenhuma assinatura recebida.' });
    }

    const item = obterAssinaturaValida(id);
    const { colaborador, equipamentos } = item;
    const empresa = dadosEmpresa();

    const pdfAssinado = await gerarPDF({
      colaborador,
      equipamentos,
      empresa,
      assinatura: assinaturaImagem
    });

    const nomeArquivo = `Termo_Assinado_${nomeArquivoSeguro(colaborador.nome)}.pdf`;

    await enviarEmailAssinado(colaborador, pdfAssinado, nomeArquivo);

    const concluido = concluirAssinatura({
      id,
      colaborador,
      equipamentos,
      concluidoEm: new Date().toISOString()
    });

    if (!concluido) {
      return res.status(409).json({ erro: 'Este documento ja foi processado em outra solicitacao.' });
    }

    res.json({ sucesso: true, mensagem: 'Documento assinado com sucesso!' });
  } catch (error) {
    const status = error.statusCode || 500;
    console.error('Erro em /confirmar-assinatura:', error.message);
    res.status(status).json({ erro: error.message });
  }
});

// ============================================================
// AVALIACAO SEMESTRAL
// POST /criar-avaliacao
// RH preenche a avaliacao completa e envia o link de revisao e
// assinatura para o colaborador.
// ============================================================
app.post('/criar-avaliacao', async (req, res) => {
  try {
    const colaborador = normalizarColaborador(req.body?.colaborador);
    const periodo = String(req.body?.periodo || '').trim();
    const avaliadoPor = String(req.body?.avaliadoPor || '').trim();
    const criterios = Array.isArray(req.body?.criterios)
      ? req.body.criterios.map(normalizarCriterioAvaliacao).filter(c => c.nome && c.nota > 0)
      : [];
    const pontosFortes = String(req.body?.pontosFortes || '').trim();
    const pontosMelhoria = String(req.body?.pontosMelhoria || '').trim();
    const observacoes = String(req.body?.observacoes || '').trim();

    if (!colaborador.nome || !colaborador.cargo || !colaborador.email) {
      return res.status(400).json({ erro: 'Preencha nome, cargo e e-mail do colaborador.' });
    }
    if (!periodo) {
      return res.status(400).json({ erro: 'Informe o periodo da avaliacao.' });
    }
    if (!avaliadoPor) {
      return res.status(400).json({ erro: 'Informe quem esta realizando a avaliacao.' });
    }
    if (criterios.length === 0) {
      return res.status(400).json({ erro: 'Adicione pelo menos um criterio avaliado com nota.' });
    }

    const id = crypto.randomUUID();
    criarAvaliacao({
      id,
      colaborador,
      periodo,
      avaliadoPor,
      criterios,
      pontosFortes,
      pontosMelhoria,
      observacoes,
      criadoEm: new Date().toISOString()
    });

    const host = `${req.protocol}://${req.get('host')}`;
    const link = `${host}/avaliar/${id}`;

    res.json({ sucesso: true, link, nomeColaborador: colaborador.nome });

    enviarEmailAvaliacao(colaborador, link).catch(err =>
      console.warn('Aviso: falha ao enviar e-mail de avaliacao:', err.message)
    );
  } catch (error) {
    console.error('Erro em /criar-avaliacao:', error.message);
    res.status(500).json({ erro: error.message });
  }
});

// ============================================================
// GET /api/avaliacao/:id
// Retorna os dados para a pagina de assinatura da avaliacao.
// ============================================================
app.get('/api/avaliacao/:id', (req, res) => {
  try {
    const item = obterAvaliacaoValida(req.params.id);

    res.json({
      colaborador: item.colaborador,
      periodo: item.periodo,
      avaliadoPor: item.avaliadoPor,
      criterios: item.criterios
    });
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).json({ erro: error.message });
  }
});

// ============================================================
// GET /api/avaliacao/:id/documento
// Retorna o HTML do documento de avaliacao para exibir na pagina
// de assinatura.
// ============================================================
app.get('/api/avaliacao/:id/documento', async (req, res) => {
  try {
    const item = obterAvaliacaoValida(req.params.id);

    const html = await ejs.renderFile(
      path.join(__dirname, 'templates', 'avaliacao.ejs'),
      {
        colaborador: item.colaborador,
        periodo: item.periodo,
        avaliadoPor: item.avaliadoPor,
        criterios: item.criterios,
        pontosFortes: item.pontosFortes,
        pontosMelhoria: item.pontosMelhoria,
        observacoes: item.observacoes,
        empresa: dadosEmpresa(),
        dataAtual: dataDoDocumento(item.colaborador),
        assinatura: null
      }
    );

    res.send(html);
  } catch (error) {
    const status = error.statusCode || 500;
    res.status(status).send(error.message || 'Erro ao carregar o documento.');
  }
});

// ============================================================
// POST /confirmar-avaliacao/:id
// Recebe a assinatura do colaborador, gera o PDF final e envia
// para o RH com copia ao colaborador.
// ============================================================
app.post('/confirmar-avaliacao/:id', async (req, res) => {
  try {
    const assinaturaImagem = req.body?.assinaturaImagem;
    const id = req.params.id;

    if (!assinaturaImagem) {
      return res.status(400).json({ erro: 'Nenhuma assinatura recebida.' });
    }

    const item = obterAvaliacaoValida(id);
    const { colaborador, periodo, avaliadoPor, criterios, pontosFortes, pontosMelhoria, observacoes } = item;
    const empresa = dadosEmpresa();

    const pdfAssinado = await gerarPDFAvaliacao({
      colaborador,
      periodo,
      avaliadoPor,
      criterios,
      pontosFortes,
      pontosMelhoria,
      observacoes,
      empresa,
      assinatura: assinaturaImagem
    });

    const nomeArquivo = `Avaliacao_${nomeArquivoSeguro(colaborador.nome)}.pdf`;

    await enviarEmailAvaliacaoAssinada(colaborador, pdfAssinado, nomeArquivo);

    const concluido = concluirAvaliacao({
      id,
      colaborador,
      periodo,
      avaliadoPor,
      criterios,
      pontosFortes,
      pontosMelhoria,
      observacoes,
      concluidoEm: new Date().toISOString()
    });

    if (!concluido) {
      return res.status(409).json({ erro: 'Esta avaliacao ja foi processada em outra solicitacao.' });
    }

    res.json({
      sucesso: true,
      mensagem: 'Avaliacao assinada com sucesso!',
      pdf: pdfAssinado.toString('base64'),
      nomeArquivo
    });
  } catch (error) {
    const status = error.statusCode || 500;
    console.error('Erro em /confirmar-avaliacao:', error.message);
    res.status(status).json({ erro: error.message });
  }
});

// ============================================================
// Listagens
// ============================================================
app.get('/api/pendentes-lista', (req, res) => {
  res.json(listarPendentes());
});

app.get('/api/assinaturas-lista', (req, res) => {
  res.json(listarAssinaturas());
});

app.get('/api/concluidos-lista', (req, res) => {
  res.json(listarConcluidos());
});

// Exclui um termo (ex.: criado so para teste) em qualquer etapa do fluxo.
app.delete('/api/termos/:id', (req, res) => {
  try {
    const etapa = excluirTermo(req.params.id);
    if (!etapa) return res.status(404).json({ erro: 'Termo nao encontrado.' });
    res.json({ ok: true, etapa });
  } catch (error) {
    console.error('Erro em DELETE /api/termos:', error.message);
    res.status(500).json({ erro: 'Erro ao excluir o termo.' });
  }
});

app.get('/api/avaliacoes-lista', (req, res) => {
  res.json(listarAvaliacoes());
});

app.get('/api/avaliacoes-concluidas-lista', (req, res) => {
  res.json(listarAvaliacoesConcluidas());
});

app.get('/api/config/emails', (req, res) => {
  res.json({
    email_rh: getConfig('email_rh', process.env.EMAIL_RH || ''),
    email_ti: getConfig('email_ti', process.env.EMAIL_TI || '')
  });
});

app.post('/api/config/email-rh', (req, res) => {
  const email = String(req.body?.email || '').trim();
  if (!email || !email.includes('@')) {
    return res.status(400).json({ erro: 'E-mail invalido.' });
  }
  setConfig('email_rh', email);
  res.json({ sucesso: true, email });
});

app.post('/api/config/email-ti', (req, res) => {
  const email = String(req.body?.email || '').trim();
  if (!email || !email.includes('@')) {
    return res.status(400).json({ erro: 'E-mail invalido.' });
  }
  setConfig('email_ti', email);
  res.json({ sucesso: true, email });
});

// ============================================================
// MAPEAMENTO COMPORTAMENTAL DISC
// ============================================================
app.post('/api/disc', (req, res) => {
  const colaborador = normalizarColaborador(req.body?.colaborador);
  if (!colaborador.nome || !colaborador.cargo || !colaborador.email) {
    return res.status(400).json({ erro: 'Preencha nome, cargo e e-mail do colaborador.' });
  }
  const id = crypto.randomUUID();
  criarDisc({ id, colaborador, criadoEm: new Date().toISOString() });
  const link = `${req.protocol}://${req.get('host')}/disc/${id}`;
  res.json({ sucesso: true, link, nomeColaborador: colaborador.nome });
  enviarEmailDisc(colaborador, link).catch(err =>
    console.warn('Aviso: falha ao enviar e-mail do DISC:', err.message)
  );
});

app.get('/api/disc', (req, res) => res.json(listarDisc()));

app.get('/api/disc/:id', (req, res) => {
  const item = buscarDisc(req.params.id);
  if (!item) return res.status(404).json({ erro: 'Questionário DISC não encontrado.' });
  res.json({
    colaborador: item.colaborador,
    respondidoEm: item.respondidoEm,
    resultado: item.resultado,
    grupos: item.respondidoEm ? undefined : DISC_DATA.grupos.map(g => g.map(({ id, texto }) => ({ id, texto }))),
    perfis: item.respondidoEm ? DISC_DATA.perfis : undefined
  });
});

app.post('/api/disc/:id/respostas', (req, res) => {
  const item = buscarDisc(req.params.id);
  if (!item) return res.status(404).json({ erro: 'Questionário DISC não encontrado.' });
  if (item.respondidoEm) return res.status(409).json({ erro: 'Este questionário já foi respondido.' });
  const respostas = req.body?.respostas;
  if (!Array.isArray(respostas) || respostas.length !== DISC_DATA.grupos.length) {
    return res.status(400).json({ erro: 'Responda todos os blocos do questionário.' });
  }
  const totais = { D: 0, I: 0, S: 0, C: 0 };
  for (let gi = 0; gi < DISC_DATA.grupos.length; gi++) {
    const notas = respostas[gi];
    if (!Array.isArray(notas) || notas.length !== 4 || [...notas].sort().join(',') !== '0,1,2,3') {
      return res.status(400).json({ erro: `No bloco ${gi + 1}, use cada nota de 0 a 3 uma única vez.` });
    }
    DISC_DATA.grupos[gi].forEach((frase, ii) => { totais[frase.fator] += Number(notas[ii]); });
  }
  const maximo = DISC_DATA.grupos.length * 3;
  const percentuais = Object.fromEntries(Object.entries(totais).map(([f, v]) => [f, Math.round(v * 100 / maximo)]));
  const ordem = Object.keys(percentuais).sort((a, b) => percentuais[b] - percentuais[a]);
  const resultado = { totais, percentuais, perfilPrincipal: ordem[0], perfilSecundario: ordem[1] };
  const concluido = concluirDisc({ id: item.id, respostas, resultado, respondidoEm: new Date().toISOString() });
  if (!concluido) return res.status(409).json({ erro: 'Este questionário já foi respondido.' });
  res.json({ sucesso: true, resultado, perfis: DISC_DATA.perfis });
});

app.get('/rh', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get('/index.html', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get('/ti', (req, res) => res.sendFile(path.join(__dirname, 'public', 'ti-painel.html')));
app.get('/ti-painel.html', (req, res) => res.sendFile(path.join(__dirname, 'public', 'ti-painel.html')));
app.get('/ti/:id', (req, res) => res.sendFile(path.join(__dirname, 'public', 'ti.html')));
app.get('/ti.html', (req, res) => res.sendFile(path.join(__dirname, 'public', 'ti.html')));
app.get('/assinar/:id', (req, res) => res.sendFile(path.join(__dirname, 'public', 'assinar.html')));
app.get('/avaliar/:id', (req, res) => res.sendFile(path.join(__dirname, 'public', 'avaliar.html')));
app.get('/disc/:id', (req, res) => res.sendFile(path.join(__dirname, 'public', 'disc.html')));

// ============================================================
// GET /preview - abre o template no navegador com dados ficticios
// ============================================================
app.get('/preview', async (req, res) => {
  try {
    const colaborador = {
      nome: 'Joao da Silva',
      cargo: 'Auxiliar Administrativo',
      cpf: '123.456.789-00',
      email: 'joao@email.com',
      telefone: '(11) 99999-9999'
    };
    const equipamentos = [
      { descricao: 'Notebook Dell e fonte', patrimonio: '001', marca: 'Dell', modelo: 'Inspiron 15', condicao: 'Novo', observacao: '' },
      { descricao: 'Celular Samsung Galaxy A02 e carregador', patrimonio: '002', marca: 'Samsung', modelo: 'Galaxy A02', condicao: 'Novo', observacao: 'Entregue em 18/05/2026' }
    ];
    const html = await ejs.renderFile(
      path.join(__dirname, 'templates', 'termos.ejs'),
      { colaborador, equipamentos, empresa: dadosEmpresa(), dataAtual: dataDoDocumento(colaborador), assinatura: null }
    );
    res.send(html);
  } catch (error) {
    res.status(500).send(error.message);
  }
});

// ============================================================
// Funcoes - geracao de PDF
// ============================================================
async function gerarPDF({ colaborador, equipamentos, empresa, assinatura }) {
  const html = await ejs.renderFile(
    path.join(__dirname, 'templates', 'termos.ejs'),
    { colaborador, equipamentos, empresa, dataAtual: dataDoDocumento(colaborador), assinatura }
  );

  let browser;

  try {
    browser = await puppeteer.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox']
    });
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'networkidle0' });
    const pdf = await page.pdf({
      format: 'A4',
      printBackground: true,
      margin: { top: '20mm', bottom: '20mm', left: '20mm', right: '20mm' }
    });
    return Buffer.from(pdf);
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}

async function gerarPDFAvaliacao({ colaborador, periodo, avaliadoPor, criterios, pontosFortes, pontosMelhoria, observacoes, empresa, assinatura }) {
  const html = await ejs.renderFile(
    path.join(__dirname, 'templates', 'avaliacao.ejs'),
    {
      colaborador,
      periodo,
      avaliadoPor,
      criterios,
      pontosFortes,
      pontosMelhoria,
      observacoes,
      empresa,
      dataAtual: dataDoDocumento(colaborador),
      assinatura
    }
  );

  let browser;

  try {
    browser = await puppeteer.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox']
    });
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'networkidle0' });
    const pdf = await page.pdf({
      format: 'A4',
      printBackground: true,
      margin: { top: '20mm', bottom: '20mm', left: '20mm', right: '20mm' }
    });
    return Buffer.from(pdf);
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}

// ============================================================
// Funcoes - e-mails
// ============================================================
function criarTransporter() {
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
  });
}


async function criarContaZoho(colaborador) {
  validarConfiguracaoZoho();

  const accessToken = await obterZohoAccessToken();
  const body = montarPayloadZoho(colaborador);
  const response = await fetch(`${zohoMailApiBase()}/api/organization/${process.env.ZOHO_ORG_ID}/accounts`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Zoho-oauthtoken ${accessToken}`
    },
    body: JSON.stringify(body)
  });

  const data = await lerRespostaJson(response);

  if (!response.ok) {
    throw montarErroZoho(data, response.status);
  }

  return data;
}

async function obterZohoAccessToken() {
  const tokenUrl = new URL('/oauth/v2/token', zohoAccountsBase());
  tokenUrl.searchParams.set('grant_type', 'refresh_token');
  tokenUrl.searchParams.set('client_id', process.env.ZOHO_CLIENT_ID);
  tokenUrl.searchParams.set('client_secret', process.env.ZOHO_CLIENT_SECRET);
  tokenUrl.searchParams.set('refresh_token', process.env.ZOHO_REFRESH_TOKEN);

  const response = await fetch(tokenUrl, { method: 'POST' });
  const data = await lerRespostaJson(response);

  if (!response.ok || !data.access_token) {
    const error = new Error('Falha ao autenticar na API do Zoho.');
    error.statusCode = 502;
    error.detalhes = data;
    throw error;
  }

  return data.access_token;
}

function montarPayloadZoho(colaborador) {
  const { firstName, lastName } = dividirNome(colaborador.nome);

  return {
    primaryEmailAddress: colaborador.email,
    password: process.env.ZOHO_USER_DEFAULT_PASSWORD,
    firstName,
    lastName,
    displayName: colaborador.nome,
    role: process.env.ZOHO_USER_ROLE || 'member',
    country: process.env.ZOHO_USER_COUNTRY || 'br',
    language: process.env.ZOHO_USER_LANGUAGE || 'pt',
    timeZone: process.env.ZOHO_USER_TIMEZONE || 'America/Sao_Paulo',
    oneTimePassword: process.env.ZOHO_USER_ONE_TIME_PASSWORD !== 'false',
    employeeId: somenteDigitos(colaborador.cpf),
    designation: colaborador.cargo,
    mobileNumber: colaborador.telefone || undefined
  };
}

function validarConfiguracaoZoho() {
  const obrigatorios = [
    'ZOHO_ORG_ID',
    'ZOHO_CLIENT_ID',
    'ZOHO_CLIENT_SECRET',
    'ZOHO_REFRESH_TOKEN',
    'ZOHO_USER_DEFAULT_PASSWORD'
  ];
  const faltando = obrigatorios.filter((chave) => !process.env[chave]);

  if (faltando.length > 0) {
    const error = new Error(`Configuracao do Zoho incompleta: ${faltando.join(', ')}`);
    error.statusCode = 500;
    throw error;
  }
}

function zohoAutoCriacaoAtiva() {
  return process.env.ZOHO_AUTO_CREATE_USER === 'true';
}

function zohoAccountsBase() {
  return (process.env.ZOHO_ACCOUNTS_URL || 'https://accounts.zoho.com').replace(/\/$/, '');
}

function zohoMailApiBase() {
  return (process.env.ZOHO_MAIL_API_URL || 'https://mail.zoho.com').replace(/\/$/, '');
}

function dividirNome(nomeCompleto) {
  const partes = String(nomeCompleto || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (partes.length === 0) {
    return { firstName: 'Usuario', lastName: 'Empresa' };
  }

  if (partes.length === 1) {
    return { firstName: partes[0], lastName: 'Empresa' };
  }

  return {
    firstName: partes[0],
    lastName: partes.slice(1).join(' ')
  };
}

function somenteDigitos(valor) {
  return String(valor || '').replace(/\D+/g, '');
}

async function lerRespostaJson(response) {
  const text = await response.text();

  if (!text) {
    return {};
  }

  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

function montarErroZoho(data, status) {
  const descricao = data?.status?.description || data?.message || data?.error_description || 'Erro ao criar a conta no Zoho.';
  const codigo = String(data?.status?.code || data?.code || '').toLowerCase();
  const mensagemNormalizada = `${descricao} ${codigo}`.toLowerCase();
  const jaExiste = mensagemNormalizada.includes('exist') || mensagemNormalizada.includes('duplicate') || codigo === 'user_already_exists';

  const error = new Error(jaExiste
    ? 'O e-mail informado ja existe no Zoho Mail.'
    : `Falha ao criar a conta no Zoho Mail: ${descricao}`);

  error.statusCode = jaExiste ? 409 : (status >= 400 && status < 500 ? 400 : 502);
  error.detalhes = data;
  return error;
}

async function enviarEmailTI(colaborador, link) {
  const emailTI = getConfig('email_ti', process.env.EMAIL_TI || '');
  await criarTransporter().sendMail({
    from: `"${process.env.REMETENTE_NOME || 'RH'}" <${process.env.SMTP_USER}>`,
    to: emailTI,
    subject: `[TI] Novo colaborador - ${colaborador.nome}`,
    html: `
      <p>O RH cadastrou um novo colaborador. Acesse o link para preencher os equipamentos.</p>
      <p><strong>Colaborador:</strong> ${colaborador.nome} - ${colaborador.cargo}</p><br>
      <a href="${link}" style="background:#1a237e;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:bold;">
        Preencher Equipamentos
      </a><br><br>
      <small>Link: ${link}</small>
    `
  });
}

async function enviarEmailAssinatura(colaborador, link) {
  await criarTransporter().sendMail({
    from: `"${process.env.REMETENTE_NOME || 'RH'}" <${process.env.SMTP_USER}>`,
    to: colaborador.email,
    subject: 'Termo de Responsabilidade de Equipamentos - Assinatura Necessaria',
    html: `
      <p>Ola, <strong>${colaborador.nome}</strong>.</p>
      <p>Seu <strong>Termo de Responsabilidade de Equipamentos</strong> esta pronto para assinatura.</p>
      <p>Clique no botao abaixo, leia o documento e assine digitalmente.</p><br>
      <a href="${link}" style="background:#1a237e;color:#fff;padding:14px 28px;border-radius:6px;text-decoration:none;font-weight:bold;font-size:15px;">
        Assinar Documento
      </a><br><br>
      <small>Link valido por ${EXPIRACAO_DIAS} dias. Link: ${link}</small>
    `
  });
}

async function enviarEmailAvaliacao(colaborador, link) {
  await criarTransporter().sendMail({
    from: `"${process.env.REMETENTE_NOME || 'RH'}" <${process.env.SMTP_USER}>`,
    to: colaborador.email,
    subject: 'Avaliacao Semestral de Desempenho - Assinatura Necessaria',
    html: `
      <p>Ola, <strong>${colaborador.nome}</strong>.</p>
      <p>Sua <strong>Avaliacao Semestral de Desempenho</strong> esta disponivel para leitura e assinatura.</p>
      <p>Clique no botao abaixo, leia o documento e assine digitalmente.</p><br>
      <a href="${link}" style="background:#1a237e;color:#fff;padding:14px 28px;border-radius:6px;text-decoration:none;font-weight:bold;font-size:15px;">
        Ver e Assinar Avaliacao
      </a><br><br>
      <small>Link valido por ${EXPIRACAO_DIAS} dias. Link: ${link}</small>
    `
  });
}

async function enviarEmailDisc(colaborador, link) {
  await criarTransporter().sendMail({
    from: `"${process.env.REMETENTE_NOME || 'RH'}" <${process.env.SMTP_USER}>`,
    to: colaborador.email,
    subject: 'Mapeamento Comportamental DISC',
    html: `<p>Olá, <strong>${colaborador.nome}</strong>.</p><p>O RH disponibilizou seu questionário de perfil comportamental DISC.</p><p><a href="${link}" style="background:#1a237e;color:#fff;padding:14px 28px;border-radius:6px;text-decoration:none;font-weight:bold">Preencher questionário</a></p><small>Link: ${link}</small>`
  });
}

async function enviarEmailAvaliacaoAssinada(colaborador, pdfBuffer, nomeArquivo) {
  const emailRH = getConfig('email_rh', process.env.EMAIL_RH || '');
  await criarTransporter().sendMail({
    from: `"${process.env.REMETENTE_NOME || 'RH'}" <${process.env.SMTP_USER}>`,
    to: emailRH,
    cc: colaborador.email,
    subject: `Avaliacao Semestral Assinada - ${colaborador.nome}`,
    html: `
      <p><strong>${colaborador.nome}</strong> assinou a Avaliacao Semestral de Desempenho.</p>
      <p>O documento assinado segue em anexo.</p>
    `,
    attachments: [{ filename: nomeArquivo, content: pdfBuffer, contentType: 'application/pdf' }]
  });
}

async function enviarEmailAssinado(colaborador, pdfBuffer, nomeArquivo) {
  const emailRH = getConfig('email_rh', process.env.EMAIL_RH || '');
  await criarTransporter().sendMail({
    from: `"${process.env.REMETENTE_NOME || 'RH'}" <${process.env.SMTP_USER}>`,
    to: emailRH,
    cc: colaborador.email,
    subject: `Termo Assinado - ${colaborador.nome}`,
    html: `
      <p><strong>${colaborador.nome}</strong> assinou o Termo de Responsabilidade de Equipamentos.</p>
      <p>O documento assinado segue em anexo.</p>
    `,
    attachments: [{ filename: nomeArquivo, content: pdfBuffer, contentType: 'application/pdf' }]
  });
}

// ============================================================
// Funcoes - utilitarios
// ============================================================
function dadosEmpresa() {
  return {
    nome: process.env.EMPRESA_NOME || 'Doc Concierge Servicos Contabeis Ltda',
    cnpj: process.env.EMPRESA_CNPJ || '00.000.000/0001-00'
  };
}

function formatarData(data) {
  const meses = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho',
    'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  return `${data.getDate()} de ${meses[data.getMonth()]} de ${data.getFullYear()}`;
}

function dataDoDocumento(colaborador) {
  const raw = colaborador?.dataDocumento;
  if (raw) {
    const [y, m, d] = raw.split('-').map(Number);
    return formatarData(new Date(y, m - 1, d));
  }
  return formatarData(new Date());
}

function obterAssinaturaValida(id) {
  const item = buscarAssinatura(id);

  if (!item) {
    const erro = new Error('Este link de assinatura nao existe ou ja foi utilizado.');
    erro.statusCode = 404;
    throw erro;
  }

  const dias = (Date.now() - new Date(item.criadoEm).getTime()) / (1000 * 60 * 60 * 24);
  if (dias > EXPIRACAO_DIAS) {
    const erro = new Error(`Este link expirou. Links de assinatura sao validos por ${EXPIRACAO_DIAS} dias.`);
    erro.statusCode = 410;
    throw erro;
  }

  return item;
}

function obterAvaliacaoValida(id) {
  const item = buscarAvaliacao(id);

  if (!item) {
    const erro = new Error('Este link de avaliacao nao existe ou ja foi utilizado.');
    erro.statusCode = 404;
    throw erro;
  }

  const dias = (Date.now() - new Date(item.criadoEm).getTime()) / (1000 * 60 * 60 * 24);
  if (dias > EXPIRACAO_DIAS) {
    const erro = new Error(`Este link expirou. Links de avaliacao sao validos por ${EXPIRACAO_DIAS} dias.`);
    erro.statusCode = 410;
    throw erro;
  }

  return item;
}

function nomeArquivoSeguro(nome) {
  return String(nome || 'documento')
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '_');
}

const servidor = app.listen(PORT, () => {
  console.log(`\nServidor rodando em http://localhost:${PORT}\n`);
});
canal.escutar();

function encerrar(sinal) {
  console.log(`\n[${sinal}] Encerrando servidor...`);
  servidor.close(() => {
    fecharBanco();
    canal.encerrar();
    formularios.encerrar();
    console.log('Servidor encerrado.\n');
    process.exit(0);
  });

  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGTERM', () => encerrar('SIGTERM'));
process.on('SIGINT', () => encerrar('SIGINT'));
