// Listas fechadas usadas na validação, no formulário público e no painel do RH.
const TIPO_SUGESTAO = 'sugestao';
const TIPOS = {
  assedio_moral: 'Assédio moral',
  assedio_sexual: 'Assédio sexual',
  discriminacao: 'Discriminação',
  violencia: 'Violência',
  sobrecarga: 'Sobrecarga',
  condicoes_inadequadas: 'Condições inadequadas',
  outros: 'Outros',
  [TIPO_SUGESTAO]: 'Sugestão de Melhoria'
};
const IMPACTOS = { baixo: 'Baixo', medio: 'Médio', alto: 'Alto' };
const STATUS = {
  recebido: 'Recebido',
  em_analise: 'Em análise',
  em_apuracao: 'Em apuração',
  concluido: 'Concluído',
  arquivado: 'Arquivado'
};
const STATUS_ENCERRADOS = ['concluido', 'arquivado'];
const MAX_ANEXOS = 5;
const MAX_BYTES_ANEXO = 10 * 1024 * 1024;

module.exports = { TIPOS, TIPO_SUGESTAO, IMPACTOS, STATUS, STATUS_ENCERRADOS, MAX_ANEXOS, MAX_BYTES_ANEXO };
