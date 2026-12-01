const { TIPOS, TIPO_SUGESTAO, IMPACTOS, MAX_BYTES_ANEXO } = require('./opcoes');

class ErroCanal extends Error {
  constructor(mensagem, status = 400) {
    super(mensagem);
    this.status = status;
  }
}

function texto(valor, campo, max, obrigatorio = false) {
  if (valor !== undefined && valor !== null && typeof valor !== 'string') {
    throw new ErroCanal(`${campo}: valor inválido.`);
  }
  const limpo = (valor || '').trim();
  if (obrigatorio && !limpo) throw new ErroCanal(`${campo}: preenchimento obrigatório.`);
  if (limpo.length > max) throw new ErroCanal(`${campo}: máximo de ${max} caracteres.`);
  return limpo;
}

function chaveDe(lista, valor, campo) {
  if (typeof valor !== 'string' || !Object.hasOwn(lista, valor)) {
    throw new ErroCanal(`${campo}: selecione uma opção válida.`);
  }
  return valor;
}

function dataOpcional(valor) {
  const data = texto(valor, 'Data do ocorrido', 10);
  if (!data) return '';
  const interpretada = new Date(`${data}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || Number.isNaN(interpretada.getTime())
    || interpretada.toISOString().slice(0, 10) !== data) {
    throw new ErroCanal('Data do ocorrido: data inválida.');
  }
  // Tolerância de um dia por causa da diferença de fuso entre servidor e navegador.
  if (interpretada.getTime() > Date.now() + 24 * 3600 * 1000) {
    throw new ErroCanal('Data do ocorrido: não pode ser futura.');
  }
  return data;
}

function validarRelato(corpo) {
  const dados = corpo && typeof corpo === 'object' ? corpo : {};
  if (typeof dados.anonimo !== 'boolean') throw new ErroCanal('Identificação: selecione uma opção.');

  // Em relato anônimo o e-mail é descartado mesmo que o cliente o envie.
  const email = dados.anonimo ? '' : texto(dados.email, 'E-mail', 254, true).toLowerCase();
  if (email && !/^[^\s@<>",;:]+@[^\s@<>",;:]+\.[^\s@<>",;:]+$/.test(email)) {
    throw new ErroCanal('E-mail: formato inválido.');
  }

  const tipo = chaveDe(TIPOS, dados.tipo, 'Tipo de relato');
  const sugestao = tipo === TIPO_SUGESTAO;

  return {
    anonimo: dados.anonimo,
    email,
    tipo,
    descricao: texto(dados.descricao, 'Descrição', 5000, true),
    dataOcorrido: sugestao ? '' : dataOpcional(dados.dataOcorrido),
    local: sugestao ? '' : texto(dados.local, 'Local ou departamento', 150),
    pessoas: sugestao ? '' : texto(dados.pessoas, 'Pessoas envolvidas', 500),
    area: sugestao ? texto(dados.area, 'Área relacionada', 150) : '',
    processo: sugestao ? texto(dados.processo, 'Processo / tema', 200) : '',
    impacto: sugestao && dados.impacto ? chaveDe(IMPACTOS, dados.impacto, 'Impacto esperado') : ''
  };
}

const FORMATOS = [
  { extensoes: ['pdf'], mime: 'application/pdf', bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] },
  { extensoes: ['jpg', 'jpeg'], mime: 'image/jpeg', bytes: [0xff, 0xd8, 0xff] },
  { extensoes: ['png'], mime: 'image/png', bytes: [0x89, 0x50, 0x4e, 0x47] },
  { extensoes: ['doc'], mime: 'application/msword', bytes: [0xd0, 0xcf, 0x11, 0xe0] },
  {
    extensoes: ['docx'],
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    bytes: [0x50, 0x4b, 0x03, 0x04]
  }
];

// O arquivo é aceito apenas quando a extensão e o conteúdo real concordam.
function validarAnexo(nomeCodificado, conteudo) {
  if (!Buffer.isBuffer(conteudo) || !conteudo.length) throw new ErroCanal('Anexo vazio ou inválido.');
  if (conteudo.length > MAX_BYTES_ANEXO) throw new ErroCanal('Cada arquivo pode ter até 10 MB.', 413);

  let nome = '';
  try { nome = decodeURIComponent(String(nomeCodificado || '')); } catch { /* recusado abaixo */ }
  nome = nome.replace(/[^\p{L}\p{N} ._()-]/gu, '_').trim();
  const extensao = nome.includes('.') ? nome.split('.').pop().toLowerCase() : '';
  const formato = FORMATOS.find(item => item.extensoes.includes(extensao)
    && item.bytes.every((byte, i) => conteudo[i] === byte));
  if (!formato) throw new ErroCanal('Formato não aceito. Use PDF, JPG, PNG, DOC ou DOCX.', 415);

  const base = nome.slice(0, -(extensao.length + 1)).slice(0, 100) || 'anexo';
  return { nome: `${base}.${extensao}`, mime: formato.mime, conteudo };
}

module.exports = { ErroCanal, texto, chaveDe, validarRelato, validarAnexo };
