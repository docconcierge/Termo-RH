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
document.getElementById('tabConfig').addEventListener('click', () => ativarTab('config'));

function ativarTab(nome) {
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('ativo'));
  document.getElementById('painelNovo').classList.add('oculto');
  document.getElementById('painelTermos').classList.add('oculto');
  document.getElementById('painelConfig').classList.add('oculto');

  if (nome === 'novo') {
    document.getElementById('tabNovo').classList.add('ativo');
    document.getElementById('painelNovo').classList.remove('oculto');
  } else if (nome === 'termos') {
    document.getElementById('tabTermos').classList.add('ativo');
    document.getElementById('painelTermos').classList.remove('oculto');
    carregarTermos();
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
