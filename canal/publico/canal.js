const $ = id => document.getElementById(id);
const TELAS = ['inicio', 'relato', 'sucesso', 'acompanhar'];
const MAX_ARQUIVOS = 5;
const MAX_BYTES = 10 * 1024 * 1024;
let opcoes = { tipos: {}, impactos: {}, tipoSugestao: 'sugestao' };
let arquivos = [];
let pendentes = [];
let credencial = null;

async function api(caminho, corpo, cabecalhos = {}) {
  const binario = corpo instanceof Blob;
  let resposta;
  try {
    resposta = await fetch(`/api/${caminho}`, corpo === undefined ? {} : {
      method: 'POST',
      headers: { 'X-Canal': '1', 'Content-Type': binario ? 'application/octet-stream' : 'application/json', ...cabecalhos },
      body: binario ? corpo : JSON.stringify(corpo)
    });
  } catch {
    throw new Error('Sem conexão com o servidor. Verifique sua internet e tente novamente.');
  }
  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok) throw new Error(dados.erro || 'Não foi possível concluir. Tente novamente.');
  return dados;
}

function mostrar(tela) {
  TELAS.forEach(id => { $(id).hidden = id !== tela; });
  window.scrollTo(0, 0);
}

// Códigos e mensagens não permanecem quando a pessoa sai da tela (computador compartilhado).
function limparDadosSensiveis() {
  credencial = null;
  pendentes = [];
  $('protocoloGerado').textContent = '';
  $('chaveGerada').textContent = '';
  $('formConsulta').reset();
  $('formMensagem').reset();
  $('andMensagens').replaceChildren();
  $('andamento').hidden = true;
  $('formConsulta').hidden = false;
}

function navegar() {
  limparDadosSensiveis();
  const rota = location.hash.slice(1);
  if (rota === 'denuncia' || rota === 'sugestao') {
    $('tipo').value = rota === 'sugestao' ? opcoes.tipoSugestao : '';
    ajustarTipo();
    mostrar('relato');
  } else {
    mostrar(rota === 'acompanhar' ? 'acompanhar' : 'inicio');
  }
}

function ajustarTipo() {
  const sugestao = $('tipo').value === opcoes.tipoSugestao;
  $('camposSugestao').hidden = !sugestao;
  $('avisoSugestao').hidden = !sugestao;
  $('camposDenuncia').hidden = sugestao;
  $('rotuloDescricao').textContent = sugestao ? 'Descrição da sugestão' : 'Descrição';
  $('descricao').placeholder = sugestao
    ? 'Descreva sua sugestão de forma clara e objetiva.'
    : 'Conte aqui o que aconteceu, de forma clara e objetiva.';
}

const identificada = () => document.querySelector('[name=identificacao]:checked').value === 'identificada';

function ajustarIdentificacao() {
  $('blocoEmail').hidden = !identificada();
}

function adicionarArquivos(novos) {
  $('erroRelato').textContent = '';
  for (const arquivo of novos) {
    if (!/\.(pdf|jpe?g|png|docx?)$/i.test(arquivo.name)) $('erroRelato').textContent = `${arquivo.name}: formato não aceito.`;
    else if (!arquivo.size || arquivo.size > MAX_BYTES) $('erroRelato').textContent = `${arquivo.name}: vazio ou maior que 10 MB.`;
    else if (arquivos.length >= MAX_ARQUIVOS) $('erroRelato').textContent = 'Limite de 5 arquivos.';
    else arquivos.push(arquivo);
  }
  listarArquivos();
}

function listarArquivos() {
  $('listaArquivos').replaceChildren(...arquivos.map((arquivo, i) => {
    const li = document.createElement('li');
    const remover = document.createElement('button');
    remover.type = 'button';
    remover.textContent = 'Remover';
    remover.onclick = () => { arquivos.splice(i, 1); listarArquivos(); };
    li.append(arquivo.name, remover);
    return li;
  }));
}

async function enviarAnexos() {
  const falhas = [];
  let motivo = '';
  for (const arquivo of pendentes) {
    try {
      await api('anexos', arquivo, {
        'X-Protocolo': credencial.protocolo,
        'X-Chave': credencial.chave,
        'X-Nome-Arquivo': encodeURIComponent(arquivo.name)
      });
    } catch (error) {
      falhas.push(arquivo);
      motivo = error.message;
    }
  }
  pendentes = falhas;
  $('anexosFalhos').textContent = falhas.length
    ? `O relato foi registrado, mas estes arquivos não foram anexados: ${falhas.map(a => a.name).join(', ')}. ${motivo}`
    : '';
  $('reenviar').hidden = !falhas.length;
}

$('formRelato').addEventListener('submit', async evento => {
  evento.preventDefault();
  $('erroRelato').textContent = '';
  $('enviar').disabled = true;
  try {
    const corpo = { anonimo: !identificada(), tipo: $('tipo').value, descricao: $('descricao').value };
    if (!corpo.anonimo) corpo.email = $('email').value;
    for (const id of ['dataOcorrido', 'local', 'pessoas', 'area', 'processo', 'impacto']) corpo[id] = $(id).value;
    credencial = await api('relatos', corpo);

    $('protocoloGerado').textContent = credencial.protocolo;
    $('chaveGerada').textContent = credencial.chave;
    // replaceState não dispara hashchange, então os códigos continuam visíveis.
    history.replaceState(null, '', '#registrado');
    mostrar('sucesso');

    pendentes = arquivos;
    arquivos = [];
    listarArquivos();
    $('formRelato').reset();
    ajustarIdentificacao();
    ajustarTipo();
    $('contador').textContent = '0';
    if (pendentes.length) $('anexosFalhos').textContent = 'Enviando arquivos, não feche esta página...';
    await enviarAnexos();
  } catch (error) {
    $('erroRelato').textContent = error.message;
  }
  $('enviar').disabled = false;
});

$('reenviar').addEventListener('click', async () => {
  $('reenviar').disabled = true;
  await enviarAnexos();
  $('reenviar').disabled = false;
});

$('copiar').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(`Protocolo: ${$('protocoloGerado').textContent}\nChave: ${$('chaveGerada').textContent}`);
    $('copiar').textContent = 'Copiado';
  } catch {
    $('copiar').textContent = 'Não foi possível copiar; anote os códigos';
  }
  setTimeout(() => { $('copiar').textContent = 'Copiar protocolo e chave'; }, 2500);
});

const dataHora = iso => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

async function consultar() {
  const dados = await api('acompanhar', credencial);
  $('andStatus').textContent = dados.status;
  $('andResumo').textContent = `${dados.protocolo} · ${dados.tipo} · registrado em ${dataHora(dados.criadoEm)} · atualizado em ${dataHora(dados.atualizadoEm)}`;
  $('andMensagens').replaceChildren(...dados.mensagens.map(m => {
    const div = document.createElement('div');
    div.className = `msg ${m.autor}`;
    const info = document.createElement('small');
    info.textContent = `${m.autor === 'rh' ? 'RH' : 'Você'} · ${dataHora(m.criadoEm)}`;
    div.append(m.texto, info);
    return div;
  }));
  $('formMensagem').hidden = dados.encerrado;
  $('formConsulta').hidden = true;
  $('andamento').hidden = false;
}

$('formConsulta').addEventListener('submit', async evento => {
  evento.preventDefault();
  $('erroConsulta').textContent = '';
  credencial = { protocolo: $('protocolo').value, chave: $('chave').value };
  try {
    await consultar();
  } catch (error) {
    $('erroConsulta').textContent = error.message;
  }
});

$('formMensagem').addEventListener('submit', async evento => {
  evento.preventDefault();
  const botao = evento.submitter;
  $('erroMensagem').textContent = '';
  botao.disabled = true;
  try {
    await api('mensagens', { ...credencial, texto: $('mensagem').value });
    $('mensagem').value = '';
    await consultar();
  } catch (error) {
    $('erroMensagem').textContent = error.message;
  }
  botao.disabled = false;
});

$('tipo').addEventListener('change', ajustarTipo);
$('descricao').addEventListener('input', () => { $('contador').textContent = $('descricao').value.length; });
document.querySelectorAll('[name=identificacao]').forEach(r => r.addEventListener('change', ajustarIdentificacao));
$('arquivos').addEventListener('change', () => {
  adicionarArquivos([...$('arquivos').files]);
  $('arquivos').value = '';
});
for (const nome of ['dragover', 'dragleave', 'drop']) {
  $('solte').addEventListener(nome, evento => {
    evento.preventDefault();
    $('solte').classList.toggle('ativo', nome === 'dragover');
    if (nome === 'drop') adicionarArquivos([...evento.dataTransfer.files]);
  });
}
$('dataOcorrido').max = new Date().toLocaleDateString('en-CA');
window.addEventListener('hashchange', navegar);

(async () => {
  try {
    opcoes = await api('opcoes');
    for (const [valor, rotulo] of Object.entries(opcoes.tipos)) $('tipo').add(new Option(rotulo, valor));
    for (const [valor, rotulo] of Object.entries(opcoes.impactos)) $('impacto').add(new Option(rotulo, valor));
  } catch (error) {
    $('erroRelato').textContent = error.message;
  }
  navegar();
})();
