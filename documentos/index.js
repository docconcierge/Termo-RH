const crypto = require('crypto');
const express = require('express');
const path = require('path');
const puppeteer = require('puppeteer');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const banco = require('./banco');
const contatos = require('../formularios/banco');

const MAX_PDF = 10 * 1024 * 1024;
const hash = texto => crypto.createHash('sha256').update(String(texto)).digest();
const hashToken = token => hash(token).toString('hex');
const texto = (valor, maximo) => String(valor ?? '').trim().slice(0, maximo);
const emailOk = valor => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valor);
const html = valor => String(valor).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const nomeSeguro = valor => String(valor || 'documento').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80) || 'documento';

async function criarTermoPdf(titulo, corpo) {
  const paginaHtml = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><style>
    body{font:12pt/1.65 Arial,sans-serif;color:#17213a;margin:22mm}h1{font-size:20pt;color:#0b1f4b;border-bottom:2px solid #0b1f4b;padding-bottom:10px}
    .corpo{white-space:pre-wrap;overflow-wrap:anywhere}footer{margin-top:28px;font-size:9pt;color:#555}
  </style><h1>${html(titulo)}</h1><div class="corpo">${html(corpo)}</div><footer>Documento encaminhado pela Central RH para assinatura eletrônica.</footer></html>`;
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setContent(paginaHtml, { waitUntil: 'networkidle0' });
    return Buffer.from(await page.pdf({
      format: 'A4', printBackground: true,
      margin: { top: '20mm', right: '20mm', bottom: '20mm', left: '20mm' }
    }));
  } finally { await browser.close().catch(() => {}); }
}

async function validarPdf(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 8 || bytes.length > MAX_PDF || bytes.subarray(0, 5).toString() !== '%PDF-') {
    throw new Error('Anexe um arquivo PDF válido de até 10 MB.');
  }
  const pdf = await PDFDocument.load(bytes);
  if (!pdf.getPageCount() || pdf.getPageCount() > 200) throw new Error('O PDF precisa ter de 1 a 200 páginas.');
  return pdf.getPageCount();
}

async function gerarPdfAssinado(original, assinaturaData, documento) {
  const origem = await PDFDocument.load(original);
  const saida = await PDFDocument.create();
  const paginas = await saida.copyPages(origem, origem.getPageIndices());
  paginas.forEach(pagina => saida.addPage(pagina));
  const pagina = saida.addPage([595.28, 841.89]);
  const regular = await saida.embedFont(StandardFonts.Helvetica);
  const negrito = await saida.embedFont(StandardFonts.HelveticaBold);
  const imagemBytes = Buffer.from(assinaturaData.split(',')[1], 'base64');
  const imagem = await saida.embedPng(imagemBytes);
  const titulo = texto(documento.titulo, 90);
  const nome = texto(documento.nome, 100);
  const email = texto(documento.email, 100);
  const data = new Date().toLocaleString('pt-BR', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
  const hashOriginal = crypto.createHash('sha256').update(original).digest('hex');
  pagina.drawText('REGISTRO DE ASSINATURA ELETRÔNICA', { x: 58, y: 765, size: 16, font: negrito, color: rgb(0.04, 0.12, 0.29) });
  pagina.drawText('Documento', { x: 58, y: 720, size: 10, font: negrito });
  pagina.drawText(titulo, { x: 58, y: 700, size: 12, font: regular, maxWidth: 470 });
  pagina.drawText(`Assinado por: ${nome}`, { x: 58, y: 660, size: 11, font: regular, maxWidth: 470 });
  pagina.drawText(`E-mail: ${email}`, { x: 58, y: 640, size: 11, font: regular, maxWidth: 470 });
  pagina.drawText(`Data e hora: ${data}`, { x: 58, y: 620, size: 11, font: regular, maxWidth: 470 });
  pagina.drawText('Assinatura manuscrita eletrônica:', { x: 58, y: 575, size: 11, font: negrito });
  const escala = Math.min(380 / imagem.width, 100 / imagem.height, 1);
  const dimensoes = imagem.scale(escala);
  pagina.drawImage(imagem, { x: 58, y: 455, width: dimensoes.width, height: dimensoes.height });
  pagina.drawLine({ start: { x: 58, y: 445 }, end: { x: 430, y: 445 }, thickness: 0.8, color: rgb(0.35, 0.4, 0.5) });
  pagina.drawText('O signatário confirmou que leu e concorda com o documento apresentado.', { x: 58, y: 420, size: 9, font: regular, maxWidth: 470 });
  pagina.drawText('SHA-256 do arquivo original:', { x: 58, y: 372, size: 8, font: negrito });
  pagina.drawText(hashOriginal, { x: 58, y: 357, size: 8, font: regular });
  saida.setTitle(`${titulo} - Assinado`);
  saida.setSubject(`Assinatura eletrônica por ${nome}`);
  saida.setCreator('Central RH');
  return Buffer.from(await saida.save());
}

function iniciarDocumentos({ criarTransporter, getConfig }) {
  const admin = express.Router();
  admin.post('/', async (req, res) => {
    try {
      const titulo = texto(req.body?.titulo, 150);
      const email = texto(req.body?.email, 254).toLowerCase();
      const contato = contatos.buscarContato(email);
      const tipo = req.body?.tipo;
      if (!titulo) return res.status(400).json({ erro: 'Informe o título do documento.' });
      if (!emailOk(email) || !contato) return res.status(400).json({ erro: 'Selecione um funcionário da lista importada.' });
      if (!['termo', 'contrato'].includes(tipo)) return res.status(400).json({ erro: 'Tipo de documento inválido.' });
      let pdf; let arquivoNome;
      if (tipo === 'termo') {
        const corpo = texto(req.body?.corpo, 30000);
        if (!corpo) return res.status(400).json({ erro: 'Escreva o conteúdo do termo.' });
        pdf = await criarTermoPdf(titulo, corpo);
        arquivoNome = `Termo_${nomeSeguro(titulo)}.pdf`;
      } else {
        const nomeEnviado = texto(req.body?.arquivoNome, 200);
        const base64 = String(req.body?.pdfBase64 || '').replace(/^data:application\/pdf;base64,/, '');
        if (!nomeEnviado.toLowerCase().endsWith('.pdf') || !base64 || base64.length > Math.ceil(MAX_PDF * 4 / 3) + 100) {
          return res.status(400).json({ erro: 'Selecione um arquivo PDF de até 10 MB.' });
        }
        pdf = Buffer.from(base64, 'base64');
        await validarPdf(pdf);
        arquivoNome = `${nomeSeguro(nomeEnviado.replace(/\.pdf$/i, ''))}.pdf`;
      }
      const id = crypto.randomUUID();
      const token = crypto.randomBytes(32).toString('base64url');
      banco.criar({
        id, tokenHash: hashToken(token), titulo, tipo, nome: contato.nome, email,
        arquivoNome, pdf
      });
      const link = `${req.protocol}://${req.get('host')}/assinar-documento/${id}/${token}`;
      let emailEnviado = true;
      try {
        await criarTransporter().sendMail({
          from: `"${process.env.REMETENTE_NOME || 'RH'}" <${process.env.SMTP_USER}>`,
          to: email,
          subject: `Documento para assinatura: ${titulo}`,
          text: `Olá, ${contato.nome}.\n\nO RH enviou o documento "${titulo}" para sua assinatura.\n\nAcesse: ${link}`,
          html: `<p>Olá, <strong>${html(contato.nome)}</strong>.</p><p>O RH enviou <strong>${html(titulo)}</strong> para sua assinatura.</p><p><a href="${html(link)}">Ler e assinar documento</a></p>`
        });
      } catch (error) {
        emailEnviado = false;
        console.warn('[documentos] falha ao enviar link:', error.code || 'SMTP');
      }
      res.status(201).json({ ok: true, id, emailEnviado, mensagem: emailEnviado ? 'Documento criado e enviado.' : 'Documento criado, mas o e-mail falhou. Use Reenviar link.' });
    } catch (error) {
      console.error('[documentos] falha ao criar documento:', error.code || error.name || 'ERRO');
      res.status(400).json({ erro: error.message || 'Não foi possível criar o documento.' });
    }
  });
  admin.get('/', (req, res) => res.json(banco.listar()));
  admin.post('/:id/reenviar', async (req, res) => {
    const documento = banco.buscar(req.params.id);
    if (!documento || documento.status !== 'pendente') return res.status(404).json({ erro: 'Documento pendente não encontrado.' });
    const token = crypto.randomBytes(32).toString('base64url');
    const link = `${req.protocol}://${req.get('host')}/assinar-documento/${documento.id}/${token}`;
    try {
      await criarTransporter().sendMail({
        from: `"${process.env.REMETENTE_NOME || 'RH'}" <${process.env.SMTP_USER}>`,
        to: documento.email,
        subject: `Documento para assinatura: ${documento.titulo}`,
        text: `Olá, ${documento.nome}.\n\nO RH reenviou o documento "${documento.titulo}" para sua assinatura.\n\nAcesse: ${link}`,
        html: `<p>Olá, <strong>${html(documento.nome)}</strong>.</p><p>O RH reenviou <strong>${html(documento.titulo)}</strong> para sua assinatura.</p><p><a href="${html(link)}">Ler e assinar documento</a></p>`
      });
      banco.renovarToken(documento.id, hashToken(token));
      res.json({ ok: true });
    } catch (error) {
      console.warn('[documentos] falha ao reenviar link:', error.code || 'SMTP');
      res.status(502).json({ erro: 'O e-mail não foi enviado. Verifique o SMTP e tente novamente.' });
    }
  });
  admin.get('/:id/baixar', (req, res) => {
    const documento = banco.buscar(req.params.id);
    if (!documento || documento.status !== 'assinado' || !documento.pdf_assinado) return res.status(404).json({ erro: 'Documento assinado não encontrado.' });
    res.attachment(documento.arquivo_nome.replace(/\.pdf$/i, '_assinado.pdf')).type('application/pdf').send(Buffer.from(documento.pdf_assinado));
  });

  const publico = express.Router();
  publico.use((req, res, next) => {
    res.set({
      'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
    });
    next();
  });
  publico.use('/api', express.json({ limit: '2mb' }));
  publico.use('/api', (req, res, next) => {
    if (req.method === 'GET' || req.get('X-Documento-Assinatura') === '1') return next();
    res.status(403).json({ erro: 'Requisição inválida.' });
  });
  const buscarDocumento = (id, token) => banco.buscarPorToken(id, hashToken(token || ''));
  publico.get('/api/:id', (req, res) => {
    const documento = buscarDocumento(req.params.id, req.get('X-Documento-Token'));
    if (!documento || documento.status !== 'pendente') return res.status(404).json({ erro: 'Link inválido ou documento já assinado.' });
    res.json({ titulo: documento.titulo, nome: documento.nome, tipo: documento.tipo, arquivoNome: documento.arquivo_nome });
  });
  publico.get('/api/:id/arquivo', (req, res) => {
    const documento = buscarDocumento(req.params.id, req.get('X-Documento-Token'));
    if (!documento || documento.status !== 'pendente') return res.status(404).json({ erro: 'Link inválido ou documento já assinado.' });
    res.type('application/pdf').send(Buffer.from(documento.original_pdf));
  });
  publico.post('/api/:id/assinar', async (req, res) => {
    const documento = buscarDocumento(req.params.id, req.body?.token);
    if (!documento || documento.status !== 'pendente') return res.status(404).json({ erro: 'Link inválido ou documento já assinado.' });
    if (req.body?.confirmado !== true) return res.status(400).json({ erro: 'Confirme a leitura do documento antes de assinar.' });
    const assinatura = String(req.body?.assinatura || '');
    if (assinatura.length > 1_500_000 || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(assinatura)) {
      return res.status(400).json({ erro: 'Faça sua assinatura no campo.' });
    }
    try {
      const imagem = Buffer.from(assinatura.split(',')[1], 'base64');
      const pdfAssinado = await gerarPdfAssinado(Buffer.from(documento.original_pdf), assinatura, documento);
      if (!banco.finalizar({ id: documento.id, tokenHash: hashToken(req.body.token), pdfAssinado, assinaturaPng: imagem })) {
        return res.status(409).json({ erro: 'O documento já foi assinado.' });
      }
      const emailRH = getConfig('email_rh', process.env.EMAIL_RH || '');
      const opcoes = {
        from: `"${process.env.REMETENTE_NOME || 'RH'}" <${process.env.SMTP_USER}>`,
        to: emailRH || documento.email,
        subject: `Documento assinado: ${documento.titulo}`,
        text: `O documento "${documento.titulo}" foi assinado por ${documento.nome}. A cópia assinada segue anexa.`,
        attachments: [{ filename: documento.arquivo_nome.replace(/\.pdf$/i, '_assinado.pdf'), content: pdfAssinado, contentType: 'application/pdf' }]
      };
      if (emailRH) opcoes.cc = documento.email;
      let emailEnviado = true;
      try { await criarTransporter().sendMail(opcoes); }
      catch (error) { emailEnviado = false; console.warn('[documentos] falha ao enviar cópia assinada:', error.code || 'SMTP'); }
      res.json({ ok: true, emailEnviado });
    } catch (error) {
      console.error('[documentos] falha ao assinar:', error.code || error.name || 'ERRO');
      res.status(400).json({ erro: 'Não foi possível gerar o PDF assinado. Avise o RH.' });
    }
  });
  publico.get('/:id/:token', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'documento-assinar.html')));
  return { admin, publico, fechar: banco.fechar };
}

module.exports = { iniciarDocumentos };
