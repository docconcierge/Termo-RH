const crypto = require('crypto');
const { ErroCanal } = require('./validacao');

// Limite em memória: o IP serve só para conter abuso, vira hash com sal que
// muda a cada reinício e nunca é gravado em disco nem em log.
const SAL = crypto.randomBytes(32);

function criarLimite({ maximo, janelaMs, chave = req => req.ip }) {
  const acessos = new Map();
  setInterval(() => {
    const agora = Date.now();
    for (const [id, item] of acessos) if (item.expira <= agora) acessos.delete(id);
  }, janelaMs).unref();

  return (req, res, next) => {
    const id = crypto.createHmac('sha256', SAL).update(String(chave(req))).digest('base64');
    const agora = Date.now();
    let item = acessos.get(id);
    if (!item || item.expira <= agora) {
      item = { total: 0, expira: agora + janelaMs };
      acessos.set(id, item);
    }
    item.total += 1;
    if (item.total > maximo) {
      res.set('Retry-After', String(Math.ceil((item.expira - agora) / 1000)));
      return res.status(429).json({ erro: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.' });
    }
    next();
  };
}

function cabecalhos(req, res, next) {
  res.removeHeader('X-Powered-By');
  res.set({
    'Content-Security-Policy': "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store'
  });
  if (req.secure) res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
}

// Cabeçalho próprio força preflight em requisição de outro site; como não há
// CORS habilitado, o navegador a bloqueia (complementa o SameSite=Strict).
function exigirOrigemPropria(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.get('X-Canal') === '1') return next();
  res.status(403).json({ erro: 'Requisição não autorizada.' });
}

function tratarErro(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error instanceof ErroCanal) return res.status(error.status).json({ erro: error.message });
  if (error.type === 'entity.too.large') return res.status(413).json({ erro: 'Conteúdo maior que o permitido.' });
  if (error.status >= 400 && error.status < 500) return res.status(error.status).json({ erro: 'Requisição inválida.' });
  console.error('[canal] erro interno:', error.stack);
  res.status(500).json({ erro: 'Não foi possível concluir. Tente novamente.' });
}

module.exports = { criarLimite, cabecalhos, exigirOrigemPropria, tratarErro };
