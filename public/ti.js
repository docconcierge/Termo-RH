const id = window.location.pathname.split('/ti/')[1];

document.addEventListener('DOMContentLoaded', async () => {
  try {
    const dados = await fetchJson(`/api/pendente/${id}`);

    preencherDadosColaborador(dados.colaborador);
    adicionarEquipamento();

    document.getElementById('telaCarregando').classList.add('oculto');
    document.getElementById('telaFormulario').classList.remove('oculto');
  } catch (error) {
    mostrarTelaErro('Nao foi possivel carregar a solicitacao. Verifique a conexao.');
  }
});

function preencherDadosColaborador(c) {
  document.getElementById('roNome').textContent = c.nome;
  document.getElementById('roCargo').textContent = c.cargo;
  document.getElementById('roCpf').textContent = c.cpf;
  document.getElementById('roTelefone').textContent = c.telefone || '-';
  document.getElementById('emailColaborador').value = c.email || '';
}

function adicionarEquipamento() {
  const tbody = document.getElementById('corpoTabela');
  const tr = document.createElement('tr');

  tr.innerHTML = `
    <td>
      <select class="inp-descricao" required>
        <option value="">Selecione...</option>
        <option value="Notebook">Notebook</option>
        <option value="Celular / Smartphone">Celular / Smartphone</option>
        <option value="Tablet">Tablet</option>
        <option value="Desktop / CPU">Desktop / CPU</option>
        <option value="HD Externo">HD Externo</option>
        <option value="Headset">Headset</option>
        <option value="Webcam">Webcam</option>
        <option value="Nobreak">Nobreak</option>
        <option value="Impressora">Impressora</option>
        <option value="Outro">Outro</option>
      </select>
    </td>
    <td>
      <input type="text" class="inp-marca" placeholder="Dell">
    </td>
    <td>
      <input type="text" class="inp-modelo" placeholder="Inspiron 15">
    </td>
    <td>
      <input type="text" class="inp-patrimonio" placeholder="001">
    </td>
    <td>
      <select class="inp-condicao">
        <option value="Novo">Novo</option>
        <option value="Bom">Bom</option>
        <option value="Regular">Regular</option>
        <option value="Danificado">Danificado</option>
      </select>
    </td>
    <td>
      <input type="text" class="inp-observacao" placeholder="Entregue em 01/01/2024">
    </td>
    <td>
      <button type="button" class="btn-remover" onclick="this.closest('tr').remove()" title="Remover">
        X
      </button>
    </td>
  `;

  tbody.appendChild(tr);
}

document.getElementById('btnAdicionar').addEventListener('click', adicionarEquipamento);

document.getElementById('formularioTI').addEventListener('submit', async function (e) {
  e.preventDefault();

  const btnGerar = document.getElementById('btnGerar');
  const linhas = document.querySelectorAll('#corpoTabela tr');
  const email = document.getElementById('emailColaborador').value.trim();
  const equipamentos = [];

  if (!email) {
    mostrarFeedback('erro', 'Informe o e-mail do colaborador.');
    return;
  }

  for (const linha of linhas) {
    const descricao = linha.querySelector('.inp-descricao').value.trim();
    if (!descricao) continue;

    equipamentos.push({
      descricao,
      marca: linha.querySelector('.inp-marca').value.trim(),
      modelo: linha.querySelector('.inp-modelo').value.trim(),
      patrimonio: linha.querySelector('.inp-patrimonio').value.trim(),
      condicao: linha.querySelector('.inp-condicao').value,
      observacao: linha.querySelector('.inp-observacao').value.trim()
    });
  }

  if (equipamentos.length === 0) {
    mostrarFeedback('erro', 'Adicione pelo menos um equipamento com descricao.');
    return;
  }

  btnGerar.disabled = true;
  btnGerar.textContent = 'Gerando...';
  ocultarFeedback();

  try {
    const res = await fetch(`/gerar-termos/${id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, equipamentos })
    });

    const dados = await res.json();

    if (!res.ok) throw new Error(dados.erro || 'Erro desconhecido.');

    baixarPDF(dados.pdf, dados.nomeArquivo);

    document.getElementById('telaFormulario').classList.add('oculto');
    document.getElementById('msgSucesso').textContent = dados.mensagem;

    const blocoLink = document.getElementById('blocoLinkAssinatura');
    if (blocoLink && dados.linkAssinatura) {
      document.getElementById('linkAssinatura').value = dados.linkAssinatura;
      blocoLink.classList.remove('oculto');
    }

    document.getElementById('telaSucesso').classList.remove('oculto');
  } catch (error) {
    mostrarFeedback('erro', error.message);
    btnGerar.disabled = false;
    btnGerar.textContent = 'Gerar Termo e Enviar por E-mail';
  }
});

function mostrarTelaErro(mensagem) {
  document.getElementById('telaCarregando').classList.add('oculto');
  document.getElementById('msgErro').textContent = mensagem;
  document.getElementById('telaErro').classList.remove('oculto');
}

function mostrarFeedback(tipo, mensagem) {
  const el = document.getElementById('feedback');
  el.className = `feedback ${tipo}`;
  el.textContent = mensagem;
}

function ocultarFeedback() {
  document.getElementById('feedback').className = 'feedback oculto';
}

function copiarLinkAssinatura() {
  const input = document.getElementById('linkAssinatura');
  input.select();
  navigator.clipboard.writeText(input.value);
}

function baixarPDF(base64, nomeArquivo) {
  const binario = atob(base64);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = nomeArquivo;
  link.click();
  URL.revokeObjectURL(url);
}

async function fetchJson(url, options) {
  const response = await fetch(url, options);
  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.erro || 'Erro ao carregar dados.');
  }

  return data;
}
