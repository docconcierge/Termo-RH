const idDisc = location.pathname.split('/').filter(Boolean).pop();
const form = document.getElementById('formDisc');

async function iniciar() {
  try {
    const res = await fetch(`/api/disc/${idDisc}`); const data = await res.json();
    if (!res.ok) throw new Error(data.erro || 'Não foi possível carregar o questionário.');
    document.getElementById('cabecalhoDisc').textContent = `${data.colaborador.nome} · ${data.colaborador.cargo}`;
    if (data.respondidoEm) return mostrarResultado(data.resultado, data.perfis, data.respondidoEm);
    renderizarGrupos(data.grupos); form.classList.remove('oculto');
  } catch (e) { const el = document.getElementById('erroDisc'); el.textContent = e.message; el.classList.remove('oculto'); }
}

function renderizarGrupos(grupos) {
  document.getElementById('gruposDisc').innerHTML = grupos.map((grupo, gi) => `<section class="secao disc-bloco"><h2>Bloco ${gi + 1} <span class="disc-progresso" id="status-${gi}">0 de 4</span></h2>${grupo.map((frase, ii) => `<div class="disc-frase"><label for="nota-${gi}-${ii}">${frase.texto}</label><select id="nota-${gi}-${ii}" data-grupo="${gi}" required><option value="">Nota</option><option>0</option><option>1</option><option>2</option><option>3</option></select></div>`).join('')}</section>`).join('');
  document.querySelectorAll('.disc-frase select').forEach(s => s.addEventListener('change', () => validarGrupo(Number(s.dataset.grupo), true)));
}

function validarGrupo(gi, limparRepetida) {
  const selects = [...document.querySelectorAll(`[data-grupo="${gi}"]`)];
  const escolhido = selects.filter(s => s.value);
  if (limparRepetida && escolhido.length > 1) {
    const atual = document.activeElement;
    const repetido = escolhido.find(s => s !== atual && s.value === atual.value);
    if (repetido) repetido.value = '';
  }
  const valores = selects.map(s => s.value).filter(Boolean);
  const completo = valores.length === 4 && new Set(valores).size === 4;
  const status = document.getElementById(`status-${gi}`); status.textContent = completo ? 'Completo' : `${valores.length} de 4`; status.classList.toggle('completo', completo);
  return completo;
}

form.addEventListener('submit', async e => {
  e.preventDefault();
  const grupos = [...document.querySelectorAll('.disc-bloco')];
  const invalido = grupos.findIndex((_, gi) => !validarGrupo(gi, false));
  if (invalido >= 0) { document.querySelectorAll('.disc-bloco')[invalido].scrollIntoView({ behavior: 'smooth' }); return alert(`Complete o bloco ${invalido + 1} usando cada nota uma única vez.`); }
  const respostas = grupos.map((_, gi) => [...document.querySelectorAll(`[data-grupo="${gi}"]`)].map(s => Number(s.value)));
  const btn = document.getElementById('enviarDisc'); btn.disabled = true; btn.textContent = 'Calculando resultado...';
  try {
    const res = await fetch(`/api/disc/${idDisc}/respostas`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ respostas }) }); const data = await res.json();
    if (!res.ok) throw new Error(data.erro || 'Erro ao enviar respostas.');
    form.classList.add('oculto'); mostrarResultado(data.resultado, data.perfis, new Date().toISOString()); window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (err) { alert(err.message); btn.disabled = false; btn.textContent = 'Finalizar questionário'; }
});

function mostrarResultado(resultado, perfis, data) {
  const el = document.getElementById('resultadoDisc'); const principal = perfis[resultado.perfilPrincipal];
  el.innerHTML = `<section class="secao disc-resultado"><p class="disc-concluido">Questionário concluído em ${new Date(data).toLocaleDateString('pt-BR')}</p><h2>Seu perfil predominante: ${resultado.perfilPrincipal} — ${principal.nome}</h2><p>${principal.resumo}</p><div class="disc-grafico">${['D','I','S','C'].map(f => `<div class="disc-barra-linha"><div><strong>${f}</strong><span>${perfis[f].nome}</span></div><div class="disc-trilho"><span style="width:${resultado.percentuais[f]}%;background:${perfis[f].cor}"></span></div><b>${resultado.percentuais[f]}%</b></div>`).join('')}</div><p class="texto-apoio">O DISC indica tendências comportamentais, não capacidade, caráter ou diagnóstico psicológico. Todas as pessoas apresentam os quatro fatores em diferentes intensidades.</p></section>`;
  el.classList.remove('oculto');
}

iniciar();
