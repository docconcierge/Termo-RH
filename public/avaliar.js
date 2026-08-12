// ============================================================
// avaliar.js — Página de assinatura da avaliação semestral
// ============================================================

const id = window.location.pathname.split('/avaliar/')[1];

// ============================================================
// Carrega os dados da avaliação ao abrir a página
// ============================================================
document.addEventListener('DOMContentLoaded', async () => {
  try {
    const res = await fetch(`/api/avaliacao/${id}`);
    const dados = await res.json();

    if (!res.ok) {
      mostrarTelaErro(dados.erro);
      return;
    }

    // Preenche o card do colaborador
    document.getElementById('colNome').textContent    = dados.colaborador.nome;
    document.getElementById('colCargo').textContent   = dados.colaborador.cargo;
    document.getElementById('colPeriodo').textContent = dados.periodo;

    // Carrega o documento completo no iframe
    document.getElementById('iframeDoc').src = `/api/avaliacao/${id}/documento`;

    // Torna a tela visível ANTES de iniciar o canvas —
    // o canvas precisa estar visível para calcular seu tamanho corretamente
    document.getElementById('telaCarregando').classList.add('oculto');
    document.getElementById('telaFormulario').classList.remove('oculto');

    iniciarCanvas();

  } catch {
    mostrarTelaErro('Não foi possível carregar a avaliação. Verifique sua conexão.');
  }
});

// ============================================================
// Canvas de assinatura — suporte a mouse e toque (celular)
// ============================================================
function iniciarCanvas() {
  const canvas = document.getElementById('canvasAssinatura');
  const ctx    = canvas.getContext('2d');

  // Ajusta a resolução interna do canvas ao tamanho real exibido
  function ajustarTamanho() {
    const rect = canvas.getBoundingClientRect();
    canvas.width  = rect.width  * window.devicePixelRatio;
    canvas.height = rect.height * window.devicePixelRatio;
    ctx.scale(window.devicePixelRatio, window.devicePixelRatio);
    ctx.strokeStyle = '#1a237e';
    ctx.lineWidth   = 2.5;
    ctx.lineCap     = 'round';
    ctx.lineJoin    = 'round';
  }

  ajustarTamanho();
  window.addEventListener('resize', ajustarTamanho);

  let desenhando = false;

  function posicao(e) {
    const rect = canvas.getBoundingClientRect();
    const src  = e.touches ? e.touches[0] : e;
    return {
      x: src.clientX - rect.left,
      y: src.clientY - rect.top
    };
  }

  function iniciar(e) {
    e.preventDefault();
    desenhando = true;
    canvas.classList.add('assinando');
    const p = posicao(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  }

  function desenhar(e) {
    if (!desenhando) return;
    e.preventDefault();
    const p = posicao(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }

  function parar(e) {
    e.preventDefault();
    desenhando = false;
  }

  // Eventos de mouse
  canvas.addEventListener('mousedown',  iniciar);
  canvas.addEventListener('mousemove',  desenhar);
  canvas.addEventListener('mouseup',    parar);
  canvas.addEventListener('mouseleave', parar);

  // Eventos de toque (celular / tablet)
  canvas.addEventListener('touchstart', iniciar,  { passive: false });
  canvas.addEventListener('touchmove',  desenhar, { passive: false });
  canvas.addEventListener('touchend',   parar,    { passive: false });

  // Botão limpar
  document.getElementById('btnLimpar').addEventListener('click', () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    canvas.classList.remove('assinando');
  });
}

// Retorna true se o canvas estiver vazio (nenhum traço)
function canvasVazio() {
  const canvas = document.getElementById('canvasAssinatura');
  const ctx    = canvas.getContext('2d');
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  return !pixels.some(canal => canal !== 0);
}

// ============================================================
// Envio da assinatura
// ============================================================
document.getElementById('btnAssinar').addEventListener('click', async () => {
  const btnAssinar = document.getElementById('btnAssinar');

  if (canvasVazio()) {
    mostrarFeedback('erro', 'Por favor, assine no campo antes de confirmar.');
    return;
  }

  if (!document.getElementById('chkConfirmar').checked) {
    mostrarFeedback('erro', 'Marque a caixa de confirmação para continuar.');
    return;
  }

  btnAssinar.disabled    = true;
  btnAssinar.textContent = 'Enviando...';
  ocultarFeedback();

  // Exporta o canvas como imagem PNG em base64
  const canvas           = document.getElementById('canvasAssinatura');
  const assinaturaImagem = canvas.toDataURL('image/png');

  try {
    const res = await fetch(`/confirmar-avaliacao/${id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assinaturaImagem })
    });

    const dados = await res.json();

    if (!res.ok) throw new Error(dados.erro || 'Erro desconhecido.');

    if (dados.pdf) {
      baixarPDF(dados.pdf, dados.nomeArquivo);
    }

    document.getElementById('telaFormulario').classList.add('oculto');
    document.getElementById('telaSucesso').classList.remove('oculto');

  } catch (error) {
    mostrarFeedback('erro', '❌ ' + error.message);
    btnAssinar.disabled    = false;
    btnAssinar.textContent = 'Confirmar e Assinar';
  }
});

// ============================================================
// Funções auxiliares
// ============================================================

function mostrarTelaErro(mensagem) {
  document.getElementById('telaCarregando').classList.add('oculto');
  document.getElementById('msgErro').textContent = mensagem;
  document.getElementById('telaErro').classList.remove('oculto');
}

function mostrarFeedback(tipo, mensagem) {
  const el = document.getElementById('feedback');
  el.className = `feedback ${tipo}`;
  el.textContent = mensagem;
  el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function ocultarFeedback() {
  document.getElementById('feedback').className = 'feedback oculto';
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
