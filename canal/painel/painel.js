const $ = id => document.getElementById(id);
const BASE = '/rh/canal/api/';
let status = {};
let pagina = 1;
let aberto = null;

async function api(caminho, corpo, metodo = corpo === undefined ? 'GET' : 'POST') {
  const opcoes = { method: metodo, headers: { 'X-Canal': '1', 'Content-Type': 'application/json' } };
  if (corpo !== undefined) opcoes.body = JSON.stringify(corpo);
  const resposta = await fetch(BASE + caminho, opcoes)
    .catch(() => { throw new Error('Sem conexão com o servidor.'); });
  const dados = await resposta.json().catch(() => ({}));
  if (resposta.ok) return dados;
  if (resposta.status === 401) mostrarLogin();
  throw new Error(dados.erro || 'Não foi possível concluir.');
}

function elemento(tag, texto, classe = '') {
  const el = document.createElement(tag);
  el.textContent = texto;
  el.className = classe;
  return el;
}

const dataHora = iso => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

function fecharDetalhe() {
  aberto = null;
  $('detalhe').replaceChildren(elemento('p', 'Selecione um relato para ver os detalhes.', 'vazio'));
}

function mostrarLogin() {
  $('painel').hidden = true;
  $('login').hidden = false;
  $('lista').replaceChildren();
  fecharDetalhe();
}

async function carregar() {
  $('erroPainel').textContent = '';
  try {
    const filtros = new URLSearchParams({ status: $('fStatus').value, categoria: $('fCategoria').value, pagina });
    const dados = await api(`relatos?${filtros}`);
    status = dados.opcoesStatus;
    if ($('fStatus').options.length === 1) {
      for (const [valor, rotulo] of Object.entries(status)) $('fStatus').add(new Option(rotulo, valor));
    }
    $('login').hidden = true;
    $('painel').hidden = false;
    $('resumo').textContent = `${dados.total} relato(s), ${dados.naoLidos} com novidade`;
    $('linkPublico').hidden = !dados.urlPublica;
    $('url').textContent = dados.urlPublica;
    $('anterior').disabled = pagina === 1;
    $('proxima').disabled = !dados.temMais;
    $('lista').replaceChildren(...dados.itens.map(r => {
      const classe = `item${r.lido ? '' : ' novo'}${r.id === aberto ? ' ativo' : ''}`;
      const botao = elemento('button', `${r.protocolo} · ${r.tipo}`, classe);
      botao.append(elemento('small', `${status[r.status]} · ${r.anonimo ? 'Anônimo' : 'Identificado'} · ${dataHora(r.criadoEm)}`));
      botao.onclick = () => abrir(r.id);
      return botao;
    }));
    if (!dados.itens.length) $('lista').append(elemento('p', 'Nenhum relato encontrado.', 'vazio'));
  } catch (error) {
    $('erroPainel').textContent = error.message;
  }
}

function montarDetalhe(r) {
  const tela = $('modelo').content.cloneNode(true);
  const c = nome => tela.querySelector(`[data-c=${nome}]`);
  c('protocolo').textContent = r.protocolo;
  c('descricao').textContent = r.descricao;

  const botaoExcluir = c('excluir');
  botaoExcluir.onclick = async () => {
    if (!window.confirm(`Excluir permanentemente a denúncia ${r.protocolo}? As mensagens e os anexos também serão apagados.`)) return;
    botaoExcluir.disabled = true;
    try {
      await api(`relatos/${r.id}`, undefined, 'DELETE');
      aberto = null;
      fecharDetalhe();
      await carregar();
    } catch (error) {
      $('erroPainel').textContent = error.message;
      botaoExcluir.disabled = false;
    }
  };

  const seletor = c('status');
  for (const [valor, rotulo] of Object.entries(status)) seletor.add(new Option(rotulo, valor));
  seletor.value = r.status;
  seletor.onchange = async () => {
    try {
      await api(`relatos/${r.id}/status`, { status: seletor.value });
      r.status = seletor.value;
      await carregar();
    } catch (error) {
      seletor.value = r.status;
      $('erroPainel').textContent = error.message;
    }
  };

  const dados = {
    Tipo: r.tipo,
    Identificação: r.anonimo ? 'Anônima' : r.email,
    Registrado: dataHora(r.criadoEm),
    'Data do ocorrido': r.dataOcorrido.split('-').reverse().join('/'),
    'Local ou departamento': r.local,
    'Pessoas envolvidas': r.pessoas,
    'Área relacionada': r.area,
    'Processo / tema': r.processo,
    'Impacto esperado': r.impacto
  };
  for (const [rotulo, valor] of Object.entries(dados)) {
    if (valor) c('dados').append(elemento('dt', rotulo), elemento('dd', valor));
  }

  for (const anexo of r.anexos) {
    const link = elemento('a', `${anexo.nome} (${Math.ceil(anexo.tamanho / 1024)} KB)`);
    link.href = `${BASE}relatos/${r.id}/anexos/${anexo.id}`;
    const li = document.createElement('li');
    li.append(link);
    c('anexos').append(li);
  }
  if (!r.anexos.length) c('anexos').replaceWith(elemento('p', 'Nenhuma.', 'vazio'));

  const autores = { rh: 'RH', relator: 'Relator', nota: 'Nota interna' };
  for (const m of r.mensagens) {
    const div = elemento('div', m.texto, `msg ${m.autor}`);
    div.append(elemento('small', `${autores[m.autor]} · ${dataHora(m.criadoEm)}`));
    c('mensagens').append(div);
  }

  const form = c('responder');
  form.onsubmit = async evento => {
    evento.preventDefault();
    const botao = form.querySelector('button');
    botao.disabled = true;
    try {
      await api(`relatos/${r.id}/mensagens`, {
        texto: form.querySelector('textarea').value,
        autor: form.querySelector('select').value
      });
      await abrir(r.id);
    } catch (error) {
      form.querySelector('.erro').textContent = error.message;
      botao.disabled = false;
    }
  };
  return tela;
}

async function abrir(id) {
  try {
    const relato = await api(`relatos/${id}`);
    aberto = id;
    $('detalhe').replaceChildren(montarDetalhe(relato));
    await carregar();
  } catch (error) {
    $('erroPainel').textContent = error.message;
  }
}

$('formLogin').addEventListener('submit', async evento => {
  evento.preventDefault();
  $('erroLogin').textContent = '';
  try {
    await api('login', { usuario: $('usuario').value, senha: $('senha').value });
    $('formLogin').reset();
    await carregar();
  } catch (error) {
    $('erroLogin').textContent = error.message;
  }
});
$('sair').addEventListener('click', async () => {
  try {
    await api('logout', {});
    mostrarLogin();
  } catch (error) {
    $('erroPainel').textContent = error.message;
  }
});
for (const id of ['fStatus', 'fCategoria']) {
  $(id).addEventListener('change', () => { pagina = 1; carregar(); });
}
$('atualizar').addEventListener('click', carregar);
$('anterior').addEventListener('click', () => { pagina -= 1; carregar(); });
$('proxima').addEventListener('click', () => { pagina += 1; carregar(); });

fecharDetalhe();
carregar();
