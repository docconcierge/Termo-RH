const $ = id => document.getElementById(id);
const partes = location.pathname.split('/').filter(Boolean);
const id = partes[1] || '';
const token = partes[2] || '';
let contexto;
let desenhou = false;

function mostrarErro(mensagem) {
  $('carregando').hidden = true; $('conteudo').hidden = true; $('erro').hidden = false;
  $('mensagemErro').textContent = mensagem;
}

function iniciarCanvas() {
  const canvas = $('assinatura'); const ctx = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  canvas.width = rect.width * dpr; canvas.height = rect.height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.strokeStyle = '#102b68'; ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  let desenhando = false;
  const pos = e => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  canvas.addEventListener('pointerdown', e => {
    e.preventDefault(); desenhando = true; canvas.setPointerCapture(e.pointerId);
    const p = pos(e); ctx.beginPath(); ctx.moveTo(p.x, p.y);
  });
  canvas.addEventListener('pointermove', e => {
    if (!desenhando) return; e.preventDefault(); desenhou = true; const p = pos(e); ctx.lineTo(p.x, p.y); ctx.stroke();
  });
  const parar = () => { desenhando = false; };
  canvas.addEventListener('pointerup', parar); canvas.addEventListener('pointercancel', parar);
  $('limpar').addEventListener('click', () => { ctx.clearRect(0, 0, canvas.width, canvas.height); desenhou = false; });
}

async function carregar() {
  try {
    if (!id || !token) throw new Error('O link de assinatura está incompleto.');
    const headers = { 'X-Documento-Token': token };
    const resposta = await fetch(`/assinar-documento/api/${encodeURIComponent(id)}`, { headers });
    const dados = await resposta.json();
    if (!resposta.ok) throw new Error(dados.erro || 'Este link não é válido.');
    contexto = dados;
    $('titulo').textContent = dados.titulo; $('signatario').textContent = dados.nome;
    const pdfResposta = await fetch(`/assinar-documento/api/${encodeURIComponent(id)}/arquivo`, { headers });
    if (!pdfResposta.ok) throw new Error('Não foi possível carregar o PDF.');
    const pdf = await pdfResposta.blob(); $('visualizador').src = URL.createObjectURL(pdf);
    $('carregando').hidden = true; $('conteudo').hidden = false; iniciarCanvas();
  } catch (error) { mostrarErro(error.message); }
}

$('enviar').addEventListener('click', async () => {
  $('erroEnvio').textContent = '';
  if (!desenhou) { $('erroEnvio').textContent = 'Assine no campo antes de continuar.'; return; }
  if (!$('confirmado').checked) { $('erroEnvio').textContent = 'Confirme que leu e concorda com o documento.'; return; }
  const botao = $('enviar'); botao.disabled = true; botao.textContent = 'Registrando assinatura…';
  try {
    const resposta = await fetch(`/assinar-documento/api/${encodeURIComponent(id)}/assinar`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Documento-Assinatura': '1' },
      body: JSON.stringify({ token, assinatura: $('assinatura').toDataURL('image/png'), confirmado: true })
    });
    const dados = await resposta.json();
    if (!resposta.ok) throw new Error(dados.erro || 'Não foi possível assinar.');
    $('conteudo').hidden = true; $('sucesso').hidden = false;
    $('mensagemSucesso').textContent = dados.emailEnviado
      ? 'O RH e você receberão o PDF assinado por e-mail.'
      : 'A assinatura foi registrada. O RH poderá baixar o PDF assinado no Central RH.';
  } catch (error) { $('erroEnvio').textContent = error.message; botao.disabled = false; botao.textContent = 'Confirmar e assinar'; }
});

carregar();
