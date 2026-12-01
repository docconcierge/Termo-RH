const path = require('path');
const { criarBanco } = require('./banco');
const { criarNotificacoes } = require('./notificacoes');
const { criarAppPublico } = require('./publico');
const { criarPainel } = require('./painel');

// TRUST_PROXY = quantidade de proxies reversos à frente da aplicação (normalmente 1).
const trustProxy = () => Number.parseInt(process.env.TRUST_PROXY, 10) || false;

function iniciarCanal({ criarTransporter }) {
  const banco = criarBanco(path.join(__dirname, '..', 'data', 'canal.db'));
  const urlPublica = (process.env.CANAL_URL_PUBLICA || '').replace(/\/+$/, '');
  const notificacoes = criarNotificacoes({
    criarTransporter,
    emailRH: process.env.CANAL_EMAIL || process.env.EMAIL_RH || '',
    urlPublica,
    urlPainel: process.env.CANAL_URL_PAINEL || ''
  });
  const painel = criarPainel({
    banco, notificacoes, urlPublica, usuario: process.env.CANAL_USERNAME, senha: process.env.CANAL_PASSWORD
  });
  let servidor;

  return {
    painel,
    escutar() {
      const porta = Number(process.env.CANAL_PORT) || 3002;
      servidor = criarAppPublico({ banco, notificacoes, trustProxy: trustProxy() })
        .listen(porta, () => console.log(`Canal de Ética (público) em http://localhost:${porta}`));
      // Falha nesta porta não pode derrubar o sistema de termos.
      servidor.on('error', error => console.error('[canal] não foi possível abrir a porta:', error.code));
    },
    encerrar() {
      servidor?.close();
      servidor?.closeAllConnections();
      banco.fechar();
    }
  };
}

module.exports = { iniciarCanal, trustProxy };
