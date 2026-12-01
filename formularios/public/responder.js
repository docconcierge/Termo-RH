const $ = id => document.getElementById(id);
const partes = location.pathname.split('/').filter(Boolean);
const id = partes[1] || '';
const token = partes[2] || '';

function adicionarOpcao(grupo, pergunta, valor, tipo) {
  const label = document.createElement('label');
  const input = document.createElement('input'); input.type = tipo; input.name = pergunta.id; input.value = valor;
  input.required = tipo === 'radio' && pergunta.obrigatoria;
  label.append(input, document.createTextNode(valor)); grupo.append(label);
}

function desenharPergunta(pergunta, indice) {
  const field = document.createElement('fieldset'); field.className = 'pergunta';
  const legend = document.createElement('legend'); legend.textContent = `${indice + 1}. ${pergunta.texto}${pergunta.obrigatoria ? ' *' : ''}`; field.append(legend);
  if (pergunta.tipo === 'curta' || pergunta.tipo === 'longa') {
    const input = document.createElement(pergunta.tipo === 'curta' ? 'input' : 'textarea');
    if (pergunta.tipo === 'curta') { input.type = 'text'; input.maxLength = 500; }
    else { input.rows = 5; input.maxLength = 5000; }
    input.dataset.pergunta = pergunta.id; input.required = pergunta.obrigatoria; field.append(input);
  } else if (pergunta.tipo === 'unica' || pergunta.tipo === 'multipla') {
    for (const opcao of pergunta.opcoes) adicionarOpcao(field, pergunta, opcao, pergunta.tipo === 'unica' ? 'radio' : 'checkbox');
  } else if (pergunta.tipo === 'simnao') {
    adicionarOpcao(field, pergunta, 'sim', 'radio'); adicionarOpcao(field, pergunta, 'nao', 'radio');
  } else if (pergunta.tipo === 'nota') {
    const select = document.createElement('select'); select.dataset.pergunta = pergunta.id; select.required = pergunta.obrigatoria;
    select.add(new Option('Selecione uma nota', ''));
    for (let nota = 1; nota <= 5; nota++) select.add(new Option(String(nota), String(nota)));
    field.append(select);
  }
  field.dataset.tipo = pergunta.tipo; field.dataset.id = pergunta.id; field.dataset.obrigatoria = String(pergunta.obrigatoria);
  return field;
}

async function iniciar() {
  try {
    if (!id) throw new Error('Link inválido.');
    const url = `/formularios/api/${encodeURIComponent(id)}`;
    const resposta = await fetch(url, token ? { headers: { 'X-Formularios-Token': token } } : {});
    const dados = await resposta.json();
    if (!resposta.ok) throw new Error(dados.erro || 'Não foi possível abrir o formulário.');
    $('titulo').textContent = dados.titulo; $('descricao').textContent = dados.descricao;
    $('privacidade').textContent = dados.anonimo
      ? 'Este formulário é anônimo. Seu nome e e-mail não serão registrados junto das respostas.'
      : 'Este formulário é identificado. O RH verá seu nome e e-mail junto das respostas.';
    $('resposta').replaceChildren(...dados.perguntas.map(desenharPergunta));
    const enviar = document.createElement('button'); enviar.type = 'submit'; enviar.textContent = 'Enviar respostas'; $('resposta').append(enviar);
    $('resposta').hidden = false;
    $('resposta').addEventListener('submit', async evento => {
      evento.preventDefault(); $('estado').textContent = ''; enviar.disabled = true;
      const respostas = {};
      for (const field of document.querySelectorAll('.pergunta')) {
        const perguntaId = field.dataset.id;
        if (field.dataset.tipo === 'multipla') respostas[perguntaId] = [...field.querySelectorAll('input:checked')].map(el => el.value);
        else if (field.dataset.tipo === 'unica' || field.dataset.tipo === 'simnao') respostas[perguntaId] = field.querySelector('input:checked')?.value || '';
        else respostas[perguntaId] = field.querySelector('[data-pergunta]')?.value || '';
      }
      try {
        const enviada = await fetch(`/formularios/api/${encodeURIComponent(id)}/respostas`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Formularios-Publico': '1' },
          body: JSON.stringify({ token, respostas })
        });
        const resultado = await enviada.json();
        if (!enviada.ok) throw new Error(resultado.erro || 'Não foi possível enviar.');
        $('resposta').hidden = true; $('privacidade').hidden = true; $('estado').textContent = 'Resposta enviada. Obrigado!';
      } catch (error) { $('estado').textContent = error.message; enviar.disabled = false; }
    });
  } catch (error) { $('estado').textContent = error.message; }
}

iniciar();
