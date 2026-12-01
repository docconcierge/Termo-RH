// E-mails do canal nunca levam o conteúdo do relato: caixas de entrada são
// encaminhadas, delegadas e administradas por terceiros.
function criarNotificacoes({ criarTransporter, emailRH, urlPublica, urlPainel }) {
  async function enviar(to, subject, text) {
    if (!to || !process.env.SMTP_USER) return;
    try {
      await criarTransporter().sendMail({
        from: `"Canal de Ética e Escuta" <${process.env.SMTP_USER}>`, to, subject, text
      });
    } catch (error) {
      // error.message pode conter o endereço do relator; só o código vai para o log.
      console.error('[canal] falha ao enviar e-mail:', error.code || 'desconhecida');
    }
  }
  const linkPublico = urlPublica ? `\n\nAcompanhe em: ${urlPublica}/#acompanhar` : '';
  const linkPainel = urlPainel ? `\n\nAcesse o painel: ${urlPainel}` : '';

  return {
    novoRelato: protocolo => enviar(emailRH, `Canal de Ética: novo relato ${protocolo}`,
      `Um novo relato foi registrado.\nProtocolo: ${protocolo}${linkPainel}`),
    novaMensagem: protocolo => enviar(emailRH, `Canal de Ética: nova mensagem em ${protocolo}`,
      `O relator enviou uma mensagem.\nProtocolo: ${protocolo}${linkPainel}`),
    confirmarRelator: (email, protocolo, chave) => enviar(email, `Recebemos seu relato - ${protocolo}`,
      `Seu relato foi registrado.\n\nProtocolo: ${protocolo}\nChave de acesso: ${chave}\n\nGuarde a chave em sigilo: ela dá acesso ao acompanhamento.${linkPublico}`),
    avisarRelator: (email, protocolo) => enviar(email, `Seu relato foi atualizado - ${protocolo}`,
      `Há uma atualização no relato ${protocolo}. Consulte com o protocolo e a chave de acesso.${linkPublico}`)
  };
}

module.exports = { criarNotificacoes };
