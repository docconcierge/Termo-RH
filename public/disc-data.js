(function (root, factory) {
  const data = factory();
  if (typeof module === 'object' && module.exports) module.exports = data;
  else root.DISC_DATA = data;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const grupos = [
    [['Contido, desconfiado e socialmente distante','C'],['Confiante, ousado e corajoso','D'],['Discreto, reservado e comedido','S'],['Contagiante, encantador e sorridente','I']],
    [['Diplomático, receptivo e amigável','S'],['Sou “alma da festa”, gosto de me divertir e estar com pessoas','I'],['Quieto, formal e introspectivo','C'],['Aguerrido, aventureiro e empreendedor','D']],
    [['Iniciador, pioneiro e proativo','D'],['Criativo, cooperador e eloquente','I'],['Executor, centralizador e racional','C'],['Planejador, pensativo e membro de equipe','S']],
    [['Rápido, impaciente e ansioso','D'],['Comunicativo, articulador e relacional','I'],['Tranquilo, equilibrado e constante','S'],['Regrado, caprichoso e lógico','C']],
    [['Sistemático, concentrado e rígido','C'],['Persuasivo e convincente','I'],['Obediente, gosto de seguir as regras','S'],['Vigoroso, cheio de energia e persistente','D']],
    [['Brincalhão, carismático, bem-quisto pelas pessoas','I'],['Inquieto, não consigo descansar e relaxar','D'],['Calmo, sereno e sóbrio','S'],['Moderado, tímido e receoso','C']],
    [['Nervoso, intenso, por vezes agressivo','D'],['Despreocupado, leve e sociável','I'],['Preocupado, cuidadoso e calculista','C'],['Sentimental e emotivo','S']],
    [['Otimista, entusiasta e incentivador','I'],['Competitivo, desafiador, gosto sempre de vencer','D'],['Analítico, gosto de dados e informações precisas','C'],['Prestativo, pronto para ajudar','S']],
    [['Conversador, falante, às vezes perco o foco','I'],['Atencioso e bom ouvinte','S'],['Disciplinado, minucioso e exigente','C'],['Objetivo, focado e determinado','D']],
    [['Sincero, franco e sem “papas na língua”','D'],['Tranquilo, exato e preciso','C'],['Ponderado, estável e paciente','S'],['Influente, mente aberta e cordial','I']],
    [['Gosto de tempo para decidir','S'],['Impulsivo, espontâneo e instintivo','I'],['Seguro ao tomar decisões, firme e autoconfiante','D'],['Detalhista, cauteloso ao tomar decisões','C']],
    [['Me irrito com facilidade','D'],['Divertido, bem-humorado e barulhento','I'],['Tolerante, demoro para me irritar','S'],['Diplomático, debato com base em fatos','C']],
    [['Direto, sem rodeios','D'],['Conservador, frio e autocontrolado','C'],['Consistente, devagar e prudente','S'],['Exagerado, empolgado e expressivo','I']],
    [['Inovador, gosto de tentar fazer diferente','D'],['Vaidoso, desinibido e expansivo','I'],['Tradicional, gosto de previsibilidade','S'],['Perfeccionista, organizado e rigoroso','C']]
  ].map((grupo, gi) => grupo.map((item, ii) => ({ id: `${gi}-${ii}`, texto: item[0], fator: item[1] })));

  const perfis = {
    D: { nome: 'Dominância', cor: '#e53935', resumo: 'Ação, desafios, objetividade e busca por resultados.' },
    I: { nome: 'Influência', cor: '#f9a825', resumo: 'Comunicação, entusiasmo, relacionamentos e persuasão.' },
    S: { nome: 'Estabilidade', cor: '#43a047', resumo: 'Cooperação, paciência, empatia e busca por harmonia.' },
    C: { nome: 'Conformidade', cor: '#1e88e5', resumo: 'Qualidade, precisão, organização e respeito a processos.' }
  };
  return { grupos, perfis };
});
