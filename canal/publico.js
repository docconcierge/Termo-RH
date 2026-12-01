// Aplicação pública (link externo). Roda em porta própria e contém somente estas
// rotas: é a única parte do sistema que pode ser publicada na internet.
const path = require('path');
const express = require('express');
const { TIPOS, TIPO_SUGESTAO, IMPACTOS, STATUS, MAX_BYTES_ANEXO } = require('./opcoes');
const { ErroCanal, texto, validarRelato, validarAnexo } = require('./validacao');
const { criarLimite, cabecalhos, exigirOrigemPropria, tratarErro } = require('./seguranca');

const HORA = 60 * 60 * 1000;

function criarAppPublico({ banco, notificacoes, trustProxy = false }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', trustProxy);
  app.use(cabecalhos);

  app.get('/health', (req, res) => res.json({ ok: true }));
  app.get('/logo.png', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'logo.png')));
  app.use(express.static(path.join(__dirname, 'publico')));

  // Limites folgados porque o escritório inteiro costuma sair por um único IP.
  const limiteRelato = criarLimite({ maximo: 20, janelaMs: HORA });
  const limiteMensagem = criarLimite({ maximo: 30, janelaMs: HORA });
  const limiteAnexo = criarLimite({ maximo: 60, janelaMs: HORA });
  const limiteConsulta = criarLimite({ maximo: 60, janelaMs: HORA / 4 });
  const json = express.json({ limit: '50kb' });

  function exigirRelator(protocolo, chave) {
    const relato = banco.autenticarRelator(protocolo, chave);
    if (!relato) throw new ErroCanal('Protocolo ou chave inválidos.', 404);
    return relato;
  }

  function exigirAberto(relato) {
    if (banco.encerrado(relato)) throw new ErroCanal('Este relato já foi encerrado.', 409);
  }

  app.use('/api', exigirOrigemPropria);

  app.get('/api/opcoes', (req, res) => res.json({ tipos: TIPOS, tipoSugestao: TIPO_SUGESTAO, impactos: IMPACTOS }));

  app.post('/api/relatos', limiteRelato, json, (req, res) => {
    const dados = validarRelato(req.body);
    const { protocolo, chave } = banco.criarRelato(dados);
    notificacoes.novoRelato(protocolo);
    if (dados.email) notificacoes.confirmarRelator(dados.email, protocolo, chave);
    res.status(201).json({ protocolo, chave });
  });

  // A credencial vai em cabeçalho e é conferida antes de o arquivo ser lido.
  app.post('/api/anexos', limiteAnexo, (req, res, next) => {
    req.relato = exigirRelator(req.get('X-Protocolo'), req.get('X-Chave'));
    exigirAberto(req.relato);
    next();
  }, express.raw({ type: 'application/octet-stream', limit: MAX_BYTES_ANEXO }), (req, res) => {
    if (!banco.adicionarAnexo(req.relato.id, validarAnexo(req.get('X-Nome-Arquivo'), req.body))) {
      throw new ErroCanal('Limite de 5 arquivos por relato atingido.', 409);
    }
    res.status(201).json({ ok: true });
  });

  app.post('/api/acompanhar', limiteConsulta, json, (req, res) => {
    const relato = exigirRelator(req.body?.protocolo, req.body?.chave);
    res.json({
      protocolo: relato.protocolo,
      tipo: TIPOS[relato.tipo],
      status: STATUS[relato.status],
      encerrado: banco.encerrado(relato),
      criadoEm: relato.criado_em,
      atualizadoEm: relato.atualizado_em,
      mensagens: banco.listarMensagens(relato.id)
        .filter(m => m.autor !== 'nota')
        .map(m => ({ autor: m.autor, texto: m.texto, criadoEm: m.criado_em }))
    });
  });

  app.post('/api/mensagens', limiteMensagem, json, (req, res) => {
    const relato = exigirRelator(req.body?.protocolo, req.body?.chave);
    exigirAberto(relato);
    banco.adicionarMensagem(relato.id, 'relator', texto(req.body?.texto, 'Mensagem', 3000, true));
    notificacoes.novaMensagem(relato.protocolo);
    res.status(201).json({ ok: true });
  });

  app.use((req, res) => res.status(404).json({ erro: 'Não encontrado.' }));
  app.use(tratarErro);
  return app;
}

module.exports = { criarAppPublico };
