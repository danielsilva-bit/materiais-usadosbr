/**
 * Materiais Usadosbr — "cofre" (Apps Script vinculado à planilha "Materiais Usadosbr - Cadastro").
 *
 * A página (GitHub Pages / Netlify) não tem nenhum vídeo dentro. Sem login, ela pede a lista
 * aberta (acao "publicos": só vídeos não internos). Com login, ela pede a lista completa a este
 * script, que confere o e-mail e devolve só o que a pessoa pode ver:
 *   - Contas Google @usadosbr.com: entram sempre e veem tudo, inclusive os vídeos internos.
 *   - Outras contas: só entram se estiverem na aba "Autorizados", e nunca recebem vídeos internos.
 *   - GN e Corban: entram se o e-mail estiver na aba de usuários da V3 com EGV = SIM (ou se já
 *     venderam EGV). Veem os vídeos marcados GN e a lista das próprias corretoras no EGV.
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
 *                      interno: SIM para vídeos só da Usadosbr, GN para vídeos só de GN e Corban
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
const GN_CACHE_MIN = 5;           // de quanto em quanto tempo a lista de GN/Corban é relida da V3
const V3_COL_EGV_PADRAO = 29;     // coluna AC, usada se a aba de usuários não tiver o cabeçalho "EGV"
const ABA_EMAIL_CRM = 'Email_CRM';

// ---------- Entrada HTTP ----------

function doGet() {
  return _json({ ok: true, servico: 'Materiais Usadosbr', hora: new Date().toISOString() });
}

function doPost(e) {
  try {
    const corpo = JSON.parse(e.postData.contents);
    if (corpo.acao === 'publicos') return _json(_publicos());
    if (corpo.acao === 'videos') return _json(_videos(corpo.token));
    if (corpo.acao === 'pedir_codigo') return _json(_pedirCodigo(corpo.email, corpo.tipo));
    if (corpo.acao === 'validar_codigo') return _json(_validarCodigo(corpo.email, corpo.codigo));
    return _json({ ok: false, erro: 'acao_invalida' });
  } catch (err) {
    console.error(err);
    return _json({ ok: false, erro: 'erro_interno' });
  }
}

// ---------- Regras de acesso ----------

/** Link aberto: qualquer pessoa recebe os vídeos que NÃO são internos nem de GN, sem login. */
function _publicos() {
  return { ok: true, usuario: null, area_gn: true, videos: _lerVideos().filter(v => !v.interno && !v.gn) };
}

function _videos(token) {
  const login = String(token || '').indexOf('s1.') === 0 ? _verificarSessao(token) : _verificarToken(token);
  if (!login.ok) return login;

  let acesso = _acesso(login.email, login.hd);
  if (acesso && acesso.interno) acesso.gn = true;
  else if (_ehGN(login.email)) acesso = { interno: false, gn: true };
  if (!acesso) {
    _registrar(login.email, 'negado');
    return { ok: false, erro: 'sem_acesso', email: login.email };
  }

  const videos = _lerVideos().filter(v => acesso.interno || (!v.interno && (acesso.gn || !v.gn)));
  const resp = {
    ok: true,
    area_gn: true,
    usuario: { email: login.email, nome: login.nome, interno: acesso.interno, gn: !!acesso.gn },
    videos: videos
  };
  if (acesso.gn) resp.corretoras = _minhasCorretoras(login.email);
  return resp;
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

function _pedirCodigo(email, tipo) {
  email = _normalEmail(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, erro: 'email_invalido' };

  const cache = CacheService.getScriptCache();
  const chaveLimite = 'lim:' + email;
  const pedidos = Number(cache.get(chaveLimite) || 0);
  if (pedidos >= PEDIDOS_POR_15MIN) return { ok: false, erro: 'muitos_pedidos' };
  cache.put(chaveLimite, String(pedidos + 1), 15 * 60);

  // Área do GN: quem ainda não fez o primeiro acesso na LP recebe o aviso para fazer.
  if (tipo === 'gn' && !_ehGN(email)) {
    _registrar(email, 'codigo negado (gn)');
    return { ok: false, erro: 'gn_sem_cadastro', email: email };
  }
  // Demais: a resposta é a mesma para quem está ou não na lista, para não revelar quem tem acesso.
  if (!_autorizado(email) && !_ehGN(email)) {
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
  if (!_autorizado(email) && !_ehGN(email)) return { ok: false, erro: 'sem_acesso', email: email };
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
      interno: /^(sim|s|x|true|1)$/i.test(String(l.interno || '').trim()),
      gn: /^(gn|corban|gn\s*\/\s*corban)$/i.test(String(l.interno || '').trim())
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

// ---------- GN e Corban (lê a V3, só leitura) ----------

/** true se o e-mail está na aba de usuários da V3 com EGV = SIM, ou se já vendeu EGV. */
function _ehGN(email) {
  email = _normalEmail(email);
  return !!email && _cadastroGN().emails.indexOf('\n' + email + '\n') >= 0;
}

/** Corretoras EGV do GN (como GN da venda ou como quem fez a venda), mais recentes primeiro. */
function _minhasCorretoras(email) {
  email = _normalEmail(email);
  const envios = {};
  _linhas(ABA_EMAIL_CRM).forEach(l => {
    const id = String(l.vendaid || '').trim();
    if (id) envios[id] = { sit: String(l['situação'] || l.situacao || '').trim(), data: l.data };
  });
  const fuso = Session.getScriptTimeZone();
  return _cadastroGN().vendas
    .filter(v => v.gn === email || v.usu === email)
    .map(v => {
      const e = envios[v.id] || {};
      const quando = e.data instanceof Date ? Utilities.formatDate(e.data, fuso, 'dd/MM') : '';
      return { nome: v.nome, status: v.status, data: v.data, pago: v.pago,
               email_crm: e.sit === 'Enviado' ? 'Enviado ' + quando : (e.sit === 'Anterior' ? 'Liberado' : (e.sit ? 'Em preparo' : '')) };
    })
    .sort((a, b) => _ordData(b.data) - _ordData(a.data));
}

function _ordData(s) {
  const m = String(s || '').match(/^(\d{2})\/(\d{2})\/(\d{4})(?: (\d{2}):(\d{2}))?/);
  return m ? Number(m[3] + m[2] + m[1] + (m[4] || '00') + (m[5] || '00')) : 0;
}

/** Lista de GN/Corban e vendas EGV, guardada em cache por GN_CACHE_MIN minutos. */
function _cadastroGN() {
  const cache = CacheService.getScriptCache();
  const salvo = _cacheLer(cache, 'gncad');
  if (salvo) return JSON.parse(salvo);
  const dados = _montarCadastroGN();
  _cacheGravar(cache, 'gncad', JSON.stringify(dados), GN_CACHE_MIN * 60);
  return dados;
}

function _montarCadastroGN() {
  // ID da V3: vem do RelatorioEGV.gs (mesmo projeto) ou da propriedade do script V3_ID. Fica fora do GitHub.
  const v3Id = typeof REL_V3_ID !== 'undefined' ? REL_V3_ID : _prop('V3_ID');
  if (!v3Id) throw new Error('Falta o ID da V3 (RelatorioEGV.gs ou propriedade V3_ID).');
  const v3 = SpreadsheetApp.openById(v3Id);
  const emails = {};
  const vendas = [];
  let fonte = null;
  v3.getSheets().forEach(sh => {
    if (sh.getLastRow() < 2 || sh.getLastColumn() < 2) return;
    const cab = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(h => String(h).trim());
    const cabN = cab.map(_semAcento);
    const nomeAba = _semAcento(sh.getName());

    // Aba de usuários: e-mail + coluna EGV
    if (!fonte && nomeAba.indexOf('usuario') >= 0) {
      let iE = cabN.indexOf('email');
      if (iE < 0) iE = cabN.findIndex(h => h.replace(/[^a-z]/g, '').indexOf('email') >= 0);
      let iG = cabN.indexOf('egv');
      if (iG < 0) iG = V3_COL_EGV_PADRAO - 1;
      if (iE < 0) return;
      fonte = { aba: sh.getName(), colunaEmail: cab[iE], colunaEgv: cab[iG] || ('coluna ' + (iG + 1)) };
      sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(iE, iG) + 1).getValues().forEach(l => {
        if (/^(sim|s|x|true|1)$/i.test(String(l[iG]).trim())) {
          const e = _normalEmail(l[iE]);
          if (e) emails[e] = 1;
        }
      });
    }

    // Aba de vendas: vendas EGV (quem vendeu também é GN/Corban)
    const iId = cab.indexOf('vendaId'), iProd = cab.indexOf('produtos');
    if (iId >= 0 && iProd >= 0) {
      const col = n => cab.indexOf(n);
      const c = { st: col('status'), gn: col('gnEmail'), usu: col('usuarioEmail'), fan: col('nomeFantasia'),
                  raz: col('razaoSocial'), dt: col('dataHora'), pg: col('pagoEm') };
      sh.getRange(2, 1, sh.getLastRow() - 1, cab.length).getValues().forEach(l => {
        if (!l[iId] || String(l[iProd]).toLowerCase().indexOf('egv') < 0) return;
        const v = {
          id: String(l[iId]), status: String(l[c.st] || ''), gn: _normalEmail(l[c.gn]), usu: _normalEmail(l[c.usu]),
          nome: String(l[c.fan] || l[c.raz] || ''), data: _textoData(l[c.dt]), pago: _textoData(l[c.pg])
        };
        vendas.push(v);
        if (v.gn) emails[v.gn] = 1;
        if (v.usu) emails[v.usu] = 1;
      });
    }
  });
  return { emails: '\n' + Object.keys(emails).join('\n') + '\n', vendas: vendas, fonte: fonte,
           total: Object.keys(emails).length, em: new Date().toISOString() };
}

function _textoData(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'dd/MM/yyyy HH:mm');
  const s = String(v || '').trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[3] + '/' + m[2] + '/' + m[1] : s;
}

function _semAcento(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

// O cache do Google guarda até 100 KB por chave: textos maiores são divididos em partes.
function _cacheGravar(cache, chave, texto, seg) {
  const partes = [];
  for (let i = 0; i < texto.length; i += 90000) partes.push(texto.slice(i, i + 90000));
  const obj = { [chave + ':n']: String(partes.length) };
  partes.forEach((p, i) => { obj[chave + ':' + i] = p; });
  cache.putAll(obj, seg);
}

function _cacheLer(cache, chave) {
  const n = Number(cache.get(chave + ':n') || 0);
  if (!n) return null;
  const chaves = [];
  for (let i = 0; i < n; i++) chaves.push(chave + ':' + i);
  const got = cache.getAll(chaves);
  if (chaves.some(k => got[k] == null)) return null;
  return chaves.map(k => got[k]).join('');
}

/**
 * Rode pelo editor para conferir a leitura da V3. Mostra só nomes de aba/coluna e contagens.
 * Para testar um e-mail: diagnosticoGN('fulano@empresa.com')
 */
function diagnosticoGN(email) {
  CacheService.getScriptCache().remove('gncad:n');
  const d = _cadastroGN();
  console.log('Aba de usuários: ' + (d.fonte ? d.fonte.aba + ' · e-mail em "' + d.fonte.colunaEmail +
              '" · EGV em "' + d.fonte.colunaEgv + '"' : 'NÃO ENCONTRADA (só quem já vendeu EGV entra)'));
  console.log('E-mails liberados para a área do GN: ' + d.total + ' · vendas EGV: ' + d.vendas.length);
  if (email) console.log(email + ' -> ' + (_ehGN(email) ? 'entra' : 'não entra') +
                         ' · corretoras: ' + _minhasCorretoras(email).length);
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
