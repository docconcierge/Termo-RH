const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const { criarBanco } = require('../canal/banco');
const { criarAppPublico } = require('../canal/publico');
const { criarPainel } = require('../canal/painel');

const SENHA = 'senha-de-teste-123';
const PDF = Buffer.from('%PDF-1.4 teste');

function montar(t, senha = SENHA) {
  const banco = criarBanco(':memory:');
  const avisos = [];
  const notificacoes = new Proxy({}, { get: (_, nome) => (...args) => avisos.push([nome, ...args]) });
  const painelRouter = criarPainel({ banco, notificacoes, usuario: 'rh', senha });
  const interno = express().use('/rh/canal', painelRouter);
  const [pub, int] = [criarAppPublico({ banco, notificacoes }), interno].map(a => a.listen(0));
  t.after(() => {
    for (const s of [pub, int]) { s.close(); s.closeAllConnections(); }
    banco.fechar();
  });
  const urlPub = `http://localhost:${pub.address().port}`;
  const urlInt = `http://localhost:${int.address().port}/rh/canal/api`;
  const post = (url, corpo, headers = {}) => fetch(url, {
    method: 'POST', headers: { 'X-Canal': '1', 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(corpo)
  });
  const anexar = (cred, nome, corpo) => fetch(`${urlPub}/api/anexos`, {
    method: 'POST',
    body: corpo,
    headers: {
      'X-Canal': '1', 'Content-Type': 'application/octet-stream',
      'X-Protocolo': cred.protocolo, 'X-Chave': cred.chave, 'X-Nome-Arquivo': nome
    }
  });
  const criar = async extra => (await post(`${urlPub}/api/relatos`,
    { anonimo: true, tipo: 'outros', descricao: 'texto secreto', ...extra })).json();
  const entrar = async () => {
    const r = await post(`${urlInt}/login`, { usuario: 'rh', senha });
    return { Cookie: r.headers.get('set-cookie').split(';')[0] };
  };
  return { banco, avisos, painelRouter, urlPub, urlInt, post, anexar, criar, entrar };
}

test('relato anônimo descarta e-mail e campos internos enviados pelo cliente', async t => {
  const c = montar(t);
  await c.criar({ email: 'a@b.com', status: 'arquivado', lido: 1, id: 'x' });
  const [linha] = c.banco.listarRelatos({ limite: 9 });
  const relato = c.banco.buscarRelato(linha.id);
  assert.equal(relato.email, '');
  assert.equal(relato.status, 'recebido');
  assert.deepEqual(c.avisos.map(a => a[0]), ['novoRelato']);
  assert.ok(!JSON.stringify(c.avisos).includes('secreto'));
  assert.ok(!Object.keys(relato).some(k => /^ip|_ip|agent/i.test(k)));
});

test('relato identificado exige e-mail válido e recebe confirmação', async t => {
  const c = montar(t);
  for (const email of ['', 'invalido', 'a@b.com\nBcc: x@y.com', 'a@b.com,c@d.com']) {
    const r = await c.post(`${c.urlPub}/api/relatos`, { anonimo: false, email, tipo: 'outros', descricao: 'x' });
    assert.equal(r.status, 400);
  }
  await c.criar({ anonimo: false, email: 'a@b.com' });
  assert.ok(c.avisos.some(a => a[0] === 'confirmarRelator' && a[1] === 'a@b.com'));
});

test('payload inválido é rejeitado', async t => {
  const c = montar(t);
  const base = { anonimo: true, tipo: 'outros', descricao: 'x' };
  for (const ruim of [{ tipo: 'constructor' }, { tipo: '' }, { descricao: '' }, { descricao: 'x'.repeat(5001) },
    { descricao: { a: 1 } }, { anonimo: 'sim' }, { dataOcorrido: '2026-02-31' }, { dataOcorrido: '2999-01-01' },
    { tipo: 'sugestao', impacto: 'zzz' }]) {
    const r = await c.post(`${c.urlPub}/api/relatos`, { ...base, ...ruim });
    assert.equal(r.status, 400, JSON.stringify(ruim).slice(0, 60));
  }
});

test('acompanhamento exige a chave do próprio relato e nunca expõe notas internas', async t => {
  const c = montar(t);
  const [a, b] = [await c.criar(), await c.criar()];
  const ler = cred => c.post(`${c.urlPub}/api/acompanhar`, cred);
  const errada = await ler({ protocolo: a.protocolo, chave: b.chave });
  const inexistente = await ler({ protocolo: 'CEE-2026-AAAAAA', chave: b.chave });
  assert.equal(errada.status, 404);
  assert.equal(inexistente.status, 404);
  assert.deepEqual(await errada.json(), await inexistente.json());
  assert.equal((await ler({ protocolo: a.protocolo })).status, 404);
  const alheia = await c.post(`${c.urlPub}/api/mensagens`, { protocolo: a.protocolo, chave: b.chave, texto: 'x' });
  assert.equal(alheia.status, 404);

  const relato = c.banco.autenticarRelator(a.protocolo, a.chave);
  assert.equal(c.banco.listarMensagens(relato.id).length, 0);
  c.banco.adicionarMensagem(relato.id, 'nota', 'nota-sigilosa');
  c.banco.adicionarMensagem(relato.id, 'rh', 'resposta');
  const r = await ler({ protocolo: a.protocolo.toLowerCase(), chave: a.chave.replaceAll('-', '').toLowerCase() });
  const corpo = await r.text();
  assert.ok(corpo.includes('resposta') && !corpo.includes('nota-sigilosa') && !corpo.includes('chave'));
});

test('anexos: credencial, formato real, tamanho e quantidade', async t => {
  const c = montar(t);
  const [a, b] = [await c.criar(), await c.criar()];
  assert.equal((await c.anexar({ ...a, chave: b.chave }, 'x.pdf', PDF)).status, 404);
  assert.equal((await c.anexar(a, 'x.pdf', Buffer.from('<script>'))).status, 415);
  assert.equal((await c.anexar(a, 'x.html', PDF)).status, 415);
  assert.equal((await c.anexar(a, 'x.pdf', Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024)]))).status, 413);
  for (let i = 0; i < 5; i += 1) {
    assert.equal((await c.anexar(a, encodeURIComponent('../../evidência.pdf'), PDF)).status, 201);
  }
  assert.equal((await c.anexar(a, 'x.pdf', PDF)).status, 409);
  const relato = c.banco.autenticarRelator(a.protocolo, a.chave);
  assert.ok(!c.banco.listarAnexos(relato.id)[0].nome.includes('/'));
});

test('todas as rotas do painel, descobertas automaticamente, exigem sessão', async t => {
  const c = montar(t);
  const { protocolo, chave } = await c.criar();
  const { id } = c.banco.autenticarRelator(protocolo, chave);
  const rotas = c.painelRouter.stack.filter(l => l.route?.path.startsWith('/api/') && l.route.path !== '/api/login');
  assert.ok(rotas.length >= 6);
  for (const { route } of rotas) {
    for (const metodo of Object.keys(route.methods)) {
      for (const Cookie of ['', 'canal_sessao=falso']) {
        const r = await fetch(c.urlInt + route.path.slice(4).replace(':id', id).replace(':anexoId', 'x'),
          { method: metodo.toUpperCase(), headers: { 'X-Canal': '1', Cookie } });
        assert.equal(r.status, 401, `${metodo} ${route.path}`);
      }
    }
  }
  assert.equal(c.banco.buscarRelato(id).lido, 0);
});

test('painel: fluxo do RH, isolamento de anexo, encerramento e logout', async t => {
  const c = montar(t);
  const [a, b] = [await c.criar(), await c.criar({ tipo: 'sugestao' })];
  await c.anexar(a, 'x.pdf', PDF);
  const ra = c.banco.autenticarRelator(a.protocolo, a.chave);
  const rb = c.banco.autenticarRelator(b.protocolo, b.chave);
  const auth = await c.entrar();
  const get = caminho => fetch(c.urlInt + caminho, { headers: auth });

  const sugestoes = await (await get('/relatos?categoria=sugestao')).json();
  const denuncias = await (await get('/relatos?categoria=denuncia&status=recebido')).json();
  assert.deepEqual(sugestoes.itens.map(i => i.id), [rb.id]);
  assert.deepEqual(denuncias.itens.map(i => i.id), [ra.id]);
  assert.ok(!JSON.stringify(sugestoes).includes('secreto'));
  assert.equal((await get('/relatos?status=xx')).status, 400);
  const detalhe = await (await get(`/relatos/${ra.id}`)).json();
  assert.ok(!('chave_hash' in detalhe));
  assert.equal((await get(`/relatos/${rb.id}/anexos/${detalhe.anexos[0].id}`)).status, 404);
  const arquivo = await get(`/relatos/${ra.id}/anexos/${detalhe.anexos[0].id}`);
  assert.match(arquivo.headers.get('content-disposition'), /^attachment/);
  assert.deepEqual(Buffer.from(await arquivo.arrayBuffer()), PDF);

  const rota = `${c.urlInt}/relatos/${ra.id}`;
  assert.equal((await c.post(`${rota}/mensagens`, { autor: 'relator', texto: 'x' }, auth)).status, 400);
  assert.equal((await c.post(`${rota}/status`, { status: 'concluido' }, { ...auth, 'X-Canal': '' })).status, 403);
  assert.equal((await c.post(`${rota}/status`, { status: 'concluido' }, auth)).status, 200);
  assert.equal((await c.post(`${c.urlPub}/api/mensagens`, { ...a, texto: 'x' })).status, 409);
  assert.equal((await c.anexar(a, 'x.pdf', PDF)).status, 409);

  await c.post(`${c.urlInt}/logout`, {}, auth);
  assert.equal((await get('/relatos')).status, 401);
});

test('login: erro genérico e bloqueio por tentativas', async t => {
  const c = montar(t);
  const erros = [];
  for (let i = 0; i < 10; i += 1) {
    const r = await c.post(`${c.urlInt}/login`, i % 2 ? { usuario: 'rh', senha: 'x' } : { usuario: 'y', senha: SENHA });
    assert.equal(r.status, 401);
    erros.push((await r.json()).erro);
  }
  assert.equal(new Set(erros).size, 1);
  assert.equal((await c.post(`${c.urlInt}/login`, { usuario: 'rh', senha: SENHA })).status, 429);
});

test('login fechado quando a senha não foi definida ou é curta', async t => {
  for (const senha of ['', 'curta']) {
    const c = montar(t, senha);
    assert.equal((await c.post(`${c.urlInt}/login`, { usuario: 'rh', senha })).status, 503);
  }
});

test('envio em massa é limitado e o app público não expõe o restante do sistema', async t => {
  const c = montar(t);
  for (const rota of ['/rh', '/rh/canal', '/api/concluidos-lista', '/api/disc', '/app.js', '/publico.js', '/..%2fbanco.js']) {
    assert.ok([403, 404].includes((await fetch(c.urlPub + rota)).status), rota);
  }
  let ultimo;
  for (let i = 0; i < 21; i += 1) {
    ultimo = await c.post(`${c.urlPub}/api/relatos`, { anonimo: true, tipo: 'outros', descricao: 'x' });
  }
  assert.equal(ultimo.status, 429);
});
