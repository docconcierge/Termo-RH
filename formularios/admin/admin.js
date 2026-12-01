const $ = id => document.getElementById(id);
const API = '/rh/formularios/api/';
const selecionados = new Set();
let contatos = [];

async function api(caminho, corpo, metodo = corpo === undefined ? 'GET' : 'POST') {
  const opcoes = { method: metodo, headers: { 'X-Formularios': '1' } };
  if (corpo !== undefined) {
    opcoes.headers['Content-Type'] = 'application/json';
    opcoes.body = JSON.stringify(corpo);
  }
  const resposta = await fetch(API + caminho, opcoes).catch(() => { throw new Error('Sem conexão com o servidor.'); });
  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok) throw Object.assign(new Error(dados.erro || 'Não foi possível concluir.'), { status: resposta.status });
  return dados;
}

function mostrarLogin() {
  $('login').hidden = false;
  $('app').hidden = true;
}

function mostrarApp() {
  $('login').hidden = true;
  $('app').hidden = false;
}

function adicionarPergunta(dados = {}) {
  const item = $('modeloPergunta').content.cloneNode(true);
  const fieldset = item.querySelector('.pergunta');
  const tipo = fieldset.querySelector('.tipo-pergunta');
  fieldset.querySelector('.texto-pergunta').value = dados.texto || '';
  tipo.value = dados.tipo || 'curta';
  fieldset.querySelector('.opcoes-pergunta').value = (dados.opcoes || []).join('\n');
  fieldset.querySelector('.obrigatoria-pergunta').checked = dados.obrigatoria !== false;
  const atualizarOpcoes = () => { fieldset.querySelector('.opcoes-wrap').hidden = !['unica', 'multipla'].includes(tipo.value); };
  tipo.addEventListener('change', atualizarOpcoes);
  atualizarOpcoes();
  fieldset.querySelector('.remover-pergunta').addEventListener('click', () => fieldset.remove());
  $('perguntas').append(item);
}

function lerPerguntas() {
  return [...document.querySelectorAll('.pergunta')].map(el => ({
    texto: el.querySelector('.texto-pergunta').value,
    tipo: el.querySelector('.tipo-pergunta').value,
    opcoes: el.querySelector('.opcoes-pergunta').value.split(/\r?\n/).map(v => v.trim()).filter(Boolean),
    obrigatoria: el.querySelector('.obrigatoria-pergunta').checked
  }));
}

function mostrarErro(mensagem = '') { $('erroApp').textContent = mensagem; }
function mostrarStatus(mensagem = '') { $('statusApp').textContent = mensagem; }

function renderResumo() {
  const texto = `${selecionados.size} destinatário(s) selecionado(s)`;
  $('selecionadosResumo').textContent = texto;
  $('emailSelecionados').textContent = texto;
  $('contatosResumo').textContent = `${contatos.length} contato(s) na lista · ${texto}`;
}

async function carregarContatos() {
  contatos = await api('contatos');
  $('qtdContatos').textContent = `(${contatos.length})`;
  const destinatario = $('docDestinatario');
  const selecionadoAntes = destinatario.value;
  destinatario.replaceChildren(new Option('Selecione um funcionário', ''));
  contatos.forEach(c => destinatario.add(new Option(`${c.nome} · ${c.email}`, c.email)));
  if (contatos.some(c => c.email === selecionadoAntes)) destinatario.value = selecionadoAntes;
  $('listaContatos').replaceChildren();
  for (const contato of contatos) {
    const linha = document.createElement('div');
    linha.className = 'contato';
    const label = document.createElement('label');
    label.className = 'linha';
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = selecionados.has(contato.email);
    check.addEventListener('change', () => {
      if (check.checked) selecionados.add(contato.email);
      else selecionados.delete(contato.email);
      renderResumo();
    });
    label.append(check, document.createTextNode(`${contato.nome} · ${contato.email}`));
    const remover = document.createElement('button');
    remover.type = 'button'; remover.className = 'remover-contato'; remover.textContent = 'Remover';
    remover.addEventListener('click', async () => {
      if (!window.confirm(`Remover ${contato.email} da lista reutilizável?`)) return;
      try {
        await api(`contatos/${encodeURIComponent(contato.email)}`, undefined, 'DELETE');
        selecionados.delete(contato.email);
        await carregarContatos();
      } catch (error) { mostrarErro(error.message); }
    });
    linha.append(label, remover);
    $('listaContatos').append(linha);
  }
  $('todosContatos').checked = contatos.length > 0 && selecionados.size === contatos.length;
  renderResumo();
}

function perguntaTipo(tipo) {
  return ({ curta: 'Resposta curta', longa: 'Resposta longa', unica: 'Uma opção', multipla: 'Múltiplas opções', simnao: 'Sim ou não', nota: 'Nota de 1 a 5' })[tipo] || tipo;
}

async function carregarFormularios() {
  const formularios = await api('formularios');
  const lista = $('listaFormularios');
  lista.replaceChildren();
  for (const form of formularios) {
    const cartao = document.createElement('article'); cartao.className = 'form-item';
    const titulo = document.createElement('h3'); titulo.textContent = form.titulo;
    const detalhe = document.createElement('p'); detalhe.textContent = `${form.anonimo ? 'Anônimo' : 'Identificado'} · ${form.respostas} resposta(s) · ${form.ativo ? 'Aberto' : 'Encerrado'}`;
    const botoes = document.createElement('div'); botoes.className = 'botoes';
    const enviar = document.createElement('button'); enviar.className = 'botao primario'; enviar.textContent = 'Enviar convite'; enviar.disabled = !form.ativo;
    enviar.addEventListener('click', () => enviarConvites(form, enviar));
    const respostas = document.createElement('button'); respostas.className = 'botao claro'; respostas.textContent = 'Ver respostas';
    respostas.addEventListener('click', () => verRespostas(form.id));
    const toggle = document.createElement('button'); toggle.className = 'botao claro'; toggle.textContent = form.ativo ? 'Encerrar' : 'Reabrir';
    toggle.addEventListener('click', async () => {
      try { await api(`formularios/${form.id}/ativo`, { ativo: !form.ativo }); await carregarFormularios(); }
      catch (error) { mostrarErro(error.message); }
    });
    botoes.append(enviar, respostas, toggle);
    cartao.append(titulo, detalhe, botoes);
    lista.append(cartao);
  }
  if (!formularios.length) lista.append(Object.assign(document.createElement('p'), { textContent: 'Nenhum formulário criado.' }));
}

async function carregarDocumentos() {
  const documentos = await api('documentos');
  const lista = $('listaDocumentos'); lista.replaceChildren();
  for (const doc of documentos) {
    const linha = document.createElement('article'); linha.className = 'form-item';
    const titulo = document.createElement('h3'); titulo.textContent = doc.titulo;
    const estado = doc.status === 'assinado' ? `Assinado em ${new Date(doc.assinado_em).toLocaleString('pt-BR')}` : 'Aguardando assinatura';
    const detalhe = document.createElement('p'); detalhe.textContent = `${doc.tipo === 'termo' ? 'Termo criado no portal' : 'Contrato PDF'} · ${doc.nome} · ${doc.email} · ${estado}`;
    const botoes = document.createElement('div'); botoes.className = 'botoes';
    if (doc.status === 'assinado') {
      const baixar = document.createElement('a'); baixar.className = 'botao claro'; baixar.textContent = 'Baixar assinado';
      baixar.href = `/rh/formularios/api/documentos/${encodeURIComponent(doc.id)}/baixar`;
      botoes.append(baixar);
    } else {
      const reenviar = document.createElement('button'); reenviar.type = 'button'; reenviar.className = 'botao claro'; reenviar.textContent = 'Reenviar link';
      reenviar.addEventListener('click', async () => {
        reenviar.disabled = true;
        try { await api(`documentos/${encodeURIComponent(doc.id)}/reenviar`, {}); $('estadoDocumento').textContent = 'Link reenviado.'; }
        catch (error) { mostrarErro(error.message); reenviar.disabled = false; }
      });
      botoes.append(reenviar);
    }
    linha.append(titulo, detalhe, botoes); lista.append(linha);
  }
  if (!documentos.length) lista.append(Object.assign(document.createElement('p'), { textContent: 'Nenhum documento enviado para assinatura.' }));
}

async function enviarEmLotes(url, emails, progresso) {
  let enviados = 0; const falhas = []; const ignorados = [];
  for (let i = 0; i < emails.length; i += 25) {
    const lote = emails.slice(i, i + 25);
    progresso.textContent = `Enviando ${Math.min(i + lote.length, emails.length)} de ${emails.length}…`;
    const resultado = await api(url, { emails: lote });
    enviados += resultado.enviados;
    falhas.push(...resultado.falhas);
    ignorados.push(...(resultado.ignorados || []));
  }
  progresso.textContent = `${enviados} enviado(s)${ignorados.length ? ` · ${ignorados.length} já responderam e foram ignorados` : ''}${falhas.length ? ` · ${falhas.length} falha(s): ${falhas.join(', ')}` : ''}.`;
  return { enviados, falhas, ignorados };
}

async function enviarConvites(form, botao) {
  const emails = [...selecionados];
  if (!emails.length) { mostrarErro('Selecione os destinatários na aba Lista de funcionários.'); return; }
  if (!window.confirm(`Enviar o convite do formulário “${form.titulo}” para ${emails.length} funcionário(s)?`)) return;
  if (botao) botao.disabled = true;
  mostrarErro('');
  mostrarStatus('');
  try {
    await enviarEmLotes(`formularios/${form.id}/enviar`, emails, $('estadoConvites'));
    mostrarStatus($('estadoConvites').textContent);
    await carregarFormularios();
  } catch (error) { mostrarErro(error.message); }
  finally { if (botao) botao.disabled = false; renderResumo(); }
}

function textoResposta(pergunta, valor) {
  if (Array.isArray(valor)) return valor.join(', ') || '—';
  if (valor === '' || valor === null || valor === undefined) return '—';
  if (pergunta.tipo === 'simnao') return valor === 'sim' ? 'Sim' : 'Não';
  return String(valor);
}

async function verRespostas(id) {
  try {
    const dados = await api(`formularios/${id}/respostas`);
    const alvo = $('resultados');
    alvo.hidden = false; alvo.replaceChildren();
    const titulo = document.createElement('h2'); titulo.textContent = `Respostas: ${dados.formulario.titulo}`; alvo.append(titulo);
    if (!dados.respostas.length) { alvo.append(Object.assign(document.createElement('p'), { textContent: 'Ainda não há respostas.' })); }
    for (const resposta of dados.respostas) {
      const item = document.createElement('article'); item.className = 'form-item';
      const quem = document.createElement('h3'); quem.textContent = dados.formulario.anonimo ? 'Resposta anônima' : `${resposta.nome} · ${resposta.email}`;
      const quando = document.createElement('p'); quando.textContent = new Date(resposta.criadoEm).toLocaleString('pt-BR'); item.append(quem, quando);
      for (const pergunta of dados.formulario.perguntas) {
        const label = document.createElement('strong'); label.textContent = pergunta.texto;
        const valor = document.createElement('p'); valor.textContent = textoResposta(pergunta, resposta.respostas[pergunta.id]);
        item.append(label, valor);
      }
      alvo.append(item);
    }
    alvo.scrollIntoView({ behavior: 'smooth' });
  } catch (error) { mostrarErro(error.message); }
}

function analisarCsv(texto) {
  const delimitador = (texto.split(/\r?\n/, 1)[0].match(/;/g) || []).length > (texto.split(/\r?\n/, 1)[0].match(/,/g) || []).length ? ';' : ',';
  const linhas = []; let linha = []; let campo = ''; let aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (c === '"' && aspas && texto[i + 1] === '"') { campo += '"'; i++; }
    else if (c === '"') aspas = !aspas;
    else if (c === delimitador && !aspas) { linha.push(campo); campo = ''; }
    else if ((c === '\n' || c === '\r') && !aspas) {
      if (c === '\r' && texto[i + 1] === '\n') i++;
      linha.push(campo); if (linha.some(v => v.trim())) linhas.push(linha); linha = []; campo = '';
    } else campo += c;
  }
  linha.push(campo); if (linha.some(v => v.trim())) linhas.push(linha);
  if (linhas.length < 2) throw new Error('O CSV precisa ter cabeçalho e pelo menos um contato.');
  const normalizar = v => v.replace(/^\uFEFF/, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
  const cabecalho = linhas[0].map(normalizar);
  const idxEmail = cabecalho.findIndex(v => ['email', 'mail'].includes(v));
  const idxNome = cabecalho.findIndex(v => ['nome', 'name', 'funcionario', 'colaborador'].includes(v));
  if (idxEmail < 0) throw new Error('Não encontrei a coluna email. Use cabeçalho nome,email.');
  return linhas.slice(1).map(row => ({ email: (row[idxEmail] || '').trim(), nome: (idxNome >= 0 ? row[idxNome] : '')?.trim() || (row[idxEmail] || '').trim() })).filter(c => c.email);
}

$('addPergunta').addEventListener('click', () => adicionarPergunta());
adicionarPergunta();
$('formCriar').addEventListener('submit', async evento => {
  evento.preventDefault(); mostrarErro('');
  try {
    const form = await api('formularios', { titulo: $('titulo').value, descricao: $('descricao').value, anonimo: $('anonimo').checked, perguntas: lerPerguntas() });
    $('formCriar').reset(); $('perguntas').replaceChildren(); adicionarPergunta();
    await carregarFormularios();
    const aviso = form.anonimo ? 'Formulário anônimo criado.' : 'Formulário identificado criado.';
    mostrarStatus(aviso);
  } catch (error) { mostrarErro(error.message); }
});

$('todosContatos').addEventListener('change', () => {
  selecionados.clear();
  if ($('todosContatos').checked) contatos.forEach(c => selecionados.add(c.email));
  carregarContatos().catch(error => mostrarErro(error.message));
});
$('arquivoCsv').addEventListener('change', async () => {
  $('importarCsv').disabled = true;
  try {
    const arquivo = $('arquivoCsv').files[0];
    if (!arquivo) return;
    if (arquivo.size > 2_000_000) throw new Error('O CSV deve ter até 2 MB.');
    const lista = analisarCsv(await arquivo.text());
    $('estadoCsv').textContent = `${lista.length} contato(s) identificado(s). Clique em Importar para salvar a lista.`;
    $('importarCsv').disabled = false;
    $('importarCsv').onclick = async () => {
      try {
        const resultado = await api('contatos/importar', { contatos: lista });
        $('estadoCsv').textContent = `${resultado.importados} contato(s) importado(s). Total salvo: ${resultado.total}.`;
        $('importarCsv').disabled = true;
        await carregarContatos();
      } catch (error) { $('estadoCsv').textContent = error.message; }
    };
  } catch (error) { $('estadoCsv').textContent = error.message; }
});

$('formEmail').addEventListener('submit', async evento => {
  evento.preventDefault(); mostrarErro(''); $('resultadoEmail').textContent = '';
  const emails = [...selecionados];
  if (!emails.length) { mostrarErro('Selecione os destinatários na aba Lista de funcionários.'); return; }
  if (!window.confirm(`Enviar este e-mail para ${emails.length} funcionário(s)?`)) return;
  const botao = $('formEmail').querySelector('button'); botao.disabled = true;
  try {
    let enviados = 0; const falhas = [];
    for (let i = 0; i < emails.length; i += 25) {
      const lote = emails.slice(i, i + 25);
      $('resultadoEmail').textContent = `Enviando ${Math.min(i + lote.length, emails.length)} de ${emails.length}…`;
      const resultado = await api('email', { emails: lote, assunto: $('assunto').value, mensagem: $('mensagem').value });
      enviados += resultado.enviados; falhas.push(...resultado.falhas);
      $('resultadoEmail').textContent = `${enviados} de ${Math.min(i + lote.length, emails.length)} enviado(s).`;
    }
    $('resultadoEmail').textContent = `${enviados} e-mail(s) enviado(s)${falhas.length ? ` · falhas: ${falhas.join(', ')}` : ''}.`;
  } catch (error) { mostrarErro(error.message); }
  finally { botao.disabled = false; }
});

$('docTipo').addEventListener('change', () => {
  const contrato = $('docTipo').value === 'contrato';
  $('docTermo').hidden = contrato; $('docCorpo').required = !contrato;
  $('docPdf').hidden = !contrato; $('docArquivo').required = contrato;
});
$('formDocumento').addEventListener('submit', async evento => {
  evento.preventDefault(); mostrarErro(''); $('estadoDocumento').textContent = '';
  const tipo = $('docTipo').value;
  const payload = {
    tipo, titulo: $('docTitulo').value, email: $('docDestinatario').value,
    corpo: tipo === 'termo' ? $('docCorpo').value : ''
  };
  if (tipo === 'contrato') {
    const arquivo = $('docArquivo').files[0];
    if (!arquivo) { mostrarErro('Selecione o PDF do contrato.'); return; }
    if (arquivo.size > 10 * 1024 * 1024) { mostrarErro('O contrato precisa ter até 10 MB.'); return; }
    payload.arquivoNome = arquivo.name;
    payload.pdfBase64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('Não foi possível ler o PDF.'));
      reader.readAsDataURL(arquivo);
    }).catch(error => { mostrarErro(error.message); return ''; });
    if (!payload.pdfBase64) return;
  }
  const botao = $('formDocumento').querySelector('button[type="submit"]'); botao.disabled = true;
  try {
    const resultado = await api('documentos', payload);
    $('estadoDocumento').textContent = resultado.mensagem;
    $('formDocumento').reset(); $('docTipo').dispatchEvent(new Event('change'));
    await carregarDocumentos();
  } catch (error) { mostrarErro(error.message); }
  finally { botao.disabled = false; }
});
$('atualizarDocumentos').addEventListener('click', () => carregarDocumentos().catch(error => mostrarErro(error.message)));

document.querySelectorAll('.aba').forEach(botao => botao.addEventListener('click', () => {
  document.querySelectorAll('.aba').forEach(v => v.classList.toggle('ativa', v === botao));
  document.querySelectorAll('.painel').forEach(v => v.hidden = v.id !== `painel-${botao.dataset.aba}`);
  mostrarErro('');
}));

$('loginForm').addEventListener('submit', async evento => {
  evento.preventDefault(); $('erroLogin').textContent = '';
  try {
    await api('login', { usuario: $('usuario').value, senha: $('senha').value });
    $('loginForm').reset(); mostrarApp();
    await Promise.all([carregarContatos(), carregarFormularios(), carregarDocumentos()]);
  } catch (error) { $('erroLogin').textContent = error.message; }
});
$('sair').addEventListener('click', async () => { try { await api('logout', {}); mostrarLogin(); } catch (error) { mostrarErro(error.message); } });

Promise.all([carregarContatos(), carregarFormularios(), carregarDocumentos()]).then(mostrarApp).catch(error => {
  if (error.status === 401) mostrarLogin();
  else { mostrarLogin(); $('erroLogin').textContent = error.message; }
});
