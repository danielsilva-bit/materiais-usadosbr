/**
 * Materiais Usadosbr — "cofre" (Apps Script vinculado à planilha "Materiais Usadosbr - Cadastro").
 *
 * A página (GitHub Pages / Netlify) não tem nenhum vídeo dentro. Sem login, ela pede a lista
 * aberta (acao "publicos": só vídeos não internos). Com login, ela pede a lista completa a este
 * script, que confere o e-mail e devolve só o que a pessoa pode ver:
 *   - Contas Google @usadosbr.com: entram sempre e veem tudo, inclusive os vídeos internos.
 *   - Outras contas: só entram se estiverem na aba "Autorizados", e nunca recebem vídeos internos.
 *
 * Dois jeitos de entrar:
 *   - "Entrar com Google": o token do Google é conferido no tokeninfo.
 *   - "Código por e-mail" (para quem não tem conta Google): o script manda um código de 6 dígitos
 *     ao e-mail da aba Autorizados e, conferido o código, devolve uma sessão assinada (s1.…) que vale
 *     SESSAO_HORAS. Quem entra por código nunca recebe vídeo interno.
 *
 * Planilha:
 *   Aba "Videos":      id | titulo | descricao | categoria | duracao | drive | passos | interno
 *                      categoria: egv, lojas ou "egv, lojas"   passos: um por linha na célula
 *                      interno: SIM para vídeos só da Usadosbr
 *   Aba "Autorizados": email | nome | observacao
 *
 * Propriedades do script (Configurações do projeto → Propriedades do script):
 *   CLIENT_ID       Client ID OAuth (Google Cloud) usado no botão "Entrar com Google"
 *   SEGREDO_SESSAO  criado sozinho na primeira vez; assina as sessões do código por e-mail.
 *                   Apagar essa propriedade derruba todas as sessões por código.
 *
 * Implantação: Implantar → Nova implantação → App da Web
 *   Executar como: Eu   |   Quem pode acessar: Qualquer pessoa
 *   (quem vê o quê é decidido aqui dentro, pelo login Google + aba Autorizados)
 */

const DOMINIO_INTERNO = 'usadosbr.com';
const ABA = { VIDEOS: 'Videos', AUTORIZADOS: 'Autorizados' };
const COLS_VIDEOS = ['id', 'titulo', 'descricao', 'categoria', 'duracao', 'drive', 'passos', 'interno'];
const COLS_AUTORIZADOS = ['email', 'nome', 'observacao'];
const SESSAO_HORAS = 12;          // validade da sessão de quem entra por código
const CODIGO_MINUTOS = 10;        // validade do código enviado por e-mail
const CODIGO_TENTATIVAS = 5;      // erros permitidos por código
const PEDIDOS_POR_15MIN = 3;      // códigos que um mesmo e-mail pode pedir a cada 15 minutos

// ---------- Entrada HTTP ----------

function doGet() {
  return _json({ ok: true, servico: 'Materiais Usadosbr', hora: new Date().toISOString() });
}

function doPost(e) {
  try {
    const corpo = JSON.parse(e.postData.contents);
    if (corpo.acao === 'publicos') return _json(_publicos());
    if (corpo.acao === 'videos') return _json(_videos(corpo.token));
    if (corpo.acao === 'pedir_codigo') return _json(_pedirCodigo(corpo.email));
    if (corpo.acao === 'validar_codigo') return _json(_validarCodigo(corpo.email, corpo.codigo));
    return _json({ ok: false, erro: 'acao_invalida' });
  } catch (err) {
    console.error(err);
    return _json({ ok: false, erro: 'erro_interno' });
  }
}

// ---------- Regras de acesso ----------

/** Link aberto: qualquer pessoa recebe os vídeos que NÃO são internos, sem login. */
function _publicos() {
  return { ok: true, usuario: null, videos: _lerVideos().filter(v => !v.interno) };
}

function _videos(token) {
  const login = String(token || '').indexOf('s1.') === 0 ? _verificarSessao(token) : _verificarToken(token);
  if (!login.ok) return login;

  const acesso = _acesso(login.email, login.hd);
  if (!acesso) {
    _registrar(login.email, 'negado');
    return { ok: false, erro: 'sem_acesso', email: login.email };
  }

  const videos = _lerVideos().filter(v => acesso.interno || !v.interno);
  return {
    ok: true,
    usuario: { email: login.email, nome: login.nome, interno: acesso.interno },
    videos: videos
  };
}

/**
 * Devolve {interno: bool} se o e-mail pode entrar, ou null se não pode.
 * Interno = e-mail @usadosbr.com E conta da organização Usadosbr no Google (campo hd do token).
 * Conta de fora nunca vira interna, nem se estiver na aba Autorizados.
 */
function _acesso(email, hd) {
  email = String(email || '').trim().toLowerCase();
  if (!email) return null;
  if (email.split('@')[1] === DOMINIO_INTERNO) {
    return String(hd || '').toLowerCase() === DOMINIO_INTERNO ? { interno: true } : null;
  }
  const autorizados = _linhas(ABA.AUTORIZADOS).map(l => String(l.email || '').trim().toLowerCase());
  return autorizados.indexOf(email) >= 0 ? { interno: false } : null;
}

function _verificarToken(token) {
  if (!token) return { ok: false, erro: 'sem_login' };
  const r = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(token),
                              { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) return { ok: false, erro: 'login_expirado' };
  const info = JSON.parse(r.getContentText());
  if (info.aud !== _prop('CLIENT_ID')) return { ok: false, erro: 'login_de_outro_app' };
  if (String(info.email_verified) !== 'true') return { ok: false, erro: 'email_nao_verificado' };
  if (Number(info.exp) * 1000 < Date.now()) return { ok: false, erro: 'login_expirado' };
  return { ok: true, email: String(info.email).toLowerCase(), nome: info.name || '', hd: info.hd || '' };
}

// ---------- Código por e-mail ----------

function _pedirCodigo(email) {
  email = _normalEmail(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, erro: 'email_invalido' };

  const cache = CacheService.getScriptCache();
  const chaveLimite = 'lim:' + email;
  const pedidos = Number(cache.get(chaveLimite) || 0);
  if (pedidos >= PEDIDOS_POR_15MIN) return { ok: false, erro: 'muitos_pedidos' };
  cache.put(chaveLimite, String(pedidos + 1), 15 * 60);

  // A resposta é a mesma para quem está ou não na lista, para não revelar quem tem acesso.
  if (!_autorizado(email)) {
    _registrar(email, 'codigo negado');
    return { ok: true };
  }

  const codigo = _gerarCodigo();
  const expira = Date.now() + CODIGO_MINUTOS * 60 * 1000;
  cache.put('cod:' + email, JSON.stringify({ h: _hash(codigo), t: 0, e: expira }), CODIGO_MINUTOS * 60);

  MailApp.sendEmail({
    to: email,
    name: 'Materiais Usadosbr',
    subject: 'Seu código de acesso: ' + codigo,
    body: 'Seu código para entrar nos Materiais Usadosbr é ' + codigo + '.\n' +
          'Ele vale ' + CODIGO_MINUTOS + ' minutos. Se não foi você que pediu, ignore este e-mail.',
    htmlBody:
      '<div style="font-family:Arial,sans-serif;color:#13202E;max-width:420px">' +
      '<p style="margin:0 0 12px">Seu código para entrar nos <b>Materiais Usadosbr</b>:</p>' +
      '<p style="font-size:32px;letter-spacing:8px;font-weight:bold;color:#0B2D4E;margin:0 0 12px">' + codigo + '</p>' +
      '<p style="margin:0;color:#5B6B7C;font-size:13px">Ele vale ' + CODIGO_MINUTOS + ' minutos. ' +
      'Se não foi você que pediu, ignore este e-mail.</p></div>'
  });
  _registrar(email, 'codigo enviado');
  return { ok: true };
}

function _validarCodigo(email, codigo) {
  email = _normalEmail(email);
  codigo = String(codigo || '').replace(/\D/g, '');
  const cache = CacheService.getScriptCache();
  const chave = 'cod:' + email;
  const salvo = cache.get(chave);
  if (!salvo) return { ok: false, erro: 'codigo_expirado' };

  const reg = JSON.parse(salvo);
  const restante = Math.floor((reg.e - Date.now()) / 1000);
  if (restante <= 0) { cache.remove(chave); return { ok: false, erro: 'codigo_expirado' }; }

  if (!_iguais(_hash(codigo), reg.h)) {
    reg.t++;
    if (reg.t >= CODIGO_TENTATIVAS) { cache.remove(chave); return { ok: false, erro: 'muitas_tentativas' }; }
    cache.put(chave, JSON.stringify(reg), restante);
    return { ok: false, erro: 'codigo_errado' };
  }

  cache.remove(chave);
  if (!_autorizado(email)) return { ok: false, erro: 'sem_acesso', email: email };
  _registrar(email, 'entrou por codigo');
  return { ok: true, sessao: _criarSessao(email) };
}

function _criarSessao(email) {
  const exp = Math.floor(Date.now() / 1000) + SESSAO_HORAS * 3600;
  const carga = _b64(JSON.stringify({ email: email, exp: exp, via: 'codigo' }));
  return 's1.' + carga + '.' + _assinar(carga);
}

function _verificarSessao(token) {
  const partes = String(token).split('.');
  if (partes.length !== 3 || !_iguais(_assinar(partes[1]), partes[2])) return { ok: false, erro: 'login_expirado' };
  let info;
  try {
    const b = partes[1] + '==='.slice((partes[1].length + 3) % 4);
    info = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(b)).getDataAsString('UTF-8'));
  } catch (e) { return { ok: false, erro: 'login_expirado' }; }
  if (!info.email || Number(info.exp) * 1000 < Date.now()) return { ok: false, erro: 'login_expirado' };
  const linha = _autorizado(info.email);
  // hd vazio: quem entra por código nunca é tratado como interno.
  return { ok: true, email: info.email, nome: linha ? String(linha.nome || '') : '', hd: '' };
}

function _autorizado(email) {
  email = _normalEmail(email);
  return _linhas(ABA.AUTORIZADOS).filter(l => _normalEmail(l.email) === email)[0] || null;
}

function _normalEmail(e) { return String(e || '').trim().toLowerCase(); }

function _gerarCodigo() {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid());
  let n = 0;
  for (let i = 0; i < 6; i++) n = (n * 256 + (bytes[i] & 255)) % 1000000007;
  return ('000000' + (n % 1000000)).slice(-6);
}

function _hash(texto) {
  return _b64(Utilities.computeHmacSha256Signature(String(texto), _segredo()));
}

function _assinar(carga) { return _hash('sessao:' + carga); }

function _segredo() {
  const props = PropertiesService.getScriptProperties();
  let s = props.getProperty('SEGREDO_SESSAO');
  if (!s) {
    s = Utilities.getUuid() + Utilities.getUuid();
    props.setProperty('SEGREDO_SESSAO', s);
  }
  return s;
}

function _b64(valor) {
  const t = typeof valor === 'string'
    ? Utilities.base64EncodeWebSafe(valor, Utilities.Charset.UTF_8)
    : Utilities.base64EncodeWebSafe(valor);
  return t.replace(/=+$/, '');
}

/** Comparação de texto em tempo constante (não vaza, pelo tempo de resposta, onde a diferença está). */
function _iguais(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// ---------- Planilha ----------

function _lerVideos() {
  return _linhas(ABA.VIDEOS)
    .filter(l => String(l.id || '').trim() && String(l.titulo || '').trim())
    .map(l => ({
      id: String(l.id).trim(),
      titulo: String(l.titulo).trim(),
      descricao: String(l.descricao || '').trim(),
      categoria: String(l.categoria || '').toLowerCase().split(/[,;\s]+/).filter(Boolean),
      duracao: _duracao(l.duracao),
      drive: String(l.drive || '').trim(),
      passos: String(l.passos || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean),
      interno: /^(sim|s|x|true|1)$/i.test(String(l.interno || '').trim())
    }));
}

/**
 * Se a célula não estiver como texto, o Sheets lê "1:37" como 1h37min.
 * Aqui volta a ser texto: "1:37:00" vira "1:37" (minutos:segundos).
 */
function _duracao(v) {
  if (v instanceof Date) {
    const fuso = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
    const [h, m, s] = Utilities.formatDate(v, fuso, 'H:mm:ss').split(':');
    return s === '00' ? h + ':' + m : h + ':' + m + ':' + s;
  }
  return String(v || '').trim();
}

/** Lê uma aba como lista de objetos, usando a primeira linha como cabeçalho. */
function _linhas(nomeAba) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nomeAba);
  if (!sh) return [];
  const dados = sh.getDataRange().getValues();
  if (dados.length < 2) return [];
  const cab = dados[0].map(c => String(c).trim().toLowerCase());
  return dados.slice(1).map(l => {
    const o = {};
    cab.forEach((c, i) => { if (c) o[c] = l[i]; });
    return o;
  });
}

function _registrar(email, resultado) {
  console.log('acesso ' + resultado + ': ' + email);
}

// ---------- Utilidades ----------

function _prop(nome) {
  return PropertiesService.getScriptProperties().getProperty(nome);
}

function _json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ---------- Configuração (rodar uma vez pelo editor) ----------

/**
 * Cria as abas "Videos" e "Autorizados" com os cabeçalhos e os vídeos atuais.
 * Não apaga nada: se a aba já existir, ela é mantida como está.
 */
function configurar() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  if (!ss.getSheetByName(ABA.VIDEOS)) {
    const sh = ss.insertSheet(ABA.VIDEOS);
    const linhas = [COLS_VIDEOS].concat((typeof VIDEOS_INICIAIS === 'undefined' ? [] : VIDEOS_INICIAIS).map(v => COLS_VIDEOS.map(c => v[c] || '')));
    sh.getRange(1, 1, linhas.length, COLS_VIDEOS.length).setNumberFormat('@').setValues(linhas);
    _formatarCabecalho(sh, COLS_VIDEOS.length);
    sh.getRange('E:E').setNumberFormat('@'); // duração sempre como texto (1:37)
    sh.getRange(2, 7, Math.max(linhas.length - 1, 1), 1).setWrap(true);
    sh.setColumnWidths(1, COLS_VIDEOS.length, 180);
    sh.setColumnWidth(3, 320); sh.setColumnWidth(6, 320); sh.setColumnWidth(7, 320);
  }

  if (!ss.getSheetByName(ABA.AUTORIZADOS)) {
    const sh = ss.insertSheet(ABA.AUTORIZADOS);
    sh.getRange(1, 1, 1, COLS_AUTORIZADOS.length).setValues([COLS_AUTORIZADOS]);
    _formatarCabecalho(sh, COLS_AUTORIZADOS.length);
    sh.setColumnWidth(1, 280); sh.setColumnWidth(2, 200); sh.setColumnWidth(3, 320);
    sh.getRange(2, 1).setNote('Um e-mail por linha. Contas @' + DOMINIO_INTERNO + ' não precisam estar aqui.');
  }

  // Força as autorizações (tokeninfo e envio de e-mail) já nesta execução e cria o segredo das sessões.
  UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=teste', { muteHttpExceptions: true });
  console.log('E-mails restantes hoje: ' + MailApp.getRemainingDailyQuota());
  _segredo();

  const falta = _prop('CLIENT_ID') ? '' : ' Falta a propriedade CLIENT_ID.';
  console.log('Planilha pronta.' + falta);
}

function _formatarCabecalho(sh, n) {
  sh.getRange(1, 1, 1, n).setFontWeight('bold').setBackground('#0B2D4E').setFontColor('#FFFFFF');
  sh.setFrozenRows(1);
}

// VIDEOS_INICIAIS fica em Dados_iniciais.gs (fora do git, porque tem os links do Drive).
