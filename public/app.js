// Preenche a data do documento com hoje ao carregar a página
document.getElementById('dataDocumento').value = new Date().toLocaleDateString('en-CA');

document.getElementById('formulario').addEventListener('submit', async function (e) {
  e.preventDefault();

  const btnEnviar = document.getElementById('btnEnviar');

  const colaborador = {
    nome: campo('nome'),
    cargo: campo('cargo'),
    cpf: campo('cpf'),
    telefone: campo('telefone'),
    dataDocumento: campo('dataDocumento')
  };

  if (!colaborador.nome || !colaborador.cargo || !colaborador.cpf || !colaborador.dataDocumento) {
    mostrarFeedback('erro', 'Preencha todos os campos obrigatorios (*).');
    return;
  }

  btnEnviar.disabled = true;
  btnEnviar.textContent = 'Enviando...';
  ocultarFeedback();

  try {
    const resposta = await fetch('/enviar-para-ti', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ colaborador })
    });

    const dados = await resposta.json();

    if (!resposta.ok) throw new Error(dados.erro || 'Erro desconhecido.');

    document.getElementById('formulario').classList.add('oculto');
    document.getElementById('msgColaborador').textContent = `Colaborador: ${dados.nomeColaborador}`;
    document.getElementById('linkGerado').value = dados.link;
    document.getElementById('telaSuccesso').classList.remove('oculto');
  } catch (error) {
    mostrarFeedback('erro', error.message);
    btnEnviar.disabled = false;
    btnEnviar.textContent = 'Enviar para o TI';
  }
});

function copiarLink() {
  const input = document.getElementById('linkGerado');
  input.select();
  navigator.clipboard.writeText(input.value).then(() => {
    const msg = document.getElementById('msgCopiar');
    msg.classList.remove('oculto');
    setTimeout(() => msg.classList.add('oculto'), 2000);
  });
}

function novoColaborador() {
  document.getElementById('formulario').reset();
  document.getElementById('dataDocumento').value = new Date().toLocaleDateString('en-CA');
  document.getElementById('formulario').classList.remove('oculto');
  document.getElementById('telaSuccesso').classList.add('oculto');
  ocultarFeedback();
  document.getElementById('nome').focus();
}

document.getElementById('tabNovo').addEventListener('click', () => ativarTab('novo'));
document.getElementById('tabTermos').addEventListener('click', () => ativarTab('termos'));
document.getElementById('tabAvaliacoes').addEventListener('click', () => ativarTab('avaliacoes'));
document.getElementById('tabDisc').addEventListener('click', () => ativarTab('disc'));
document.getElementById('tabConfig').addEventListener('click', () => ativarTab('config'));

function ativarTab(nome) {
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('ativo'));
  document.getElementById('painelNovo').classList.add('oculto');
  document.getElementById('painelTermos').classList.add('oculto');
  document.getElementById('painelAvaliacoes').classList.add('oculto');
  document.getElementById('painelDisc').classList.add('oculto');
  document.getElementById('painelConfig').classList.add('oculto');

  if (nome === 'novo') {
    document.getElementById('tabNovo').classList.add('ativo');
    document.getElementById('painelNovo').classList.remove('oculto');
  } else if (nome === 'termos') {
    document.getElementById('tabTermos').classList.add('ativo');
    document.getElementById('painelTermos').classList.remove('oculto');
    carregarTermos();
  } else if (nome === 'avaliacoes') {
    document.getElementById('tabAvaliacoes').classList.add('ativo');
    document.getElementById('painelAvaliacoes').classList.remove('oculto');
    carregarContadorAvaliacoes();
  } else if (nome === 'disc') {
    document.getElementById('tabDisc').classList.add('ativo');
    document.getElementById('painelDisc').classList.remove('oculto');
    carregarContadorDisc();
  } else {
    document.getElementById('tabConfig').classList.add('ativo');
    document.getElementById('painelConfig').classList.remove('oculto');
    carregarEmailRH();
  }
}

async function carregarEmailRH() {
  try {
    const dados = await fetchJson('/api/config/emails');
    document.getElementById('inputEmailRH').value = dados.email_rh;
  } catch {}
}

document.getElementById('btnSalvarEmailRH').addEventListener('click', async () => {
  const email = document.getElementById('inputEmailRH').value.trim();
  const fb = document.getElementById('feedbackConfig');

  try {
    await fetchJson('/api/config/email-rh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email })
    });
    fb.className = 'feedback sucesso';
    fb.textContent = 'E-mail salvo com sucesso!';
  } catch (err) {
    fb.className = 'feedback erro';
    fb.textContent = err.message;
  }

  fb.classList.remove('oculto');
  setTimeout(() => fb.classList.add('oculto'), 3000);
});

async function carregarTermos() {
  const lista = document.getElementById('listaTermos');
  lista.innerHTML = '<p style="color:#aaa;padding:20px 0 8px 0;">Carregando...</p>';

  try {
    const [pendentes, assinaturas, concluidos] = await Promise.all([
      fetchJson('/api/pendentes-lista'),
      fetchJson('/api/assinaturas-lista'),
      fetchJson('/api/concluidos-lista')
    ]);
    const emAndamento = pendentes.length + assinaturas.length;
    const total = emAndamento + concluidos.length;

    const contador = document.getElementById('contadorTermos');
    contador.textContent = emAndamento > 0 ? String(emAndamento) : '';

    document.getElementById('termos-subtitulo').textContent =
      total === 0 ? 'Nenhum termo registrado.' :
      `${emAndamento} em andamento · ${concluidos.length} concluido${concluidos.length !== 1 ? 's' : ''}`;

    if (total === 0) {
      lista.innerHTML = `
        <div class="estado-vazio">
          <div class="vazio-icone">Lista</div>
          <p>Nenhum termo registrado ainda.</p>
          <p style="margin-top:6px;font-size:0.82rem;">Cadastre um novo colaborador na aba ao lado.</p>
        </div>`;
      return;
    }

    let html = '';

    if (pendentes.length > 0) {
      html += `<div class="secao-termos">
        <h3>Aguardando TI preencher equipamentos <span class="badge-status badge-ti">${pendentes.length}</span></h3>`;

      pendentes.forEach(item => {
        const linkTI = `${location.origin}/ti/${item.id}`;
        html += `
          <div class="termo-card">
            <div class="termo-card-info">
              <div class="termo-card-nome">${escHtml(item.colaborador.nome)}</div>
              <div class="termo-card-cargo">${escHtml(item.colaborador.cargo)}</div>
              <div class="termo-card-meta">CPF: ${escHtml(item.colaborador.cpf)} · Criado em: ${formatarDataCurta(item.criadoEm)}</div>
            </div>
            <div class="termo-card-lado">
              <span class="badge-status badge-ti">Aguardando TI</span>
              <button class="btn-mini" data-link="${escHtml(linkTI)}" onclick="copiarMini(this)">Copiar link do TI</button>
              <button class="btn-mini btn-mini-perigo" data-id="${escHtml(item.id)}" data-nome="${escHtml(item.colaborador.nome)}" onclick="excluirTermo(this)">Excluir</button>
            </div>
          </div>`;
      });
      html += '</div>';
    }

    if (assinaturas.length > 0) {
      html += `<div class="secao-termos">
        <h3>Aguardando assinatura do colaborador <span class="badge-status badge-assinatura">${assinaturas.length}</span></h3>`;

      assinaturas.forEach(item => {
        const linkAssn = `${location.origin}/assinar/${item.id}`;
        const nEquip = item.equipamentos ? item.equipamentos.length : 0;
        html += `
          <div class="termo-card">
            <div class="termo-card-info">
              <div class="termo-card-nome">${escHtml(item.colaborador.nome)}</div>
              <div class="termo-card-cargo">${escHtml(item.colaborador.cargo)} · ${nEquip} equipamento${nEquip !== 1 ? 's' : ''}</div>
              <div class="termo-card-meta">CPF: ${escHtml(item.colaborador.cpf)} · Enviado em: ${formatarDataCurta(item.criadoEm)}</div>
            </div>
            <div class="termo-card-lado">
              <span class="badge-status badge-assinatura">Aguardando Assinatura</span>
              <button class="btn-mini" data-link="${escHtml(linkAssn)}" onclick="copiarMini(this)">Copiar link de assinatura</button>
              <button class="btn-mini btn-mini-perigo" data-id="${escHtml(item.id)}" data-nome="${escHtml(item.colaborador.nome)}" onclick="excluirTermo(this)">Excluir</button>
            </div>
          </div>`;
      });
      html += '</div>';
    }

    if (concluidos.length > 0) {
      html += `<div class="secao-termos">
        <h3>Termos assinados <span class="badge-status badge-concluido">${concluidos.length}</span></h3>`;

      concluidos.forEach(item => {
        const nEquip = item.equipamentos ? item.equipamentos.length : 0;
        html += `
          <div class="termo-card">
            <div class="termo-card-info">
              <div class="termo-card-nome">${escHtml(item.colaborador.nome)}</div>
              <div class="termo-card-cargo">${escHtml(item.colaborador.cargo)} · ${nEquip} equipamento${nEquip !== 1 ? 's' : ''}</div>
              <div class="termo-card-meta">CPF: ${escHtml(item.colaborador.cpf)} · Assinado em: ${formatarDataCurta(item.concluidoEm)}</div>
            </div>
            <div class="termo-card-lado">
              <span class="badge-status badge-concluido">Assinado</span>
              <button class="btn-mini btn-mini-perigo" data-id="${escHtml(item.id)}" data-nome="${escHtml(item.colaborador.nome)}" onclick="excluirTermo(this)">Excluir</button>
            </div>
          </div>`;
      });
      html += '</div>';
    }

    lista.innerHTML = html;
  } catch {
    lista.innerHTML = '<p style="color:#e53935;padding:20px 0;">Erro ao carregar. Verifique a conexao.</p>';
  }
}

async function excluirTermo(btn) {
  const nome = btn.dataset.nome || 'este colaborador';
  if (!confirm(`Excluir o termo de ${nome}?

Essa acao nao pode ser desfeita.`)) return;

  btn.disabled = true;
  btn.textContent = 'Excluindo...';

  try {
    await fetchJson(`/api/termos/${encodeURIComponent(btn.dataset.id)}`, { method: 'DELETE' });
    await carregarTermos();
  } catch (error) {
    alert(error.message || 'Erro ao excluir o termo.');
    btn.disabled = false;
    btn.textContent = 'Excluir';
  }
}

function copiarMini(btn) {
  navigator.clipboard.writeText(btn.dataset.link).then(() => {
    const orig = btn.textContent;
    btn.textContent = 'Copiado!';
    btn.style.color = '#2e7d32';
    btn.style.borderColor = '#a5d6a7';
    setTimeout(() => {
      btn.textContent = orig;
      btn.style.color = '';
      btn.style.borderColor = '';
    }, 2000);
  });
}

document.getElementById('cpf').addEventListener('input', function () {
  let v = this.value.replace(/\D/g, '').substring(0, 11);
  v = v.replace(/(\d{3})(\d)/, '$1.$2');
  v = v.replace(/(\d{3})(\d)/, '$1.$2');
  v = v.replace(/(\d{3})(\d{1,2})$/, '$1-$2');
  this.value = v;
});

document.getElementById('telefone').addEventListener('input', function () {
  let v = this.value.replace(/\D/g, '').substring(0, 11);
  v = v.replace(/^(\d{2})(\d)/, '($1) $2');
  v = v.replace(/(\d{5})(\d{1,4})$/, '$1-$2');
  this.value = v;
});

document.getElementById('avCpf').addEventListener('input', function () {
  let v = this.value.replace(/\D/g, '').substring(0, 11);
  v = v.replace(/(\d{3})(\d)/, '$1.$2');
  v = v.replace(/(\d{3})(\d)/, '$1.$2');
  v = v.replace(/(\d{3})(\d{1,2})$/, '$1-$2');
  this.value = v;
});

// ==============================
// Avaliação Semestral
// ==============================

document.getElementById('avAno').value = new Date().getFullYear();

const CRITERIOS_PADRAO = [
  'Pontualidade e Assiduidade',
  'Qualidade do Trabalho',
  'Produtividade',
  'Trabalho em Equipe',
  'Comunicação',
  'Proatividade',
  'Conhecimento Técnico',
  'Cumprimento de Prazos',
  'Relacionamento Interpessoal',
  'Outro'
];

function adicionarCriterio() {
  const tbody = document.getElementById('corpoTabelaCriterios');
  const tr = document.createElement('tr');

  const opcoes = CRITERIOS_PADRAO
    .map(c => `<option value="${escHtml(c)}">${escHtml(c)}</option>`)
    .join('');

  tr.innerHTML = `
    <td>
      <select class="inp-criterio-nome" required>
        <option value="">Selecione...</option>
        ${opcoes}
      </select>
    </td>
    <td>
      <select class="inp-criterio-nota" required>
        <option value="">Nota</option>
        <option value="1">1 - Insatisfatório</option>
        <option value="2">2 - Regular</option>
        <option value="3">3 - Bom</option>
        <option value="4">4 - Muito Bom</option>
        <option value="5">5 - Excelente</option>
      </select>
    </td>
    <td>
      <input type="text" class="inp-criterio-comentario" placeholder="Comentário (opcional)">
    </td>
    <td>
      <button type="button" class="btn-remover" onclick="this.closest('tr').remove()" title="Remover">
        X
      </button>
    </td>
  `;

  tbody.appendChild(tr);
}

document.getElementById('btnAdicionarCriterio').addEventListener('click', adicionarCriterio);
adicionarCriterio();

document.getElementById('subtabNovaAvaliacao').addEventListener('click', () => ativarSubtabAvaliacoes('nova'));
document.getElementById('subtabListaAvaliacoes').addEventListener('click', () => ativarSubtabAvaliacoes('lista'));

function ativarSubtabAvaliacoes(nome) {
  document.getElementById('subtabNovaAvaliacao').classList.toggle('ativo', nome === 'nova');
  document.getElementById('subtabListaAvaliacoes').classList.toggle('ativo', nome === 'lista');
  document.getElementById('painelNovaAvaliacao').classList.toggle('oculto', nome !== 'nova');
  document.getElementById('painelListaAvaliacoes').classList.toggle('oculto', nome !== 'lista');

  if (nome === 'lista') carregarAvaliacoes();
}

document.getElementById('formularioAvaliacao').addEventListener('submit', async function (e) {
  e.preventDefault();

  const btnEnviar = document.getElementById('btnEnviarAvaliacao');

  const colaborador = {
    nome: campo('avNome'),
    cargo: campo('avCargo'),
    email: campo('avEmail'),
    cpf: campo('avCpf')
  };

  const semestre = document.getElementById('avSemestre').value;
  const ano = campo('avAno');
  const periodo = ano ? `${semestre} de ${ano}` : semestre;
  const avaliadoPor = campo('avAvaliadoPor');

  const criterios = [];
  document.querySelectorAll('#corpoTabelaCriterios tr').forEach(linha => {
    const nome = linha.querySelector('.inp-criterio-nome').value;
    const nota = linha.querySelector('.inp-criterio-nota').value;
    if (!nome || !nota) return;

    criterios.push({
      nome,
      nota: Number(nota),
      comentario: linha.querySelector('.inp-criterio-comentario').value.trim()
    });
  });

  if (!colaborador.nome || !colaborador.cargo || !colaborador.email) {
    mostrarFeedback('erro', 'Preencha nome, cargo e e-mail do colaborador.');
    return;
  }
  if (!ano || !avaliadoPor) {
    mostrarFeedback('erro', 'Preencha o ano e quem esta realizando a avaliacao.');
    return;
  }
  if (criterios.length === 0) {
    mostrarFeedback('erro', 'Adicione pelo menos um criterio com nota.');
    return;
  }

  btnEnviar.disabled = true;
  btnEnviar.textContent = 'Enviando...';
  ocultarFeedback();

  try {
    const dados = await fetchJson('/criar-avaliacao', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        colaborador,
        periodo,
        avaliadoPor,
        criterios,
        pontosFortes: campo('avPontosFortes'),
        pontosMelhoria: campo('avPontosMelhoria'),
        observacoes: campo('avObservacoes')
      })
    });

    document.getElementById('formularioAvaliacao').classList.add('oculto');
    document.getElementById('msgColaboradorAvaliacao').textContent = `Colaborador: ${dados.nomeColaborador}`;
    document.getElementById('linkAvaliacaoGerado').value = dados.link;
    document.getElementById('telaSucessoAvaliacao').classList.remove('oculto');
    carregarContadorAvaliacoes();
  } catch (error) {
    mostrarFeedback('erro', error.message);
  } finally {
    btnEnviar.disabled = false;
    btnEnviar.textContent = 'Enviar Avaliação para o Colaborador';
  }
});

function novaAvaliacao() {
  document.getElementById('formularioAvaliacao').reset();
  document.getElementById('avAno').value = new Date().getFullYear();
  document.getElementById('corpoTabelaCriterios').innerHTML = '';
  adicionarCriterio();
  document.getElementById('formularioAvaliacao').classList.remove('oculto');
  document.getElementById('telaSucessoAvaliacao').classList.add('oculto');
  ocultarFeedback();
  document.getElementById('avNome').focus();
}

function copiarLinkAvaliacao() {
  const input = document.getElementById('linkAvaliacaoGerado');
  input.select();
  navigator.clipboard.writeText(input.value).then(() => {
    const msg = document.getElementById('msgCopiarAvaliacao');
    msg.classList.remove('oculto');
    setTimeout(() => msg.classList.add('oculto'), 2000);
  });
}

async function carregarContadorAvaliacoes() {
  try {
    const pendentes = await fetchJson('/api/avaliacoes-lista');
    const contador = document.getElementById('contadorAvaliacoes');
    contador.textContent = pendentes.length > 0 ? String(pendentes.length) : '';
    document.getElementById('contadorAvaliacoesPendentes').textContent = contador.textContent;
  } catch {}
}

async function carregarAvaliacoes() {
  const lista = document.getElementById('listaAvaliacoes');
  lista.innerHTML = '<p style="color:#aaa;padding:20px 0 8px 0;">Carregando...</p>';

  try {
    const [pendentes, concluidas] = await Promise.all([
      fetchJson('/api/avaliacoes-lista'),
      fetchJson('/api/avaliacoes-concluidas-lista')
    ]);
    const total = pendentes.length + concluidas.length;

    const contador = document.getElementById('contadorAvaliacoes');
    contador.textContent = pendentes.length > 0 ? String(pendentes.length) : '';
    document.getElementById('contadorAvaliacoesPendentes').textContent = contador.textContent;

    document.getElementById('avaliacoes-subtitulo').textContent =
      total === 0 ? 'Nenhuma avaliacao registrada.' :
      `${pendentes.length} aguardando assinatura · ${concluidas.length} concluida${concluidas.length !== 1 ? 's' : ''}`;

    if (total === 0) {
      lista.innerHTML = `
        <div class="estado-vazio">
          <div class="vazio-icone">Lista</div>
          <p>Nenhuma avaliacao registrada ainda.</p>
          <p style="margin-top:6px;font-size:0.82rem;">Crie uma nova avaliacao na aba "+ Nova Avaliação".</p>
        </div>`;
      return;
    }

    let html = '';

    if (pendentes.length > 0) {
      html += `<div class="secao-termos">
        <h3>Aguardando assinatura do colaborador <span class="badge-status badge-assinatura">${pendentes.length}</span></h3>`;

      pendentes.forEach(item => {
        const link = `${location.origin}/avaliar/${item.id}`;
        html += `
          <div class="termo-card">
            <div class="termo-card-info">
              <div class="termo-card-nome">${escHtml(item.colaborador.nome)}</div>
              <div class="termo-card-cargo">${escHtml(item.colaborador.cargo)} · ${escHtml(item.periodo)}</div>
              <div class="termo-card-meta">Avaliado por: ${escHtml(item.avaliadoPor)} · Criado em: ${formatarDataCurta(item.criadoEm)}</div>
            </div>
            <div class="termo-card-lado">
              <span class="badge-status badge-assinatura">Aguardando Assinatura</span>
              <button class="btn-mini" data-link="${escHtml(link)}" onclick="copiarMini(this)">Copiar link</button>
            </div>
          </div>`;
      });
      html += '</div>';
    }

    if (concluidas.length > 0) {
      html += `<div class="secao-termos">
        <h3>Avaliacoes assinadas <span class="badge-status badge-concluido">${concluidas.length}</span></h3>`;

      concluidas.forEach(item => {
        html += `
          <div class="termo-card">
            <div class="termo-card-info">
              <div class="termo-card-nome">${escHtml(item.colaborador.nome)}</div>
              <div class="termo-card-cargo">${escHtml(item.colaborador.cargo)} · ${escHtml(item.periodo)}</div>
              <div class="termo-card-meta">Avaliado por: ${escHtml(item.avaliadoPor)} · Assinado em: ${formatarDataCurta(item.concluidoEm)}</div>
            </div>
            <div class="termo-card-lado">
              <span class="badge-status badge-concluido">Assinado</span>
            </div>
          </div>`;
      });
      html += '</div>';
    }

    lista.innerHTML = html;
  } catch {
    lista.innerHTML = '<p style="color:#e53935;padding:20px 0;">Erro ao carregar. Verifique a conexao.</p>';
  }
}

function campo(id) {
  return document.getElementById(id).value.trim();
}

function mostrarFeedback(tipo, mensagem) {
  const el = document.getElementById('feedback');
  el.className = `feedback ${tipo}`;
  el.textContent = mensagem;
}

function ocultarFeedback() {
  document.getElementById('feedback').className = 'feedback oculto';
}

function formatarDataCurta(iso) {
  const d = new Date(iso);
  return d.toLocaleString('pt-BR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit'
  });
}

function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function fetchJson(url, options) {
  const response = await fetch(url, options);

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.erro || 'Erro ao carregar dados.');
  }

  return data;
}

// ==============================
// Mapeamento DISC
// ==============================
document.getElementById('subtabNovoDisc').addEventListener('click', () => ativarSubtabDisc('novo'));
document.getElementById('subtabListaDisc').addEventListener('click', () => ativarSubtabDisc('lista'));

function ativarSubtabDisc(nome) {
  document.getElementById('subtabNovoDisc').classList.toggle('ativo', nome === 'novo');
  document.getElementById('subtabListaDisc').classList.toggle('ativo', nome === 'lista');
  document.getElementById('painelNovoDisc').classList.toggle('oculto', nome !== 'novo');
  document.getElementById('painelListaDisc').classList.toggle('oculto', nome !== 'lista');
  if (nome === 'lista') carregarDisc();
}

document.getElementById('formularioDisc').addEventListener('submit', async (event) => {
  event.preventDefault();
  const btn = document.getElementById('btnCriarDisc');
  const colaborador = { nome: campo('discNome'), cargo: campo('discCargo'), email: campo('discEmail'), cpf: campo('discCpf') };
  if (!colaborador.nome || !colaborador.cargo || !colaborador.email) return mostrarFeedback('erro', 'Preencha nome, cargo e e-mail do colaborador.');
  btn.disabled = true; btn.textContent = 'Gerando...';
  try {
    const dados = await fetchJson('/api/disc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ colaborador }) });
    document.getElementById('formularioDisc').classList.add('oculto');
    document.getElementById('sucessoDisc').classList.remove('oculto');
    document.getElementById('msgDisc').textContent = `Funcionário: ${dados.nomeColaborador}`;
    document.getElementById('linkDisc').value = dados.link;
    carregarContadorDisc();
  } catch (error) { mostrarFeedback('erro', error.message); }
  finally { btn.disabled = false; btn.textContent = 'Gerar e enviar link'; }
});

function copiarDisc() { navigator.clipboard.writeText(document.getElementById('linkDisc').value); }
function novoDisc() { document.getElementById('formularioDisc').reset(); document.getElementById('formularioDisc').classList.remove('oculto'); document.getElementById('sucessoDisc').classList.add('oculto'); }

async function carregarContadorDisc() {
  try { const itens = await fetchJson('/api/disc'); const n = itens.filter(i => !i.respondidoEm).length; document.getElementById('contadorDisc').textContent = n || ''; } catch {}
}

async function carregarDisc() {
  const lista = document.getElementById('listaDisc'); lista.innerHTML = '<p>Carregando...</p>';
  try {
    const itens = await fetchJson('/api/disc');
    const pendentes = itens.filter(i => !i.respondidoEm).length;
    document.getElementById('discSubtitulo').textContent = `${pendentes} aguardando preenchimento · ${itens.length - pendentes} concluído(s)`;
    if (!itens.length) { lista.innerHTML = '<div class="estado-vazio"><p>Nenhum questionário DISC registrado.</p></div>'; return; }
    lista.innerHTML = itens.map(item => {
      const link = `${location.origin}/disc/${item.id}`;
      const barras = item.resultado ? ['D','I','S','C'].map(f => `<span class="disc-mini disc-${f.toLowerCase()}">${f} ${item.resultado.percentuais[f]}%</span>`).join('') : '';
      return `<div class="termo-card"><div class="termo-card-info"><div class="termo-card-nome">${escHtml(item.colaborador.nome)}</div><div class="termo-card-cargo">${escHtml(item.colaborador.cargo)}</div><div class="termo-card-meta">${item.respondidoEm ? `Respondido em ${formatarDataCurta(item.respondidoEm)}` : `Criado em ${formatarDataCurta(item.criadoEm)}`}</div>${barras ? `<div class="disc-mini-lista">${barras}</div>` : ''}</div><div class="termo-card-lado"><span class="badge-status ${item.respondidoEm ? 'badge-concluido' : 'badge-assinatura'}">${item.respondidoEm ? 'Concluído' : 'Aguardando'}</span><button class="btn-mini" data-link="${escHtml(link)}" onclick="${item.respondidoEm ? `window.open(this.dataset.link, '_blank')` : 'copiarMini(this)'}">${item.respondidoEm ? 'Ver resultado' : 'Copiar link'}</button></div></div>`;
    }).join('');
  } catch (error) { lista.innerHTML = `<p class="erro">${escHtml(error.message)}</p>`; }
}

carregarContadorDisc();
