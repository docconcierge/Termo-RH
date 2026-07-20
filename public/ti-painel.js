document.addEventListener('DOMContentLoaded', () => {
  carregarPendentes();
  document.getElementById('btnAtualizar').addEventListener('click', carregarPendentes);

  document.getElementById('btnAbrirConfig').addEventListener('click', async () => {
    document.getElementById('painelConfigTI').classList.remove('oculto');
    try {
      const dados = await fetchJson('/api/config/emails');
      document.getElementById('inputEmailTI').value = dados.email_ti;
    } catch {}
  });

  document.getElementById('btnFecharConfig').addEventListener('click', () => {
    document.getElementById('painelConfigTI').classList.add('oculto');
  });

  document.getElementById('btnSalvarEmailTI').addEventListener('click', async () => {
    const email = document.getElementById('inputEmailTI').value.trim();
    const fb = document.getElementById('feedbackConfigTI');

    try {
      await fetchJson('/api/config/email-ti', {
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
});

async function carregarPendentes() {
  const lista = document.getElementById('listaPendentes');
  const subtitulo = document.getElementById('painel-subtitulo');

  lista.innerHTML = '<p style="color:#aaa;padding:20px 0 8px 0;">Carregando...</p>';

  try {
    const itens = await fetchJson('/api/pendentes-lista');

    subtitulo.textContent = itens.length === 0
      ? 'Nenhuma solicitacao pendente.'
      : `${itens.length} solicitacao${itens.length !== 1 ? 'oes' : ''} aguardando preenchimento`;

    if (itens.length === 0) {
      lista.innerHTML = `
        <div class="estado-vazio">
          <div class="vazio-icone">OK</div>
          <p>Nenhuma solicitacao pendente no momento.</p>
          <p style="margin-top:6px;font-size:0.82rem;">Aguarde o RH cadastrar novos colaboradores.</p>
        </div>`;
      return;
    }

    lista.innerHTML = itens.map(item => `
      <div class="termo-card">
        <div class="termo-card-info">
          <div class="termo-card-nome">${escHtml(item.colaborador.nome)}</div>
          <div class="termo-card-cargo">${escHtml(item.colaborador.cargo)}</div>
          <div class="termo-card-meta">
            CPF: ${escHtml(item.colaborador.cpf)}
            &nbsp;·&nbsp;
            Solicitado em: ${formatarDataCurta(item.criadoEm)}
          </div>
        </div>
        <div class="termo-card-lado">
          <span class="badge-status badge-ti">Aguardando TI</span>
          <a href="/ti/${escHtml(item.id)}" class="btn-primario btn-preencher">
            Preencher Equipamentos
          </a>
        </div>
      </div>`
    ).join('');
  } catch {
    lista.innerHTML = '<p style="color:#e53935;padding:20px 0;">Erro ao carregar. Verifique a conexao.</p>';
    subtitulo.textContent = 'Erro ao carregar';
  }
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
