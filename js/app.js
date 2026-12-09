import { ADMIN_EMAILS, DEV_EMAILS, IDLE_MINUTES, ORG_NAME } from './config.js';
import { initFirebase, isConfigured, SDK_VERSION } from './firebase.js';
import { createDev } from './dev.js';

// Versão do sistema (mostrada no Diagnóstico e nos registros de erro). Atualize a cada publicação importante.
export const APP_VERSION = '2026.12.09.06';
import {
  h, clear, $, $$, toast, openModal, closeModal, initModal, confirmDialog,
  fmtDate, fmtDateTime, fmtNum, toDate, debounce, normalize, downloadCsv, field, selectEl, openCalendar, closeCalendar, initCustomSelects, closeSelectList,
  haptic, isHexColor, readableText
} from './ui.js';

// Celular ou tablet (Android, iPhone, iPad): no celular o sistema é só para consulta rápida, sem baixar o app.
export const isMobileDevice = () => /Android|iPhone|iPad|iPod|Mobile|Silk|Kindle|BlackBerry|Opera Mini|IEMobile/i.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  || navigator.userAgentData?.mobile === true;
if (isMobileDevice()) document.documentElement.classList.add('is-mobile');
if (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) document.documentElement.classList.add('is-ios');

// Impede que o sistema seja aberto dentro de outro site (clickjacking).
if (window.top !== window.self) {
  try { window.top.location = window.self.location.href; } catch { document.documentElement.hidden = true; }
}

export const ROLES = {
  dev: { label: 'Desenvolvedor', level: 5, desc: 'Ferramentas de desenvolvimento. Só o desenvolvedor do sistema.' },
  admin: { label: 'Administrador', level: 4, desc: 'Pode tudo: libera pessoas, muda os níveis de acesso, vê o histórico e atende os chamados.' },
  gestor: { label: 'Gestor', level: 3, desc: 'Tudo do operador, mais grupos e setores, contagem de estoque, relatório do mês e exclusões.' },
  operador: { label: 'Operador', level: 2, desc: 'Cadastra e edita produtos, registra entradas, saídas e empréstimos.' },
  leitor: { label: 'Consulta', level: 1, desc: 'Só consulta o estoque, as movimentações e os empréstimos. Não altera nada.' },
  pendente: { label: 'Aguardando liberação', level: 0, desc: 'Conta nova. Não vê nada até um administrador liberar.' }
};

// O que cada nível pode fazer, do jeito que aparece em "Minha conta"
const ROLE_CAN = {
  leitor: ['Ver o Painel, os produtos e quanto tem de cada um', 'Ver as movimentações e os empréstimos', 'Exportar planilhas'],
  operador: ['Tudo do nível Consulta', 'Cadastrar e editar produtos', 'Registrar entradas e saídas', 'Registrar empréstimos e devoluções'],
  gestor: ['Tudo do nível Operador', 'Criar e organizar grupos e setores', 'Fazer a contagem de estoque', 'Ver o relatório do mês', 'Excluir produtos'],
  admin: ['Tudo do nível Gestor', 'Liberar pessoas novas e escolher o nível de cada uma', 'Desativar, resetar e excluir contas', 'Mudar o setor das pessoas', 'Ver o histórico de alterações', 'Responder e resolver os chamados'],
  dev: ['Tudo do nível Administrador', 'Ferramentas Dev, erros e manutenção'],
  pendente: []
};

// Endereço (o que vem depois do # na barra) de cada tela fora do sistema
const VIEW_HASH = {
  verify: 'confirmar-email', username: 'escolher-usuario', password: 'criar-senha', maintenance: 'manutencao',
  error: 'erro', pending: 'aguardando-liberacao', setup: 'configuracao'
};
const PANEL_HASH = { login: 'entrar', register: 'criar-conta', forgot: 'recuperar-senha' };
const panelFromHash = (hash) => Object.keys(PANEL_HASH).find((k) => PANEL_HASH[k] === hash);
const isScreenHash = (hash) => Boolean(panelFromHash(hash)) || Object.values(VIEW_HASH).includes(hash);
function setHash(hash) {
  if (hash && location.hash !== `#${hash}`) history.replaceState(null, '', `#${hash}`);
}

const MOVE_LABEL = { entrada: 'Entrada', saida: 'Saída', ajuste: 'Ajuste', inicial: 'Estoque inicial' };
const UNITS = ['un', 'cx', 'pct', 'resma', 'rolo', 'par', 'kg', 'L', 'm'];

let bootTimer = null;

const state = {
  fb: null,
  user: null,
  profile: null,
  level: 0,
  section: 'painel',
  products: [],
  categories: [],
  groups: [],
  movements: [],
  users: [],
  resets: [],          // perfis resetados esperando a pessoa refazer o cadastro (só admin vê)
  audit: [],
  loans: [],
  tickets: [],
  ticketFilter: 'pendentes',
  ticketDay: '',       // 'AAAA-MM-DD': mostra só os chamados abertos nesse dia
  prevSection: '',     // tela em que a pessoa estava antes de abrir Chamados
  stockFilter: '',     // atalho da busca: '', 'falta', 'baixo', 'cheio', 'validade'
  panelFilter: '',     // caixa marcada no Painel: '', 'todos', 'cheio', 'baixo', 'falta'
  loanFilter: 'aberto',
  quick: null,         // entrada/saída rápida aberta no celular: { id, type, qty }
  report: { month: null, items: null, loading: false, key: '' },
  listeners: [],
  realLevel: 0,        // nível de verdade (o servidor usa este)
  viewAs: null,        // Dev vendo a tela como outro nível (só visual)
  config: null,        // config/app: aviso, manutenção, atualização
  reloadToken: undefined,
  errors: [],
  day: { movements: null, audit: null },     // { date: 'AAAA-MM-DD', items: [] } quando um dia está escolhido
  dayUnsub: { movements: null, audit: null },
  profileUnsub: null,
  verifyTimer: null
};

// =====================================================================
//  Inicialização
// =====================================================================
initModal();
initCustomSelects();
bindStaticUi();
registerServiceWorker();

if (!isConfigured) {
  showView('setup');
} else {
  watchBoot();
  boot().catch((error) => showError(error, 'SDK'));
}

async function boot() {
  state.fb = await initFirebase();
  listenConfig();
  state.fb.A.onAuthStateChanged(state.fb.auth, (user) => handleAuth(user).catch((error) => showError(error)));
}

// ---------- Nunca ficar preso na tela "Abrindo inventário" ----------
function watchBoot() {
  clearTimeout(bootTimer);
  bootTimer = setTimeout(() => {
    if (document.body.dataset.view === 'boot') showError({ code: 'timeout' }, 'TEMPO');
  }, 20000);
}

const ERROR_CODES = {
  'permission-denied': 'PERM',
  'unavailable': 'REDE',
  'auth/network-request-failed': 'REDE',
  'failed-precondition': 'BANCO',
  'not-found': 'BANCO',
  'deadline-exceeded': 'REDE',
  'timeout': 'TEMPO'
};

function showError(error, fallback = 'ERRO') {
  clearTimeout(bootTimer);
  // Detalhe técnico só no console; a tela mostra um código curto para repassar ao administrador.
  console.error('[inventário] falha ao abrir:', error?.code || '', error?.message || error);
  const code = ERROR_CODES[error?.code] || fallback;
  logError(error?.code || code, error?.message || '', 'abrir-sistema');
  $('#error-code').textContent = code;
  $('#error-text').textContent = code === 'REDE' || code === 'TEMPO'
    ? 'A conexão com o servidor não respondeu. Verifique a internet e tente de novo. Se continuar, avise o administrador do sistema informando o código abaixo.'
    : 'O servidor recusou a abertura do inventário. Tente de novo; se continuar, avise o administrador do sistema informando o código abaixo.';
  showView('error');
}

async function retryOpen(event) {
  if (!state.fb) { location.reload(); return; }
  await busy(event.currentTarget, async () => {
    try { await handleAuth(state.fb.auth.currentUser); } catch (error) { showError(error); }
  });
}

// Nome da tela na aba do navegador, ex.: "Produtos · Inventário Mediterrâneo"
const VIEW_TITLES = {
  verify: 'Confirmar e-mail', username: 'Escolher usuário', password: 'Criar senha', maintenance: 'Em manutenção',
  error: 'Erro', pending: 'Aguardando liberação', setup: 'Configuração'
};
const PANEL_TITLES = { login: 'Entrar', register: 'Criar conta', forgot: 'Recuperar senha' };
function setTitle(name) {
  document.title = name ? `${name} · Inventário Mediterrâneo` : 'Inventário · Colégio Mediterrâneo';
}

function showView(name) {
  for (const view of $$('.view')) view.classList.toggle('hidden', view.id !== `view-${name}`);
  document.body.dataset.view = name;
  if (name === 'auth') {
    const visible = $$('.auth-panel').find((el) => !el.classList.contains('hidden'));
    const panel = visible?.id.replace('panel-', '') || 'login';
    setHash(PANEL_HASH[panel] || 'entrar');
    setTitle(PANEL_TITLES[panel] || 'Entrar');
  } else if (VIEW_HASH[name]) {
    setHash(VIEW_HASH[name]);
    setTitle(VIEW_TITLES[name]);
  }
  if (name === 'boot') watchBoot(); else clearTimeout(bootTimer);
}

function reportError(error, where) {
  console.error(error);
  if (state.config?.maintenance && error?.code === 'permission-denied' && state.realLevel < 5) return; // a tela de manutenção já explica
  if (error?.code === 'permission-denied' && state.realLevel >= 5) {
    // Para o Dev, explica a causa provável em vez da mensagem genérica
    toast(`O servidor recusou (${where || state.section}). As regras do Firebase devem estar desatualizadas: cole o firestore.rules novo em Firestore → Regras e publique.`, 'error');
  } else {
    toast(friendlyError(error), 'error');
  }
  logError(error?.code || 'erro', error?.message || String(error), where || state.section);
}

// ---------- Registro automático de erros (só o Dev vê) ----------
const loggedRecently = new Map();
let loggedCount = 0;
const recentErrors = []; // últimos erros desta sessão, vão junto quando a pessoa abre um chamado
function logError(code, message, where) {
  try {
    const user = state.fb?.auth.currentUser;
    if (!user || loggedCount >= 30) return;
    const key = `${code}|${where}`;
    if (Date.now() - (loggedRecently.get(key) || 0) < 60000) return; // não repete o mesmo erro em menos de 1 min
    loggedRecently.set(key, Date.now());
    recentErrors.unshift(`${code}: ${String(message || '').slice(0, 120)}`);
    recentErrors.length = Math.min(recentErrors.length, 4);
    loggedCount += 1;
    const { F, db } = state.fb;
    F.addDoc(F.collection(db, 'errors'), {
      code: String(code || 'erro').slice(0, 80),
      message: String(message || '').slice(0, 400),
      where: String(where || document.body.dataset.view || '').slice(0, 60),
      env: isDesktopApp() ? 'programa' : window.matchMedia('(display-mode: standalone)').matches ? 'app' : 'navegador',
      version: APP_VERSION,
      ua: navigator.userAgent.slice(0, 220),
      uid: user.uid,
      email: String(user.email || '').slice(0, 120),
      username: String(state.profile?.username || '').slice(0, 40),
      at: F.serverTimestamp()
    }).catch(() => {});
  } catch { /* registrar erro nunca pode quebrar o sistema */ }
}
window.addEventListener('error', (e) => logError('js-erro', `${e.message} (${(e.filename || '').split('/').pop()}:${e.lineno})`, 'global'));
window.addEventListener('unhandledrejection', (e) => logError(e.reason?.code || 'promessa-rejeitada', e.reason?.message || String(e.reason), 'global'));

// =====================================================================
//  Autenticação
// =====================================================================
const isAdminEmail = (email) => ADMIN_EMAILS.map((e) => e.toLowerCase()).includes(String(email || '').toLowerCase());
// Setor exclusivo: só o Dev coloca alguém nele (as regras do servidor garantem)
const DEV_SECTOR = 'Desenvolvedor';
// Setor da TI: quem está nele (e já foi liberado) atende os chamados. Só admin coloca ou tira alguém.
const TI_SECTOR = 'Tecnologia (TI)';
const sectorOptions = () => Array.from($('#reg-sector').options).filter((o) => o.value).map((o) => o.value);

const isDevEmail = (email) => DEV_EMAILS.map((e) => e.toLowerCase()).includes(String(email || '').toLowerCase());

// ---------- Usuário no padrão nome.cmed ----------
export const USERNAME_RE = /^[a-z0-9]{2,20}\.cmed$/;

// Aceita "Juan.CMED", " juan.cmed " ou só "juan" e devolve "juan.cmed".
export function normalizeUsername(value) {
  let text = String(value || '').trim().toLowerCase();
  if (/^[a-z0-9]+$/.test(text)) text += '.cmed';
  return text;
}

function usernameProblem(username) {
  if (!username) return 'Digite um usuário.';
  if (!USERNAME_RE.test(username)) return 'Use o formato nome.cmed, com 2 a 20 letras minúsculas ou números antes do ponto, sem acento nem espaço.';
  return '';
}

function suggestUsername(user) {
  const base = String(user.displayName || user.email.split('@')[0] || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/\s+/)[0].replace(/[^a-z0-9]/g, '').slice(0, 20);
  return base.length >= 2 ? `${base}.cmed` : '';
}

// Ocupado = reservado por outra pessoa. A reserva da própria pessoa (fica depois de um reset) não conta.
async function usernameTaken(username, uid) {
  const { F, db } = state.fb;
  const snap = await F.getDoc(F.doc(db, 'usernames', username));
  return snap.exists() && snap.data().uid !== uid;
}

// Dados guardados quando um admin resetou o perfil desta pessoa (ou null)
async function readResetData(uid) {
  const { F, db } = state.fb;
  try {
    const snap = await F.getDoc(F.doc(db, 'resets', uid));
    return snap.exists() ? snap.data() : null;
  } catch {
    return null;
  }
}

// E-mail do login de um nome.cmed. Se a pessoa pediu para trocar o e-mail, vem também o novo
// (pendingEmail): ele passa a valer assim que ela clica no link de confirmação.
async function usernameEntry(username) {
  const { F, db } = state.fb;
  try {
    const snap = await F.getDoc(F.doc(db, 'usernames', username));
    return snap.exists() ? snap.data() : null;
  } catch {
    return null;
  }
}

async function emailForUsername(username) {
  return (await usernameEntry(username))?.email || null;
}

const BAD_LOGIN = ['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found', 'auth/invalid-login-credentials'];

const hasPassword = (user) => Boolean(user?.providerData?.some((p) => p.providerId === 'password'));

// Liga uma senha à conta que entrou pelo Google (assim ela também entra com nome.cmed + senha).
async function addPasswordToAccount(user, password) {
  const { A } = state.fb;
  try {
    await A.linkWithCredential(user, A.EmailAuthProvider.credential(user.email, password));
  } catch (error) {
    if (error.code === 'auth/provider-already-linked') return;
    if (error.code === 'auth/requires-recent-login') {
      throw Object.assign(new Error('relogin'), { userMessage: 'Por segurança, saia e entre de novo com o Google antes de criar a senha.' });
    }
    throw error;
  }
}

function readNewPassword(prefix, errorEl) {
  const password = $(`#${prefix}-password`).value;
  const password2 = $(`#${prefix}-password2`).value;
  const problem = passwordProblem(password);
  if (problem) { errorEl.textContent = problem; return null; }
  if (password !== password2) { errorEl.textContent = 'As duas senhas estão diferentes.'; return null; }
  return password;
}

const pendingKey = (uid) => `inv_cadastro_${uid}`;
function savePending(uid, data) { try { localStorage.setItem(pendingKey(uid), JSON.stringify(data)); } catch { /* sem armazenamento */ } }
function readPending(uid) { try { return JSON.parse(localStorage.getItem(pendingKey(uid)) || 'null'); } catch { return null; } }
function clearPending(uid) { try { localStorage.removeItem(pendingKey(uid)); } catch { /* sem armazenamento */ } }

async function handleAuth(user) {
  stopListeners();
  stopVerifyPolling();
  state.user = user;
  state.profile = null;
  state.level = 0;

  if (!user) {
    // Se abriu direto em #criar-conta ou #recuperar-senha, começa nessa tela
    showAuthPanel(state.authPanel || 'login');
    state.authPanel = null;
    showView('auth');
    return;
  }

  if (!user.emailVerified) {
    $('#verify-email').textContent = user.email;
    if (!$('#verify-status').classList.contains('ok')) {
      setVerifyStatus('Sua conta ainda não foi confirmada. Procure o e-mail de confirmação ou clique em "Reenviar e-mail".');
    }
    showView('verify');
    startVerifyPolling();
    return;
  }

  showView('boot');
  const hasProfile = await ensureProfile(user);
  if (!hasProfile) {
    showUsernameView(user, await readResetData(user.uid));
    return;
  }
  if (!hasPassword(user)) {
    await showCreatePasswordView(user);
    return;
  }
  const { F, db } = state.fb;
  state.profileUnsub = F.onSnapshot(F.doc(db, 'users', user.uid), (snap) => {
    // Perfil apagado com a pessoa logada (reset ou exclusão): volta para o cadastro
    if (!snap.exists()) { handleAuth(state.fb.auth.currentUser).catch((error) => showError(error)); return; }
    applyProfile({ id: snap.id, ...snap.data() });
  }, (error) => showError(error));
  startIdleTimer();
}

// Garante o perfil no banco. Devolve false quando a pessoa ainda precisa escolher o usuário.
async function ensureProfile(user) {
  const { F, db } = state.fb;
  const snap = await F.getDoc(F.doc(db, 'users', user.uid));
  if (snap.exists()) { clearPending(user.uid); return true; }
  const pending = readPending(user.uid);
  if (!pending) return false;
  if (!pending.sector) return false;
  try {
    await createProfile(user, pending.name, pending.username, pending.sector);
    return true;
  } catch (error) {
    state.usernameError = error.code === 'username-taken'
      ? `O usuário ${pending.username} foi ocupado por outra pessoa. Escolha outro.`
      : friendlyError(error);
    return false;
  }
}

async function createProfile(user, name, username, sector) {
  const { F, db } = state.fb;
  const reserved = await F.getDoc(F.doc(db, 'usernames', username));
  if (reserved.exists() && reserved.data().uid !== user.uid) throw Object.assign(new Error('taken'), { code: 'username-taken' });
  const reset = await readResetData(user.uid);
  const batch = F.writeBatch(db);
  batch.set(F.doc(db, 'users', user.uid), {
    name: name.slice(0, 80),
    username,
    sector: sector.slice(0, 40),
    email: user.email,
    role: isAdminEmail(user.email) ? 'admin' : 'pendente',
    active: true,
    createdAt: F.serverTimestamp(),
    updatedAt: F.serverTimestamp()
  });
  // Depois de um reset o nome continua reservado para a pessoa: só cria a reserva se não existir
  if (!reserved.exists()) batch.set(F.doc(db, 'usernames', username), { uid: user.uid, email: user.email });
  if (reset) {
    // Trocou de usuário ao refazer o cadastro: solta o nome antigo
    if (reset.username && reset.username !== username) {
      const old = await F.getDoc(F.doc(db, 'usernames', reset.username));
      if (old.exists() && old.data().uid === user.uid) batch.delete(F.doc(db, 'usernames', reset.username));
    }
    batch.delete(F.doc(db, 'resets', user.uid));
  }
  await batch.commit();
  clearPending(user.uid);
}

async function showCreatePasswordView(user) {
  const { F, db } = state.fb;
  const snap = await F.getDoc(F.doc(db, 'users', user.uid));
  const username = snap.exists() ? snap.data().username : '';
  $('#pw-user-label').textContent = username || 'nome.cmed';
  $('#cp-username').value = username || user.email;
  $('#form-create-password').reset();
  $('#cp-username').value = username || user.email;
  $('#create-password-error').textContent = '';
  showView('password');
  $('#cp-password').focus();
}

async function onCreatePassword(event) {
  event.preventDefault();
  const errorEl = $('#create-password-error');
  errorEl.textContent = '';
  const password = readNewPassword('cp', errorEl);
  if (!password) return;
  const user = state.fb.auth.currentUser;
  await busy(event.submitter, async () => {
    try {
      await addPasswordToAccount(user, password);
      await user.reload();
      toast('Senha criada. Agora você também entra com seu usuário.', 'success');
      await handleAuth(state.fb.auth.currentUser).catch((error) => showError(error));
    } catch (error) {
      errorEl.textContent = friendlyError(error);
    }
  });
}

function showUsernameView(user, reset = null) {
  const pending = readPending(user.uid);
  $('#un-name').value = pending?.name || reset?.name || user.displayName || '';
  $('#un-user').value = pending?.username || reset?.username || suggestUsername(user);
  $('#un-email').value = user.email;
  const sector = pending?.sector || reset?.sector || '';
  $('#un-sector').value = sectorOptions().includes(sector) ? sector : '';
  // Depois de um reset os dados já vêm preenchidos: a pessoa só confere e conclui
  $('#un-reset-note').classList.toggle('hidden', !reset);
  const needsPassword = !hasPassword(user);
  $('#un-pass-block').classList.toggle('hidden', !needsPassword);
  $('#un-password').value = '';
  $('#un-password2').value = '';
  $('#username-error').textContent = state.usernameError || '';
  state.usernameError = '';
  showView('username');
  $('#un-user').focus();
}

async function onChooseUsername(event) {
  event.preventDefault();
  const errorEl = $('#username-error');
  errorEl.textContent = '';
  const user = state.fb.auth.currentUser;
  const name = $('#un-name').value.trim();
  const username = normalizeUsername($('#un-user').value);
  const sector = $('#un-sector').value;
  if (!name) { errorEl.textContent = 'Digite seu nome completo.'; return; }
  const problem = usernameProblem(username);
  if (problem) { errorEl.textContent = problem; return; }
  if (!sector) { errorEl.textContent = 'Escolha o seu setor.'; return; }
  const needsPassword = !hasPassword(user);
  let password = null;
  if (needsPassword) {
    password = readNewPassword('un', errorEl);
    if (!password) return;
  }
  await busy(event.submitter, async () => {
    try {
      if (await usernameTaken(username, user.uid)) { errorEl.textContent = `O usuário ${username} já está em uso. Escolha outro.`; return; }
      // Primeiro o perfil, com o token renovado: ligar a senha antes mudava a conta
      // no meio do caminho e o banco recusava o cadastro.
      await user.getIdToken(true);
      await createProfile(user, name, username, sector);
      if (needsPassword) {
        try {
          await addPasswordToAccount(user, password);
          await user.reload();
        } catch (error) {
          // O cadastro já foi feito; a tela de "Criar senha" aparece em seguida para tentar de novo.
          logError(error.code || 'senha-falhou', error.message, 'cadastro-senha');
        }
      }
      await handleAuth(user).catch((error) => showError(error));
    } catch (error) {
      logError(error.code || 'cadastro-falhou', error.message, 'cadastro-google');
      errorEl.textContent = error.code === 'username-taken' ? `O usuário ${username} já está em uso. Escolha outro.` : friendlyError(error);
    }
  });
}

function applyProfile(profile) {
  const previousReal = state.realLevel;
  state.profile = profile;
  // O e-mail do login mudou (troca confirmada): o perfil e o nome.cmed passam a apontar para o novo
  if (profile?.email && state.user?.email && profile.email.toLowerCase() !== state.user.email.toLowerCase()) syncAccountEmail();
  // Troca de e-mail esperando confirmação (lida uma vez por login)
  if (profile && state.pendingLoadedFor !== state.user?.uid) {
    state.pendingLoadedFor = state.user?.uid;
    state.pendingEmail = '';
    loadPendingEmail();
  }
  const roleLevel = profile && profile.active ? (ROLES[profile.role]?.level ?? 0) : 0;
  state.realLevel = isDevEmail(state.user?.email) ? 5 : isAdminEmail(state.user?.email) ? 4 : roleLevel;
  if (state.realLevel < 5) state.viewAs = null;
  state.level = state.viewAs || state.realLevel;
  renderBanners();

  if (state.config?.maintenance && state.realLevel < 5 && state.realLevel > 0) {
    stopDataListeners();
    $('#maintenance-text').textContent = state.config.maintenanceMessage || 'Estamos fazendo ajustes no inventário. Volte em alguns minutos.';
    showView('maintenance');
    return;
  }

  if (state.level === 0) {
    stopDataListeners();
    const inactive = profile && profile.active === false;
    $('#pending-title').textContent = inactive ? 'Acesso desativado' : 'Cadastro recebido';
    $('#pending-text').textContent = inactive
      ? 'Sua conta foi desativada por um administrador. Fale com a coordenação se achar que isso é um engano.'
      : 'Seu e-mail foi confirmado. Agora um administrador precisa liberar o seu acesso. Esta tela atualiza sozinha quando isso acontecer.';
    showView('pending');
    return;
  }

  // Mudou o nível ou entrou/saiu da TI: refaz as leituras (a de chamados depende de ser suporte)
  const wasSupport = state.supportOn;
  state.supportOn = isSupport();
  if (previousReal !== state.realLevel || wasSupport !== state.supportOn || !state.listeners.length) {
    stopDataListeners();
    startDataListeners();
  }
  renderShell();
  showView('app');
  showSection(canSee(state.section) ? state.section : 'painel');
}

function startVerifyPolling() {
  const check = async (manual = false) => {
    const user = state.fb.auth.currentUser;
    if (!user) return;
    try {
      await user.reload();
      if (user.emailVerified) {
        stopVerifyPolling();
        await user.getIdToken(true); // atualiza o token com email_verified = true
        await handleAuth(user).catch((error) => showError(error));
      } else if (manual) {
        $('#verify-status').textContent = 'Ainda não recebemos a confirmação. Clique no link do e-mail e tente de novo.';
      }
    } catch (error) {
      if (manual) reportError(error);
    }
  };
  state.verifyCheck = check;
  state.verifyTimer = setInterval(() => check(false), 4000);
}

function stopVerifyPolling() {
  if (state.verifyTimer) clearInterval(state.verifyTimer);
  state.verifyTimer = null;
}

// ---------- Envio dos e-mails (confirmação e nova senha) ----------
// Tenta com o link de volta para o site; se o Firebase recusar esse endereço
// (domínio não autorizado), envia de novo sem ele, usando a página padrão do Firebase.
const CONTINUE_URL_ERRORS = ['auth/unauthorized-continue-uri', 'auth/invalid-continue-uri', 'auth/missing-continue-uri', 'auth/unauthorized-domain'];

async function sendWithFallback(send) {
  try {
    await send(actionSettings());
  } catch (error) {
    if (!CONTINUE_URL_ERRORS.includes(error.code)) throw error;
    console.warn('[inventário] link de retorno recusado, enviando sem ele:', error.code);
    await send(undefined);
  }
}

function setVerifyStatus(text, tone = '') {
  const el = $('#verify-status');
  el.textContent = text;
  el.className = `verify-status ${tone}`;
}

async function sendVerificationEmail(user) {
  const { A } = state.fb;
  try {
    await sendWithFallback((settings) => A.sendEmailVerification(user, settings));
    const hora = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date());
    setVerifyStatus(`E-mail enviado às ${hora}. Pode levar alguns minutos para chegar. Esta tela continua sozinha quando o e-mail for confirmado.`, 'ok');
    lockResend(60);
    return true;
  } catch (error) {
    console.warn('[inventário] falha ao enviar confirmação:', error.code, error.message);
    logError(error.code || 'email-falhou', error.message, 'confirmar-email');
    unlockResend();
    setVerifyStatus(error.code === 'auth/too-many-requests'
      ? 'Foram muitos envios seguidos. Espere alguns minutos e clique em "Reenviar e-mail".'
      : 'Não conseguimos enviar o e-mail agora. Clique em "Reenviar e-mail". Se continuar, fale com o administrador.', 'bad');
    return false;
  }
}

function actionSettings() {
  return { url: location.origin + location.pathname, handleCodeInApp: false };
}

function passwordProblem(password) {
  if (password.length < 8) return 'A senha precisa ter pelo menos 8 caracteres.';
  if (!/[a-zA-Z]/.test(password) || !/\d/.test(password)) return 'Use letras e números na senha.';
  return '';
}

async function onLogin(event) {
  event.preventDefault();
  const errorEl = $('#login-error');
  errorEl.textContent = '';
  const username = normalizeUsername($('#login-user').value);
  const password = $('#login-password').value;
  if (!username || !password) { errorEl.textContent = 'Preencha usuário e senha.'; return; }
  if (!USERNAME_RE.test(username)) { errorEl.textContent = 'Digite seu usuário no formato nome.cmed.'; return; }
  const button = event.submitter;
  await busy(button, async () => {
    const { A, auth } = state.fb;
    try {
      const entry = await usernameEntry(username);
      // Mesma mensagem para usuário inexistente e senha errada: não revela quem tem conta.
      if (!entry?.email) { errorEl.textContent = 'Usuário ou senha incorretos.'; return; }
      await A.setPersistence(auth, $('#login-remember').checked ? A.browserLocalPersistence : A.browserSessionPersistence);
      try {
        await A.signInWithEmailAndPassword(auth, entry.email, password);
      } catch (error) {
        // A pessoa confirmou a troca de e-mail e ainda não entrou desde então: o login já é pelo novo
        if (!entry.pendingEmail || !BAD_LOGIN.includes(error.code)) throw error;
        await A.signInWithEmailAndPassword(auth, entry.pendingEmail, password);
      }
      $('#login-password').value = '';
    } catch (error) {
      errorEl.textContent = friendlyError(error);
    }
  });
}

async function onRegister(event) {
  event.preventDefault();
  const errorEl = $('#register-error');
  errorEl.textContent = '';
  const name = $('#reg-name').value.trim();
  const username = normalizeUsername($('#reg-user').value);
  const sector = $('#reg-sector').value;
  const email = $('#reg-email').value.trim();
  const password = $('#reg-password').value;
  const password2 = $('#reg-password2').value;
  if (!name || !username || !email || !password) { errorEl.textContent = 'Preencha todos os campos.'; return; }
  const userProblem = usernameProblem(username);
  if (userProblem) { errorEl.textContent = userProblem; return; }
  if (!sector) { errorEl.textContent = 'Escolha o seu setor.'; return; }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { errorEl.textContent = 'Digite um e-mail válido.'; return; }
  const problem = passwordProblem(password);
  if (problem) { errorEl.textContent = problem; return; }
  if (password !== password2) { errorEl.textContent = 'As duas senhas estão diferentes.'; return; }

  await busy(event.submitter, async () => {
    const { A, auth } = state.fb;
    try {
      if (await usernameTaken(username)) { errorEl.textContent = `O usuário ${username} já está em uso. Escolha outro.`; return; }
      await A.setPersistence(auth, A.browserSessionPersistence);
      const cred = await A.createUserWithEmailAndPassword(auth, email, password);
      // O usuário é reservado assim que o e-mail for confirmado (as regras exigem e-mail confirmado).
      savePending(cred.user.uid, { name: name.slice(0, 80), username, sector });
      await A.updateProfile(cred.user, { displayName: name.slice(0, 80) });
      $('#form-register').reset();
      $('#verify-email').textContent = cred.user.email;
      showView('verify');
      setVerifyStatus('Enviando o e-mail de confirmação…');
      await sendVerificationEmail(cred.user);
    } catch (error) {
      errorEl.textContent = friendlyError(error);
    }
  });
}

async function onForgot(event) {
  event.preventDefault();
  $('#forgot-error').textContent = '';
  $('#forgot-ok').textContent = '';
  const typed = $('#forgot-email').value.trim();
  if (!typed) { $('#forgot-error').textContent = 'Digite seu usuário ou e-mail.'; return; }
  await busy(event.submitter, async () => {
    try {
      const entry = typed.includes('@') ? { email: typed } : await usernameEntry(normalizeUsername(typed));
      // Com troca de e-mail em andamento, manda para os dois: só chega no que for o login atual
      for (const email of [entry?.email, entry?.pendingEmail].filter(Boolean)) {
        await sendWithFallback((settings) => state.fb.A.sendPasswordResetEmail(state.fb.auth, email, settings));
      }
    } catch (error) {
      if (!['auth/user-not-found', 'auth/invalid-email'].includes(error.code)) {
        $('#forgot-error').textContent = friendlyError(error);
        return;
      }
    }
    // Mesma mensagem com ou sem conta: não revela quem está cadastrado.
    $('#forgot-ok').textContent = 'Se existir uma conta com esses dados, o link chega no e-mail cadastrado em alguns minutos.';
  });
}

// ---------- Login com Google (popup: funciona no GitHub Pages e no app instalado) ----------
// Dentro do programa de Windows (Tauri) o Google não permite login na janela.
const isDesktopApp = () => typeof window.__TAURI_INTERNALS__?.invoke === 'function';
let desktopAttempt = 0;

async function desktopGoogleLogin(errorEl) {
  const attempt = ++desktopAttempt;
  openModal({
    title: 'Continue no navegador',
    body: h('div', { class: 'desktop-wait' },
      h('div', { class: 'spinner', 'aria-hidden': 'true' }),
      h('p', {}, 'Abrimos o seu navegador para você entrar com o Google. Escolha sua conta lá.'),
      h('p', { class: 'muted small' }, 'Depois é só voltar para cá: o programa entra sozinho.')),
    actions: [h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { desktopAttempt++; closeModal(); } }, 'Cancelar')],
    onClose: () => { if (attempt === desktopAttempt) desktopAttempt++; }
  });
  try {
    const token = await window.__TAURI_INTERNALS__.invoke('google_login');
    if (attempt !== desktopAttempt) return; // cancelado aqui no programa
    const { A, auth } = state.fb;
    await A.setPersistence(auth, $('#login-remember').checked ? A.browserLocalPersistence : A.browserSessionPersistence);
    await A.signInWithCredential(auth, A.GoogleAuthProvider.credential(token));
    closeModal();
  } catch (error) {
    if (attempt !== desktopAttempt) return;
    closeModal();
    const code = typeof error === 'string' ? error : error?.code;
    errorEl.textContent = code === 'cancelled' ? 'Login com Google cancelado.'
      : code === 'timeout' ? 'O tempo para entrar acabou. Clique em "Entrar com Google" de novo.'
      : typeof error === 'string' ? 'Não foi possível entrar com o Google agora. Tente de novo.'
      : friendlyError(error);
    if (typeof error === 'string') console.warn('[inventário] login pelo navegador:', error);
    if (!['cancelled'].includes(code)) logError(code || 'login-programa', typeof error === 'string' ? error : error?.message, 'login-google-programa');
  }
}

async function onGoogle(event, errorEl) {
  errorEl.textContent = '';
  if (isDesktopApp()) { await desktopGoogleLogin(errorEl); return; }
  await busy(event.currentTarget, async () => {
    const { A, auth } = state.fb;
    try {
      const remember = $('#login-remember').checked;
      await A.setPersistence(auth, remember ? A.browserLocalPersistence : A.browserSessionPersistence);
      const provider = new A.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await A.signInWithPopup(auth, provider);
    } catch (error) {
      if (['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled'].includes(error.code)) {
        errorEl.textContent = 'Login com Google cancelado.';
        return;
      }
      errorEl.textContent = friendlyError(error);
    }
  });
}

let resendTimer = null;
function unlockResend() {
  clearInterval(resendTimer);
  resendTimer = null;
  const button = $('#verify-resend');
  button.disabled = false;
  button.textContent = 'Reenviar e-mail';
}

function lockResend(seconds) {
  const button = $('#verify-resend');
  clearInterval(resendTimer);
  let left = seconds;
  button.disabled = true;
  button.textContent = `Reenviar em ${left}s`;
  resendTimer = setInterval(() => {
    left -= 1;
    button.textContent = `Reenviar em ${left}s`;
    if (left <= 0) {
      clearInterval(resendTimer);
      button.disabled = false;
      button.textContent = 'Reenviar e-mail';
    }
  }, 1000);
}

async function onResendVerification(event) {
  const user = state.fb.auth.currentUser;
  if (!user) return;
  await busy(event.currentTarget, async () => {
    setVerifyStatus('Enviando…');
    if (await sendVerificationEmail(user)) toast('E-mail reenviado.', 'success');
  });
  // busy() reativa o botão; se o envio deu certo, a contagem volta a travá-lo
  if (resendTimer && $('#verify-status').classList.contains('ok')) lockResend(60);
}

async function signOutNow(message) {
  stopListeners();
  unlockResend();
  setVerifyStatus('');
  closeModal();
  if (state.fb) await state.fb.A.signOut(state.fb.auth);
  if (message) toast(message);
}

function friendlyError(error) {
  const map = {
    'auth/invalid-credential': 'Usuário ou senha incorretos.',
    'auth/wrong-password': 'Usuário ou senha incorretos.',
    'auth/user-not-found': 'Usuário ou senha incorretos.',
    'auth/invalid-email': 'Digite um e-mail válido.',
    'auth/email-already-in-use': 'Já existe uma conta com esse e-mail. Tente entrar ou redefinir a senha.',
    'auth/weak-password': 'Senha fraca. Use pelo menos 8 caracteres, com letras e números.',
    'auth/password-does-not-meet-requirements': 'A senha não atende às exigências. Use pelo menos 8 caracteres, com letras e números.',
    'auth/too-many-requests': 'Muitas tentativas seguidas. Espere alguns minutos e tente de novo.',
    'auth/network-request-failed': 'Sem conexão com a internet.',
    'auth/user-disabled': 'Esta conta foi bloqueada.',
    'auth/requires-recent-login': 'Por segurança, saia e entre de novo antes de fazer isso.',
    'auth/popup-blocked': 'O navegador bloqueou a janela do Google. Permita pop-ups para este site e tente de novo.',
    'auth/account-exists-with-different-credential': 'Já existe uma conta com esse e-mail. Entre com usuário e senha.',

    'permission-denied': 'Você não tem permissão para fazer isso.',
    'unavailable': 'Sem conexão com o servidor. Tente de novo em instantes.'
  };
  if (error && map[error.code]) return map[error.code];
  if (error && error.userMessage) return error.userMessage;
  // Erros de configuração não vão para a tela (o site é público): só para o console.
  if (error && error.code) console.warn('[inventário]', error.code, error.message);
  return 'Não foi possível concluir agora. Tente de novo em instantes ou fale com o administrador do sistema.';
}

// =====================================================================
//  Saída automática por inatividade
// =====================================================================
let idleTimer = null;
function startIdleTimer() {
  if (!IDLE_MINUTES) return; // desligado em js/config.js
  const reset = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (state.user) signOutNow(`Você saiu automaticamente depois de ${IDLE_MINUTES} minutos sem uso.`);
    }, IDLE_MINUTES * 60 * 1000);
  };
  if (!startIdleTimer.bound) {
    for (const evt of ['pointerdown', 'keydown', 'wheel', 'touchstart']) window.addEventListener(evt, reset, { passive: true });
    startIdleTimer.bound = true;
  }
  reset();
}

// =====================================================================
//  Dados em tempo real
// =====================================================================
function startDataListeners() {
  const { F, db } = state.fb;
  const listen = (q, target, after) => {
    state.listeners.push(F.onSnapshot(q, (snap) => {
      state[target] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      after();
    }, (error) => reportError(error, `leitura de ${target}`)));
  };
  listen(F.query(F.collection(db, 'products'), F.orderBy('name')), 'products', renderAll);
  listen(F.query(F.collection(db, 'categories'), F.orderBy('name')), 'categories', renderAll);
  listen(F.query(F.collection(db, 'groups'), F.orderBy('name')), 'groups', renderAll);
  listen(F.query(F.collection(db, 'movements'), F.orderBy('at', 'desc'), F.limit(300)), 'movements', renderAll);
  // Empréstimos: se as regras novas do banco ainda não foram publicadas, a leitura é recusada;
  // nesse caso a aba avisa em vez de mostrar erro para todo mundo.
  state.loansBlocked = false;
  state.listeners.push(F.onSnapshot(F.query(F.collection(db, 'loans'), F.orderBy('at', 'desc'), F.limit(500)), (snap) => {
    state.loansBlocked = false;
    state.loans = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderLoans(); renderDashboard();
  }, (error) => {
    if (error?.code === 'permission-denied') { state.loansBlocked = true; state.loans = []; renderLoans(); return; }
    reportError(error, 'leitura de loans');
  }));
  // Chamados: o suporte vê todos; cada pessoa, só os seus
  state.listeners.push(F.onSnapshot(
    isSupport() ? F.query(F.collection(db, 'tickets'), F.orderBy('updatedAt', 'desc'), F.limit(300))
                : F.query(F.collection(db, 'tickets'), F.where('by', '==', state.user.uid)),
    (snap) => {
      state.tickets = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (toDate(b.updatedAt)?.getTime() || 0) - (toDate(a.updatedAt)?.getTime() || 0));
      renderTickets();
    },
    (error) => { if (error?.code !== 'permission-denied') reportError(error, 'leitura de chamados'); state.ticketsBlocked = true; renderTickets(); }));
  if (state.realLevel >= 4) {
    listen(F.query(F.collection(db, 'users'), F.orderBy('createdAt', 'desc')), 'users', () => { renderUsers(); renderPendingBadge(); });
    state.listeners.push(F.onSnapshot(F.collection(db, 'resets'), (snap) => {
      state.resets = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderUsers();
    }, (error) => { if (error?.code !== 'permission-denied') reportError(error, 'leitura de perfis resetados'); }));
    listen(F.query(F.collection(db, 'audit'), F.orderBy('at', 'desc'), F.limit(300)), 'audit', renderAudit);
  }
  if (state.realLevel >= 5) {
    listen(F.query(F.collection(db, 'errors'), F.orderBy('at', 'desc'), F.limit(500)), 'errors', () => dev.onErrors());
  }
}

function stopDataListeners() {
  for (const unsub of state.listeners) unsub();
  state.listeners = [];
  for (const key of ['movements', 'audit']) {
    if (state.dayUnsub[key]) state.dayUnsub[key]();
    state.dayUnsub[key] = null;
    state.day[key] = null;
  }
  Object.assign(state, { products: [], categories: [], groups: [], movements: [], users: [], resets: [], audit: [], errors: [], loans: [], tickets: [], quick: null });
  state.report = { month: null, items: null, loading: false, key: '' };
}

function stopListeners() {
  stopDataListeners();
  if (state.profileUnsub) state.profileUnsub();
  state.profileUnsub = null;
  clearTimeout(idleTimer);
}

const nameOf = (list, id) => list.find((item) => item.id === id)?.name || '';
const catName = (id) => nameOf(state.categories, id);
const groupName = (id) => nameOf(state.groups, id);
const myName = () => (state.profile?.name || state.user?.displayName || state.user?.email || 'Usuário').slice(0, 80);

// ---------- Validade ----------
const EXPIRY_WARN_DAYS = 30; // avisa quando faltar isso ou menos para vencer
function daysUntil(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.round((new Date(y, m - 1, d) - today) / 86400000);
}
function expiryInfo(p) {
  if (!p.expiresAt) return null;
  const days = daysUntil(p.expiresAt);
  if (days < 0) return { tone: 'out', days, label: `Vencido em ${fmtDay(p.expiresAt)}` };
  if (days === 0) return { tone: 'out', days, label: 'Vence hoje' };
  if (days <= EXPIRY_WARN_DAYS) return { tone: 'low', days, label: days === 1 ? 'Vence amanhã' : `Vence em ${days} dias` };
  return { tone: 'ok', days, label: `Válido até ${fmtDay(p.expiresAt)}` };
}
// Faixas do painel de Validade (dias até vencer; só produtos com estoque)
const EXPIRY_TABS = [
  { key: 'vencidos', label: 'Vencidos', test: (d) => d < 0 },
  { key: 'semana', label: 'Esta semana', test: (d) => d >= 0 && d <= 7 },
  { key: 'mes', label: 'Este mês', test: (d) => d > 7 && d <= 30 },
  { key: 'tres', label: '3 meses', test: (d) => d > 30 && d <= 90 }
];

const pad2 = (n) => String(n).padStart(2, '0');
const isoOf = (y, m, d) => `${y}-${pad2(m)}-${pad2(d)}`;
const lastDayOf = (y, m) => new Date(y, m, 0).getDate();
const fullYear = (y) => (y < 100 ? 2000 + y : y);

// Entende a data digitada do jeito que vem na embalagem.
// dd/mm/aaaa, dd/mm/aa, mm/aaaa, mm/aa (mês e ano = último dia do mês), ou só os números: 31032027, 032027, 0327.
// Devolve { iso, monthOnly }, '' (vazio) ou null (não deu para entender).
function parseDayText(text) {
  const t = String(text || '').trim();
  if (!t) return '';
  const full = (d, m, y) => {
    y = fullYear(y);
    if (m < 1 || m > 12 || y < 2000 || y > 2100 || d < 1 || d > lastDayOf(y, m)) return null;
    return { iso: isoOf(y, m, d), monthOnly: false };
  };
  const month = (m, y) => {
    y = fullYear(y);
    if (m < 1 || m > 12 || y < 2000 || y > 2100) return null;
    return { iso: isoOf(y, m, lastDayOf(y, m)), monthOnly: true };
  };
  let m = t.match(/^(\d{1,2})\s*[\/.\-\s]\s*(\d{1,2})\s*[\/.\-\s]\s*(\d{2}|\d{4})$/);
  if (m) return full(+m[1], +m[2], +m[3]);
  m = t.match(/^(\d{1,2})\s*[\/.\-\s]\s*(\d{2}|\d{4})$/);
  if (m) return month(+m[1], +m[2]);
  if (/^\d+$/.test(t)) {
    if (t.length === 8) return full(+t.slice(0, 2), +t.slice(2, 4), +t.slice(4));
    if (t.length === 4) return month(+t.slice(0, 2), +t.slice(2));
    if (t.length === 6) {
      // 032027 (mês e ano) ou 310327 (dia, mês e ano com 2 dígitos)
      const asMonth = /^(19|20)/.test(t.slice(2)) ? month(+t.slice(0, 2), +t.slice(2)) : null;
      return asMonth || full(+t.slice(0, 2), +t.slice(2, 4), +t.slice(4));
    }
  }
  return null;
}

// Hoje + n meses (se o dia não existir no mês, fica no último dia dele)
function monthsFromToday(n) {
  const now = new Date();
  const total = now.getMonth() + n;
  const y = now.getFullYear() + Math.floor(total / 12);
  const month = (total % 12) + 1;
  return isoOf(y, month, Math.min(now.getDate(), lastDayOf(y, month)));
}

// "daqui a 4 meses", "venceu há 3 dias"…
function distanceLabel(days) {
  if (days === 0) return 'vence hoje';
  if (days === 1) return 'vence amanhã';
  const abs = Math.abs(days);
  let span;
  if (abs < 31) span = `${abs} ${abs === 1 ? 'dia' : 'dias'}`;
  else if (abs < 365) {
    const months = Math.round(abs / 30.4);
    span = `${months} ${months === 1 ? 'mês' : 'meses'}`;
  } else {
    const years = Math.floor(abs / 365);
    const rest = Math.round((abs - years * 365) / 30.4);
    span = `${years} ${years === 1 ? 'ano' : 'anos'}${rest ? ` e ${rest} ${rest === 1 ? 'mês' : 'meses'}` : ''}`;
  }
  return days < 0 ? `venceu há ${span}` : `daqui a ${span}`;
}

// Campo de validade com máscara: a pessoa digita só os números e as barras entram sozinhas
// (21 → 21/0 → 21/03/2027). "Só mês/ano" troca para mm/aaaa, para embalagens que trazem só isso
// (vale o último dia do mês). Também tem calendário e atalhos de prazo.
function validityField(value = '') {
  let mode = 'dia'; // 'dia' = dd/mm/aaaa · 'mes' = mm/aaaa
  let current = value || '';
  const text = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', 'aria-label': 'Validade' });
  const readout = h('p', { class: 'validity-read', 'aria-live': 'polite' });
  const calBtn = h('button', { type: 'button', class: 'validity-cal', 'aria-label': 'Escolher no calendário', title: 'Escolher no calendário', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' }, calendarIcon());
  const monthBtn = h('button', { type: 'button', class: 'chip chip-sm validity-month', 'aria-pressed': 'false', title: 'Para embalagens com só mês e ano' }, 'Só mês/ano');
  const clearBtn = h('button', { type: 'button', class: 'chip chip-sm validity-clear' }, 'Sem validade');

  const maxDigits = () => (mode === 'dia' ? 8 : 6);
  const applyMode = () => {
    text.placeholder = mode === 'dia' ? 'dd/mm/aaaa' : 'mm/aaaa';
    text.maxLength = mode === 'dia' ? 10 : 7;
    monthBtn.setAttribute('aria-pressed', String(mode === 'mes'));
  };

  // Põe as barras: só depois que vem o próximo número (assim apagar não "trava" na barra)
  const mask = (digits) => {
    if (mode === 'dia') {
      if (digits.length <= 2) return digits;
      if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
      return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
    }
    return digits.length <= 2 ? digits : `${digits.slice(0, 2)}/${digits.slice(2)}`;
  };

  // Lê o que está digitado. Incompleto não é erro: só pede para continuar.
  const evaluate = ({ final = false } = {}) => {
    const digits = text.value.replace(/\D/g, '');
    readout.className = 'validity-read';
    clearBtn.classList.toggle('hidden', !digits);
    if (!digits) { current = ''; readout.textContent = 'Sem validade: o produto não vence.'; return; }
    // dd/mm/aa (6 números) também vale quando a pessoa sai do campo
    const complete = mode === 'dia' ? digits.length === 8 || (final && digits.length === 6) : digits.length === 6 || (final && digits.length === 4);
    if (!complete) {
      current = null;
      readout.textContent = final
        ? `Data incompleta. Digite ${mode === 'dia' ? 'dia, mês e ano: 31/03/2027' : 'mês e ano: 03/2027'}.`
        : `Continue: ${mode === 'dia' ? 'dia/mês/ano' : 'mês/ano'}`;
      if (final) readout.classList.add('bad');
      return;
    }
    const parsed = parseDayText(mask(digits));
    if (!parsed) { current = null; readout.textContent = 'Essa data não existe. Confira o dia e o mês.'; readout.classList.add('bad'); return; }
    current = parsed.iso;
    const days = daysUntil(parsed.iso);
    readout.textContent = `Vence em ${fmtDay(parsed.iso)}${parsed.monthOnly ? ' (último dia do mês)' : ''} · ${distanceLabel(days)}`;
    readout.classList.add(days < 0 ? 'bad' : days <= EXPIRY_WARN_DAYS ? 'warn' : 'ok');
  };

  const showValue = (iso) => {
    if (!iso) { text.value = ''; return; }
    const [y, m, d] = iso.split('-');
    text.value = mode === 'dia' ? `${d}/${m}/${y}` : `${m}/${y}`;
  };

  text.addEventListener('input', () => {
    // Mantém o cursor depois do mesmo número em que ele estava
    const caretDigits = text.value.slice(0, text.selectionStart ?? text.value.length).replace(/\D/g, '').length;
    const digits = text.value.replace(/\D/g, '').slice(0, maxDigits());
    text.value = mask(digits);
    let pos = 0;
    for (let seen = 0; pos < text.value.length && seen < caretDigits; pos++) if (/\d/.test(text.value[pos])) seen++;
    try { text.setSelectionRange(pos, pos); } catch { /* campo sem foco */ }
    evaluate();
  });
  text.addEventListener('blur', () => {
    evaluate({ final: true });
    if (current) showValue(current); // completa o ano de 2 dígitos (27 → 2027)
  });

  const set = (iso) => { mode = 'dia'; applyMode(); current = iso || ''; showValue(current); evaluate(); text.dispatchEvent(new Event('change')); };

  monthBtn.addEventListener('click', () => {
    // Troca o formato aproveitando o que já foi digitado
    const keep = current;
    mode = mode === 'dia' ? 'mes' : 'dia';
    applyMode();
    if (keep) {
      const [y, m] = keep.split('-');
      showValue(mode === 'mes' ? keep : `${y}-${m}-${String(lastDayOf(+y, +m)).padStart(2, '0')}`);
    } else {
      text.value = mask(text.value.replace(/\D/g, '').slice(0, maxDigits()));
    }
    evaluate();
    text.focus();
    text.dispatchEvent(new Event('change'));
  });
  calBtn.addEventListener('click', (event) => {
    event.preventDefault();
    if (calBtn.getAttribute('aria-expanded') === 'true') { closeCalendar(); return; }
    openCalendar(calBtn, { value: current || '', years: true, onPick: set, onClear: () => set('') });
  });
  clearBtn.addEventListener('click', () => { set(''); text.focus(); });
  const shortcuts = [[3, '+3 meses'], [6, '+6 meses'], [12, '+1 ano'], [24, '+2 anos']].map(([n, label]) =>
    h('button', { type: 'button', class: 'chip chip-sm', title: `Hoje ${label.replace('+', 'mais ')}`, onclick: () => set(monthsFromToday(n)) }, label));

  applyMode();
  showValue(current);
  evaluate();
  return {
    wrap: h('div', { class: 'validity-field' },
      h('div', { class: 'validity-row' }, text, calBtn),
      h('div', { class: 'validity-chips' }, ...shortcuts, monthBtn, clearBtn),
      readout),
    text,
    // '' sem validade, null se incompleta ou inválida, ou AAAA-MM-DD
    read: () => { evaluate({ final: true }); return current; },
    peek: () => current, // enquanto digita (sem marcar erro)
    set
  };
}

// Com uma data por produto, ela é sempre a do que vence primeiro no estoque.
// Se o estoque estava zerado, vale a data do que chegou.
function mergedExpiry(current, stockBefore, incoming) {
  if (!incoming) return current || '';
  if (!current || stockBefore <= 0) return incoming;
  return incoming < current ? incoming : current;
}

// Explica qual data o produto vai mostrar depois de uma entrada com validade
function mergeMessage(p, incoming) {
  if (!incoming) return '';
  const stock = Number(p.quantity) || 0;
  const final = mergedExpiry(p.expiresAt, stock, incoming);
  return !p.expiresAt ? `O produto passa a ter validade: ${fmtDay(final)}.`
    : stock <= 0 ? `Como o estoque estava zerado, a validade passa a ser ${fmtDay(final)}.`
    : final === p.expiresAt && incoming !== p.expiresAt ? `O produto continua marcado com ${fmtDay(p.expiresAt)}, porque o que já estava no estoque vence primeiro.`
    : final !== p.expiresAt ? `O produto passa a ser marcado com ${fmtDay(final)}, que vence primeiro.` : '';
}

// Só trocar a data de validade (painel de validade e menu Mais do produto)
function openExpiryEdit(p) {
  if (state.level < 2) return;
  const validity = validityField(p.expiresAt || '');
  const errorEl = h('p', { class: 'form-error', role: 'alert' });
  const save = h('button', { type: 'submit', class: 'btn btn-primary' }, 'Salvar validade');
  const onsubmit = async (event) => {
    event.preventDefault();
    errorEl.textContent = '';
    const expiresAt = validity.read();
    if (expiresAt === null) { errorEl.textContent = 'Não entendi a data. Digite assim: 31/03/2027 ou 03/2027.'; return; }
    if (expiresAt === (p.expiresAt || '')) { closeModal(); return; }
    const { F, db } = state.fb;
    await busy(save, async () => {
      try {
        await F.updateDoc(F.doc(db, 'products', p.id), { expiresAt, updatedAt: F.serverTimestamp(), updatedBy: state.user.uid });
        closeModal();
        toast(expiresAt ? `Validade de ${p.name}: ${fmtDay(expiresAt)}.` : `${p.name} ficou sem validade.`, 'success');
      } catch (error) {
        errorEl.textContent = friendlyError(error);
      }
    });
  };
  const form = h('form', { class: 'stack-form', novalidate: true, onsubmit },
    h('p', { class: 'move-product' }, h('strong', {}, p.name), ` · ${fmtNum(p.quantity)} ${p.unit || 'un'} em estoque`),
    field('Validade', validity.wrap, 'Se o que vencia já saiu do estoque, coloque a data do que sobrou.'),
    errorEl,
    h('div', { class: 'modal-actions' }, h('button', { type: 'button', class: 'btn btn-ghost', onclick: closeModal }, 'Cancelar'), save));
  openModal({ title: 'Mudar validade', body: form });
  validity.text.focus();
}

// Painel: validade em faixas (Vencidos, Esta semana, Este mês, 3 meses)
function renderExpiryPanel() {
  const panel = $('#expiry-panel');
  panel.classList.toggle('hidden', !state.products.some((p) => p.expiresAt));
  const groups = Object.fromEntries(EXPIRY_TABS.map((t) => [t.key, []]));
  for (const p of state.products) {
    if (!p.expiresAt || (Number(p.quantity) || 0) <= 0) continue;
    const tab = EXPIRY_TABS.find((t) => t.test(daysUntil(p.expiresAt)));
    if (tab) groups[tab.key].push(p);
  }
  for (const list of Object.values(groups)) list.sort((a, b) => a.expiresAt.localeCompare(b.expiresAt));
  // Abre na primeira faixa com produtos, até a pessoa escolher outra
  if (!state.expiryTabPicked || !state.expiryTab) {
    state.expiryTab = EXPIRY_TABS.find((t) => groups[t.key].length)?.key || 'vencidos';
  }
  clear($('#expiry-tabs'), EXPIRY_TABS.map((t) => h('button', {
    type: 'button', class: `chip chip-sm exp-tab exp-tab-${t.key}`, 'aria-pressed': String(state.expiryTab === t.key),
    onclick: () => { state.expiryTab = t.key; state.expiryTabPicked = true; state.expiryShowAll = false; renderExpiryPanel(); }
  }, t.label, h('span', { class: 'exp-tab-count' }, fmtNum(groups[t.key].length)))));

  const items = groups[state.expiryTab];
  const canAct = state.level >= 2;
  const shown = state.expiryShowAll ? items : items.slice(0, 8);
  clear($('#expiry-list'), items.length
    ? shown.map((p) => {
        const days = daysUntil(p.expiresAt);
        const tone = days <= 0 ? 'out' : days <= EXPIRY_WARN_DAYS ? 'low' : 'ok';
        return h('li', { class: 'exp-item' },
          h('div', { class: 'list-main' },
            h('strong', {}, p.name),
            h('span', { class: 'muted small' }, `${fmtNum(p.quantity)} ${p.unit || 'un'} · vence ${fmtDay(p.expiresAt)}`)),
          h('div', { class: 'exp-item-side' },
            h('span', { class: `exp-badge ${tone}` }, distanceLabel(days).replace(/^./, (c) => c.toUpperCase())),
            canAct ? h('div', { class: 'exp-actions' },
              h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => openExpiryEdit(p) }, 'Mudar data'),
              h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => openMovement(p, 'saida') }, 'Saída')) : null));
      })
    : h('li', { class: 'empty' }, {
        vencidos: 'Nenhum produto vencido em estoque.',
        semana: 'Nada vence nos próximos 7 dias.',
        mes: 'Nada vence entre 8 e 30 dias.',
        tres: 'Nada vence entre 1 e 3 meses.'
      }[state.expiryTab]));
  const more = $('#expiry-more');
  more.classList.toggle('hidden', items.length <= 8);
  more.textContent = state.expiryShowAll ? 'Mostrar menos' : `Ver todos os ${fmtNum(items.length)}`;
}

// Produto com estoque que já venceu ou vence logo
const needsExpiryCare = (p) => (Number(p.quantity) || 0) > 0 && ['out', 'low'].includes(expiryInfo(p)?.tone);
const cardsMode = () => window.matchMedia('(max-width: 720px)').matches;

function stockStatus(p) {
  const qty = Number(p.quantity) || 0;
  const min = Number(p.minQuantity) || 0;
  if (qty === 0) return 'out';
  if (min > 0 && qty <= min) return 'low';
  return 'ok';
}

// =====================================================================
//  Estrutura da tela e navegação
// =====================================================================
function canSee(section) {
  const btn = $(`.nav-item[data-section="${section}"]`);
  return btn && state.level >= Number(btn.dataset.min);
}

function renderShell() {
  for (const el of $$('[data-min]')) el.classList.toggle('hidden', state.level < Number(el.dataset.min));
  // Itens do menu podem ter aparecido ou sumido (mudou o nível): a pílula acompanha
  requestAnimationFrame(() => syncHighlights());
  $('#who-name').textContent = myName();
  $('#who-user').textContent = state.profile?.username || '';
  $('#profile-user').value = state.profile?.username || '';
  const profileSector = $('#profile-sector');
  const hasDevOption = Array.from(profileSector.options).some((o) => o.value === DEV_SECTOR);
  const showDevOption = state.realLevel >= 5 || state.profile?.sector === DEV_SECTOR;
  if (showDevOption && !hasDevOption) profileSector.append(h('option', { value: DEV_SECTOR }, DEV_SECTOR));
  if (!showDevOption && hasDevOption) profileSector.querySelector(`option[value="${DEV_SECTOR}"]`).remove();
  // TI só aparece para admin ou para quem já é da TI (aí fica travado: só o admin tira)
  const hasTiOption = Array.from(profileSector.options).some((o) => o.value === TI_SECTOR);
  const showTiOption = state.realLevel >= 4 || state.profile?.sector === TI_SECTOR;
  if (showTiOption && !hasTiOption) profileSector.append(h('option', { value: TI_SECTOR }, TI_SECTOR));
  if (!showTiOption && hasTiOption) profileSector.querySelector(`option[value="${TI_SECTOR}"]`).remove();
  profileSector.value = state.profile?.sector || '';
  profileSector.disabled = (state.profile?.sector === DEV_SECTOR && state.realLevel < 5)
    || (state.profile?.sector === TI_SECTOR && state.realLevel < 4);
  const roleKey = isDevEmail(state.user?.email) ? 'dev' : isAdminEmail(state.user?.email) ? 'admin' : state.profile?.role;
  $('#who-role').textContent = ROLES[roleKey]?.label || '';
  $('#profile-role').textContent = ROLES[roleKey]?.label || '';
  const can = [...(ROLE_CAN[roleKey] || [])];
  // Da TI (e liberado): atende os chamados mesmo sem ser admin
  if (isSupport() && roleKey !== 'admin' && roleKey !== 'dev') can.push('Responder e resolver os chamados (setor TI)');
  clear($('#profile-role-can'), can.map((item) => h('li', {}, item)));
  $('#profile-role-box').classList.toggle('hidden', !can.length);
  $('#profile-role-more').textContent = roleKey === 'admin' || roleKey === 'dev'
    ? '' : 'Precisa fazer algo que não está aqui? Peça a um administrador para mudar o seu nível.';
  // Desenvolvedor aparece em roxo, como tudo que é do Dev
  $('#who-role').classList.toggle('role-dev', roleKey === 'dev');
  $('#profile-role').classList.toggle('role-dev', roleKey === 'dev');
  $('#profile-name').value = state.profile?.name || '';
  $('#profile-email').value = state.user?.email || '';
  renderEmailChange();
  $('#pw-username').value = state.profile?.username || state.user?.email || '';
  const first = myName().split(' ')[0];
  $('#greeting').textContent = `Olá, ${first}`;
  $('#today').textContent = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  if (state.level < 4) $('#pending-notice').classList.add('hidden');
}

// Teclado do celular: enquanto ele está aberto, a barra de baixo some
// (senão ela sobe junto com o teclado e fica no meio da tela).
function watchKeyboard() {
  const body = document.body;
  const typesText = (el) => Boolean(el?.matches?.('textarea, [contenteditable="true"], input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="hidden"]):not([type="file"]):not([type="range"]):not([type="color"])'))
    && !el.disabled && !el.readOnly;

  // 1) Assim que o campo recebe o toque (antes do teclado terminar de subir)
  document.addEventListener('focusin', (event) => { if (typesText(event.target)) body.classList.add('typing'); });
  // tocar de novo num campo que já estava selecionado (o teclado reabre, mas não há novo "focusin")
  document.addEventListener('pointerdown', (event) => { if (typesText(event.target)) body.classList.add('typing'); }, true);
  document.addEventListener('focusout', () => {
    setTimeout(() => { if (!typesText(document.activeElement)) body.classList.remove('typing'); }, 60);
  });

  // 2) Pela altura da tela: percebe quando o teclado fecha com o campo ainda selecionado
  const vv = window.visualViewport;
  let baseW = window.innerWidth;
  let baseH = window.innerHeight;
  let wasOpen = false;
  const check = () => {
    if (window.innerWidth !== baseW) { baseW = window.innerWidth; baseH = window.innerHeight; } // girou o celular
    const visible = vv ? Math.min(vv.height, window.innerHeight) : window.innerHeight;
    if (!wasOpen) baseH = Math.max(baseH, window.innerHeight);
    const open = baseH - visible > 150;
    body.classList.toggle('keyboard-open', open);
    if (wasOpen && !open) body.classList.remove('typing'); // fechou o teclado (botão voltar, "ok", etc.)
    wasOpen = open;
  };
  (vv || window).addEventListener('resize', check);
  window.addEventListener('orientationchange', () => setTimeout(check, 300));

  // 3) "Buscar"/"Ir" no teclado fecha o teclado e mostra o resultado
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target.matches?.('input[type="search"]') && isMobileDevice()) {
      event.preventDefault();
      event.target.blur();
    }
  });
}

// Menu do celular: abre por cima da tela inteira (a barra de atalhos fica embaixo)
function setMenu(open) {
  $('#sidebar').classList.toggle('open', open);
  document.body.classList.toggle('menu-open', open);
  $('#menu-toggle').setAttribute('aria-expanded', String(open));
  $('#tab-menu').setAttribute('aria-expanded', String(open));
  $('#tab-menu span:not(.tab-dot)').textContent = open ? 'Fechar' : 'Menu';
  syncHighlights();
  syncThemeGoo();
}


// Opções (computador): nome, baixar o app e tema ficam num quadro que abre
// pelo botão "Opções", no pé do menu lateral
function setAccount(open) {
  const foot = $('#sidebar-foot'); const btn = $('#who-btn');
  if (!foot || !btn) return;
  foot.classList.toggle('pop-open', open);
  btn.setAttribute('aria-expanded', String(open));
  if (open) requestAnimationFrame(syncThemeGoo);
}

// Barra de baixo (celular) e menu lateral (computador e programa) andam juntos
function syncHighlights() {
  syncTabbar();
  syncNavPill();
  syncThemeGoo();
}

// ---------- Pílula "gota" (barra de baixo e seletor de tema) ----------
// A pílula é montada com peças que só se DESLOCAM (transform): a ponta de trás, a ponta da
// frente e uma ponte esticada entre elas. Deslocamento o celular faz na placa de vídeo, sem
// depender do resto da tela; por isso a gota estica e se acomoda lisa, sem engasgar nem
// "pular" quando a tela nova está sendo montada. Cada parte tem duas camadas: a borda
// (atrás) e o preenchimento (na frente, 1px menor), para o contorno sair contínuo.
const GOO_STEPS = 36;
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const easeOutQuad = (t) => 1 - (1 - t) ** 2;
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const clamp01 = (t) => Math.min(1, Math.max(0, t));

function gooPieces(wrap) {
  if (!wrap._p) {
    wrap.textContent = '';
    const mk = (cls) => { const el = document.createElement('i'); el.className = cls; wrap.append(el); return el; };
    // a ordem importa: bordas atrás, preenchimento na frente
    wrap._p = {
      ea: mk('goo-edge goo-cap'), eb: mk('goo-edge goo-cap'), em: mk('goo-edge goo-bridge'),
      fa: mk('goo-fill goo-cap'), fb: mk('goo-fill goo-cap'), fm: mk('goo-fill goo-bridge')
    };
  }
  return wrap._p;
}

// Posição de cada peça para as duas pontas em "a" e "b"
function gooFrame(a, b, W) {
  const lo = Math.min(a, b);
  const len = Math.max(Math.abs(b - a), 0.01);
  return {
    ea: `translate3d(${a}px, 0, 0)`,
    eb: `translate3d(${b}px, 0, 0)`,
    em: `translate3d(${lo + W / 2}px, 0, 0) scaleX(${len})`,
    fa: `translate3d(${a + 1}px, 1px, 0)`,
    fb: `translate3d(${b + 1}px, 1px, 0)`,
    fm: `translate3d(${lo + W / 2}px, 1px, 0) scaleX(${len})`
  };
}

// Onde as duas pontas estão agora (no meio de uma animação, lê a posição de verdade)
function gooNow(wrap) {
  if (wrap._at == null) return null;
  const running = wrap._anims?.some((an) => an.playState === 'running');
  if (!running) return { a: wrap._at, b: wrap._at };
  const x = (el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).m41;
  return { a: x(wrap._p.ea), b: x(wrap._p.eb) };
}

function glideGoo(wrap, to, W, { min = -Infinity, max = Infinity } = {}) {
  const P = gooPieces(wrap);
  const resized = wrap._w !== W;
  if (resized) {
    P.ea.style.width = P.eb.style.width = `${W}px`;
    P.fa.style.width = P.fb.style.width = `${W - 2}px`;
    wrap._w = W;
  }
  const from = resized ? null : gooNow(wrap);
  wrap._anims?.forEach((an) => an.cancel());
  wrap._anims = null;
  wrap._at = to;
  const place = (a, b) => { const f = gooFrame(a, b, W); for (const k in P) P[k].style.transform = f[k]; };
  wrap.classList.add('show');
  if (!from || reducedMotion() || (Math.abs(from.a - to) < 0.5 && Math.abs(from.b - to) < 0.5)) { place(to, to); return; }
  // Fica parada onde está até a animação nova assumir (senão o navegador pode mostrar
  // o ponto final por um quadro e a gota "pisca" no lugar errado)
  place(from.a, from.b);

  // A ponta mais perto do destino vai na frente; a outra vem atrás e a gota estica no caminho
  const aLeads = Math.abs(to - from.a) <= Math.abs(to - from.b);
  const lead0 = aLeads ? from.a : from.b;
  const trail0 = aLeads ? from.b : from.a;
  const dir = Math.sign(to - trail0) || Math.sign(to - lead0) || 1;
  const travel = Math.max(Math.abs(to - lead0), Math.abs(to - trail0));
  const over = Math.min(5, travel * 0.05) * dir; // passa um tiquinho e volta (sem sair da barra)
  const keep = (x) => Math.min(max, Math.max(min, x));
  const frames = Object.fromEntries(Object.keys(P).map((k) => [k, []]));
  for (let i = 0; i <= GOO_STEPS; i += 1) {
    const t = i / GOO_STEPS;
    let lead = to + (lead0 - to) * (1 - easeOutQuad(clamp01(t / 0.6))) + over * Math.sin(Math.PI * clamp01((t - 0.32) / 0.6));
    let trail = trail0 + (to - trail0) * easeInOutCubic(clamp01((t - 0.12) / 0.88));
    lead = keep(lead);
    trail = keep(dir > 0 ? Math.min(trail, lead) : Math.max(trail, lead)); // a de trás nunca passa a da frente
    if (i === GOO_STEPS) { lead = to; trail = to; }
    const f = gooFrame(aLeads ? lead : trail, aLeads ? trail : lead, W);
    for (const k in P) frames[k].push({ transform: f[k] });
  }
  const duration = Math.round(Math.min(540, 380 + travel * 0.3));
  const anims = Object.keys(P).map((k) => P[k].animate(frames[k], { duration, easing: 'linear', fill: 'forwards' }));
  wrap._anims = anims;
  anims[0].finished.then(() => {
    if (wrap._anims !== anims) return; // já veio outra animação por cima
    place(to, to);
    anims.forEach((an) => an.cancel());
    wrap._anims = null;
  }).catch(() => {});
}

// ---------- Gota em pé (menu lateral do computador) ----------
// No computador a gota é UMA peça só (um retângulo redondo). O movimento anima a borda de
// cima e a altura juntas, com a borda da frente indo antes e a de trás vindo depois, então
// ela estica no caminho e se acomoda no item. Por ser uma peça única, não tem emenda nem
// como aparecer "partida" em nenhuma placa de vídeo ou zoom.
function glideGooY(wrap, to, { min = -Infinity, max = Infinity } = {}) {
  let el = wrap.querySelector('.goo-blob');
  if (!el) { wrap.textContent = ''; el = document.createElement('b'); el.className = 'goo-blob'; wrap.append(el); }
  const running = wrap._anim?.playState === 'running';
  let from = wrap._at;
  if (running) {
    const cs = getComputedStyle(el);
    const top = parseFloat(cs.top); from = { top, bot: top + parseFloat(cs.height) };
  }
  wrap._anim?.cancel();
  wrap._anim = null;
  wrap._at = to;
  const place = (top, bot) => { el.style.top = `${top}px`; el.style.height = `${bot - top}px`; };
  wrap.classList.add('show');
  if (!from || reducedMotion() || (Math.abs(from.top - to.top) < 0.5 && Math.abs(from.bot - to.bot) < 0.5)) { place(to.top, to.bot); return; }
  place(from.top, from.bot);

  // Descendo, a borda de baixo vai na frente e a de cima vem atrás (e o contrário subindo)
  const dir = Math.sign((to.top + to.bot) - (from.top + from.bot)) || 1;
  const travel = Math.max(Math.abs(to.top - from.top), Math.abs(to.bot - from.bot));
  const over = Math.min(5, travel * 0.05) * dir; // passa um tiquinho e volta, como no celular
  const keep = (y) => Math.min(max, Math.max(min, y));
  const lerp = (a, b, t) => a + (b - a) * t;
  const minH = 2 * 16;
  const frames = [];
  for (let i = 0; i <= GOO_STEPS; i += 1) {
    const t = i / GOO_STEPS;
    const lt = easeOutQuad(clamp01(t / 0.6));
    const tt = easeInOutCubic(clamp01((t - 0.12) / 0.88));
    const bump = over * Math.sin(Math.PI * clamp01((t - 0.32) / 0.6));
    let top; let bot;
    if (dir > 0) { bot = lerp(from.bot, to.bot, lt) + bump; top = lerp(from.top, to.top, tt); }
    else { top = lerp(from.top, to.top, lt) + bump; bot = lerp(from.bot, to.bot, tt); }
    top = keep(top); bot = keep(bot);
    if (bot - top < minH) { if (dir > 0) top = bot - minH; else bot = top + minH; }
    if (i === GOO_STEPS) { top = to.top; bot = to.bot; }
    frames.push({ top: `${top}px`, height: `${bot - top}px` });
  }
  const anim = el.animate(frames, { duration: Math.round(Math.min(540, 380 + travel * 0.3)), easing: 'linear', fill: 'forwards' });
  wrap._anim = anim;
  anim.finished.then(() => {
    if (wrap._anim !== anim) return; // já veio outra animação por cima
    place(to.top, to.bot);
    anim.cancel();
    wrap._anim = null;
  }).catch(() => {});
}

// Menu lateral: a gota desce ou sobe até a seção marcada, esticando no caminho
function syncNavPill() {
  const nav = $('#nav');
  const pill = $('#nav-pill');
  if (!nav || !pill) return;
  const target = $('#nav .nav-item.active:not(.hidden)');
  const phoneMenu = window.matchMedia('(max-width: 860px)').matches; // no celular o menu é uma grade
  if (phoneMenu || !target || !target.offsetHeight || !nav.offsetHeight) {
    // menu escondido: na próxima vez a gota só aparece no lugar
    pill.classList.remove('show');
    pill._at = null;
    return;
  }
  pill.classList.toggle('is-dev', target.classList.contains('nav-dev'));
  const items = $$('#nav .nav-item:not(.hidden)');
  const first = items[0]; const last = items[items.length - 1];
  glideGooY(pill, { top: target.offsetTop, bot: target.offsetTop + target.offsetHeight }, {
    min: first.offsetTop, max: last.offsetTop + last.offsetHeight
  });
}

// Ordem das telas no menu: decide de que lado a tela nova entra
const SECTION_ORDER = ['painel', 'produtos', 'movimentos', 'emprestimos', 'relatorio', 'cadastros', 'usuarios', 'historico', 'chamados', 'perfil', 'dev'];

// A tela nova entra com um leve deslize: de lado no celular (como quem passa as abas),
// de cima ou de baixo no computador (acompanhando a pílula do menu).
function animateSectionIn(section, previous) {
  const el = $(`#sec-${section}`);
  if (!el) return;
  const dir = Math.sign(SECTION_ORDER.indexOf(section) - SECTION_ORDER.indexOf(previous)) || 1;
  const phone = window.matchMedia('(max-width: 860px)').matches;
  el.style.setProperty('--enter-x', phone ? `${dir * 16}px` : '0px');
  el.style.setProperty('--enter-y', phone ? '0px' : `${dir * 12}px`);
  el.classList.remove('section-enter');
  void el.offsetWidth; // reinicia a animação
  el.classList.add('section-enter');
  const done = (event) => {
    if (event.target !== el) return; // ignora animações de dentro da tela
    el.classList.remove('section-enter');
    el.removeEventListener('animationend', done);
  };
  el.addEventListener('animationend', done);
}

// Barra de baixo: só UMA aba marcada. Com o menu aberto, é o "Fechar";
// numa tela que não tem atalho (Empréstimos, Relatório...), é o "Menu".
function syncTabbar() {
  const bar = $('#tabbar');
  const pill = $('#tab-pill');
  if (!bar || !pill) return;
  const open = $('#sidebar').classList.contains('open');
  const target = open ? $('#tab-menu')
    : $(`#tabbar .tab-item[data-section="${state.section}"]:not(.hidden)`) || $('#tab-menu');
  for (const tab of $$('#tabbar .tab-item')) {
    const on = tab === target;
    if (on && !tab.classList.contains('on')) {
      // reinicia a animação do ícone
      tab.classList.remove('on'); void tab.offsetWidth;
    }
    tab.classList.toggle('on', on);
  }
  const barBox = bar.getBoundingClientRect();
  const box = target.getBoundingClientRect();
  if (!barBox.width || !box.width) { pill._at = null; return; } // barra escondida (computador)
  const inset = 8;
  const tabs = $$('#tabbar .tab-item:not(.hidden)').map((t) => t.getBoundingClientRect().left - barBox.left + inset);
  glideGoo(pill, box.left - barBox.left + inset, box.width - inset * 2, { min: Math.min(...tabs), max: Math.max(...tabs) });
}

// Seletor de tema (Auto / Claro / Escuro): a mesma gota
function syncThemeGoo() {
  const box = $('.theme-options');
  if (!box) return;
  let wrap = box.querySelector('.goo');
  if (!wrap) { wrap = h('span', { class: 'goo goo-theme', 'aria-hidden': 'true' }); box.prepend(wrap); box.classList.add('has-goo'); }
  const target = box.querySelector('[aria-checked="true"]');
  if (!target || !box.offsetWidth || !target.offsetWidth) { wrap._at = null; wrap.classList.remove('show'); return; }
  const opts = $$('[data-theme-option]', box).map((b) => b.offsetLeft);
  glideGoo(wrap, target.offsetLeft, target.offsetWidth, { min: Math.min(...opts), max: Math.max(...opts) });
}

function showSection(section) {
  setAccount(false);
  if (section === 'chamados' && state.section && state.section !== 'chamados') state.prevSection = state.section;
  if (!canSee(section)) section = 'painel';
  const previous = state.section;
  const changed = previous !== section && !$('#view-app').classList.contains('hidden');
  state.section = section;
  document.body.dataset.section = section;
  setTitle(SECTION_NAMES[section] || (section === 'chamados' ? 'Chamados' : ''));
  if (section === 'dev') dev.render();
  for (const sec of $$('.section')) sec.classList.toggle('hidden', sec.id !== `sec-${section}`);
  for (const btn of $$('.nav-item')) {
    const active = btn.dataset.section === section;
    btn.classList.toggle('active', active);
    if (active) btn.setAttribute('aria-current', 'page'); else btn.removeAttribute('aria-current');
  }
  setMenu(false);
  if (changed) animateSectionIn(section, previous);
  if (section === 'relatorio') loadReport();
  if (location.hash !== `#${section}`) history.replaceState(null, '', `#${section}`);
}

function renderAll() {
  renderFilters();
  renderDashboard();
  renderProducts();
  renderMovements();
  renderTaxonomy();
  renderLoans();
  state.report.stale = true; // o relatório recarrega na próxima vez que abrir
}

// =====================================================================
//  Nível Dev: ver como, configuração geral, faixas e atualização forçada
// =====================================================================
const dev = createDev({
  state, ROLES, APP_VERSION, SDK_VERSION,
  auditEntry: (...args) => auditEntry(...args),
  myName: () => myName(),
  reportError: (e) => reportError(e, 'dev'),
  isDesktopApp: () => isDesktopApp(),
  setViewAs,
  ignoreReloadToken: (token) => { state.reloadToken = token; },
  logAudit: async (action, detail) => {
    try { const { F, db } = state.fb; await F.addDoc(F.collection(db, 'audit'), auditEntry(action, detail)); } catch { /* opcional */ }
  }
});

function setViewAs(level) {
  if (state.realLevel < 5) return;
  state.viewAs = level || null;
  state.level = state.viewAs || state.realLevel;
  renderShell();
  renderAll();
  renderUsers();
  renderAudit();
  renderBanners();
  showSection(level ? 'painel' : 'dev');
  toast(level ? `Vendo como ${Object.values(ROLES).find((r) => r.level === level)?.label}.` : 'De volta ao modo Dev.', 'success');
}

function listenConfig() {
  const { F, db } = state.fb;
  F.onSnapshot(F.doc(db, 'config', 'app'), (snap) => {
    const before = state.config;
    state.config = snap.exists() ? snap.data() : {};
    // Atualização forçada: o primeiro valor visto é a referência; se mudar depois, recarrega.
    const token = state.config.reloadToken || '';
    if (state.reloadToken === undefined) state.reloadToken = token;
    else if (token && token !== state.reloadToken) { state.reloadToken = token; scheduleReload(); }
    renderBanners();
    dev.onConfig();
    // Manutenção ligou/desligou: reavalia a tela de quem está logado
    if (before && Boolean(before.maintenance) !== Boolean(state.config.maintenance) && state.profile && state.user?.emailVerified) {
      applyProfile(state.profile);
    }
  }, () => { state.config = state.config || {}; });
}

let reloadTimer = null;
function scheduleReload() {
  clearInterval(reloadTimer);
  let left = 10;
  state.reloadCountdown = left;
  renderBanners();
  reloadTimer = setInterval(() => {
    left -= 1;
    state.reloadCountdown = left;
    renderBanners();
    if (left <= 0) { clearInterval(reloadTimer); location.reload(); }
  }, 1000);
}

function renderBanners() {
  const box = $('#banners');
  const items = [];
  const cfg = state.config || {};
  if (state.reloadCountdown !== undefined) {
    items.push(h('div', { class: 'banner banner-update', role: 'status' },
      h('span', {}, `Uma versão nova do sistema foi publicada. Atualizando em ${Math.max(0, state.reloadCountdown)}s…`),
      h('button', { type: 'button', class: 'banner-btn', onclick: () => location.reload() }, 'Atualizar agora')));
  }
  if (cfg.maintenance && state.realLevel >= 5) {
    items.push(h('div', { class: 'banner banner-warn' },
      h('span', {}, 'Modo manutenção ligado'),
      h('button', { type: 'button', class: 'banner-btn', onclick: () => { showSection('dev'); $('[data-devtab="avisos"]')?.click(); } }, 'Gerenciar')));
  }
  if (cfg.notice) {
    const custom = isHexColor(cfg.noticeColor);
    items.push(h('div', {
      class: `banner ${custom ? 'banner-custom' : cfg.noticeTone === 'warn' ? 'banner-warn' : 'banner-info'}`,
      role: 'status',
      style: custom ? { backgroundColor: cfg.noticeColor, color: readableText(cfg.noticeColor) } : undefined
    }, h('span', {}, cfg.notice)));
  }
  if (state.viewAs && state.realLevel >= 5) {
    const label = Object.values(ROLES).find((r) => r.level === state.viewAs)?.label || '';
    items.push(h('div', { class: 'banner banner-viewas' },
      h('span', {}, `Vendo como ${label}`),
      h('button', { type: 'button', class: 'banner-btn', onclick: () => setViewAs(null) }, 'Voltar ao modo Dev')));
  }
  clear(box, items);
  document.body.classList.toggle('has-banner', items.length > 0);
  document.body.style.setProperty('--banner-h', `${box.offsetHeight}px`);
}

// =====================================================================
//  Painel
// =====================================================================
const PANEL_LIST_TITLES = {
  todos: 'Todos os produtos', cheio: 'Estoque em dia', baixo: 'Estoque baixo', falta: 'Sem estoque'
};

function renderDashboard() {
  const low = state.products.filter((p) => stockStatus(p) !== 'ok');

  // Caixas do resumo: a quantidade de cada uma e qual está marcada
  for (const box of $$('#stats .kpi')) {
    const key = box.dataset.panel;
    const n = key === 'todos' ? state.products.length : state.products.filter((p) => matchesStock(p, key)).length;
    box.querySelector('.kpi-value').textContent = fmtNum(n);
    box.setAttribute('aria-pressed', String(key === state.panelFilter));
  }

  // Lista da esquerda: sem caixa marcada, mostra o que precisa de reposição;
  // com uma caixa marcada, mostra os produtos daquela caixa
  const key = state.panelFilter;
  const pool = key === 'todos' ? state.products : key ? state.products.filter((p) => matchesStock(p, key)) : low;
  const sorted = [...pool].sort((a, b) => (key === 'todos' || key === 'cheio') ? a.name.localeCompare(b.name, 'pt-BR') : ratio(a) - ratio(b));
  $('#low-title').textContent = PANEL_LIST_TITLES[key] || 'Precisam de reposição';
  const emptyText = !state.products.length ? 'Nenhum produto cadastrado ainda.'
    : key === 'cheio' ? 'Nenhum produto com o estoque em dia.'
    : key === 'baixo' ? 'Nenhum produto com estoque baixo.'
    : key === 'falta' ? 'Nenhum produto sem estoque.'
    : 'Tudo acima do estoque mínimo.';
  clear($('#low-list'), sorted.length
    ? sorted.slice(0, 8).map((p) => h('li', {},
        h('div', { class: 'list-main' }, h('strong', {}, p.name), h('span', { class: 'muted small' }, [catName(p.categoryId), p.location].filter(Boolean).join(' · ') || 'Sem grupo')),
        tide(p)))
    : h('li', { class: 'empty' }, emptyText));
  const more = $('#low-more');
  more.classList.toggle('hidden', sorted.length <= 8);
  more.textContent = `Ver os ${fmtNum(sorted.length)} em Produtos`;

  // Validade: em faixas, só o que ainda tem em estoque
  renderExpiryPanel();

  // Empréstimos atrasados
  const late = state.loans.filter((l) => loanState(l) === 'atrasado');
  const notice = $('#loans-notice');
  notice.classList.toggle('hidden', !late.length);
  if (late.length) {
    clear(notice,
      h('span', {}, h('strong', {}, late.length === 1 ? '1 empréstimo atrasado.' : `${late.length} empréstimos atrasados.`),
        ' Já passou da data de devolução.'),
      h('span', { class: 'notice-go' }, 'Ver empréstimos'));
  }
  const badge = $('#loans-badge');
  badge.textContent = late.length;
  badge.classList.toggle('hidden', !late.length);

  const recent = state.movements.slice(0, 8);
  clear($('#recent-list'), recent.length
    ? recent.map((m) => h('li', {},
        h('div', { class: 'list-main' }, h('strong', {}, m.productName), h('span', { class: 'muted small' }, `${m.byName} · ${fmtDateTime(m.at)}`)),
        moveBadge(m)))
    : h('li', { class: 'empty' }, 'As entradas e saídas aparecem aqui.'));
}

function ratio(p) {
  const min = Number(p.minQuantity) || 0;
  return min ? (Number(p.quantity) || 0) / min : (Number(p.quantity) || 0);
}

// Régua de maré: barra de nível do estoque comparada ao mínimo
function tide(p) {
  const qty = Number(p.quantity) || 0;
  const min = Number(p.minQuantity) || 0;
  const scale = Math.max(min * 3, qty, 1);
  const status = stockStatus(p);
  const label = status === 'out' ? 'Zerado' : status === 'low' ? `No mínimo (${fmtNum(min)})` : min ? `Mínimo ${fmtNum(min)}` : 'Sem mínimo definido';
  return h('div', { class: `tide-gauge ${status}`, title: label },
    h('span', { class: 'tide-qty' }, fmtNum(qty), h('span', { class: 'tide-unit' }, ` ${p.unit || 'un'}`)),
    h('span', { class: 'tide-track', 'aria-hidden': 'true' },
      h('span', { class: 'tide-fill', style: { width: `${Math.min(100, (qty / scale) * 100)}%` } }),
      min ? h('span', { class: 'tide-min', style: { left: `${Math.min(100, (min / scale) * 100)}%` } }) : null),
    h('span', { class: 'sr-only' }, label));
}

function moveBadge(m) {
  const sign = m.type === 'saida' ? '−' : m.type === 'ajuste' ? '=' : '+';
  return h('span', { class: `move-badge ${m.type}` }, `${sign}${fmtNum(m.quantity)}`);
}

// =====================================================================
//  Produtos
// =====================================================================
function renderFilters() {
  const fill = (select, list, allLabel) => {
    const current = select.value;
    clear(select, h('option', { value: '' }, allLabel), list.map((c) => h('option', { value: c.id }, c.name)));
    select.value = list.some((c) => c.id === current) ? current : '';
  };
  fill($('#filter-category'), state.categories, 'Todos os grupos');
  fill($('#filter-group'), state.groups, 'Todos os setores');
}

function filteredProducts() {
  const term = normalize($('#product-search').value);
  const cat = $('#filter-category').value;
  const grp = $('#filter-group').value;
  return state.products.filter((p) => {
    if (cat && p.categoryId !== cat) return false;
    if (grp && p.groupId !== grp) return false;
    if (!matchesStock(p, state.stockFilter)) return false;
    if (!term) return true;
    return normalize(`${p.name} ${p.code} ${p.location} ${catName(p.categoryId)} ${groupName(p.groupId)}`).includes(term);
  });
}

function matchesStock(p, filter) {
  if (!filter) return true;
  const status = stockStatus(p);
  if (filter === 'falta') return status === 'out';
  if (filter === 'baixo') return status === 'low';
  if (filter === 'cheio') return status === 'ok';
  if (filter === 'repor') return status !== 'ok';
  if (filter === 'validade') return needsExpiryCare(p);
  return true;
}

// Atalhos de estoque embaixo da busca, com quantos produtos há em cada um
function renderStockChips() {
  for (const chip of $$('#stock-chips .kpi')) {
    const key = chip.dataset.stock;
    chip.setAttribute('aria-pressed', String(key === state.stockFilter));
    chip.querySelector('.kpi-value').textContent = fmtNum(state.products.filter((p) => matchesStock(p, key)).length);
    if (key === 'validade') chip.classList.toggle('hidden', !state.products.some((p) => p.expiresAt) && state.stockFilter !== 'validade');
  }
}

function renderProducts() {
  renderStockChips();
  const list = filteredProducts();
  $('#product-count').textContent = list.length === state.products.length
    ? `${fmtNum(list.length)} ${list.length === 1 ? 'produto' : 'produtos'}`
    : `${fmtNum(list.length)} de ${fmtNum(state.products.length)} produtos`;

  if (!list.length) {
    const msg = state.products.length
      ? 'Nenhum produto com esses filtros.'
      : state.level >= 2 ? 'Nenhum produto ainda. Clique em "Novo produto" para cadastrar o primeiro.' : 'Nenhum produto cadastrado ainda.';
    clear($('#product-rows'), h('tr', {}, h('td', { colspan: 6, class: 'empty' }, msg)));
    return;
  }

  clear($('#product-rows'), list.map((p) => {
    const actions = [];
    if (state.level >= 2) {
      const go = (type) => (cardsMode() ? openQuick(p, type) : openMovement(p, type));
      actions.push(
        h('button', { type: 'button', class: 'btn btn-sm btn-in', onclick: () => go('entrada') }, 'Entrada'),
        h('button', { type: 'button', class: 'btn btn-sm btn-out', onclick: () => go('saida'), disabled: !p.quantity }, 'Saída'));
      if (state.level >= 3) {
        const menu = h('details', { class: 'more' },
          h('summary', { class: 'btn btn-sm btn-ghost', 'aria-label': `Mais ações para ${p.name}` }, 'Mais'),
          h('div', { class: 'more-menu', role: 'menu' },
            h('button', { type: 'button', role: 'menuitem', onclick: () => { menu.open = false; openProductForm(p); } }, 'Editar'),
            h('button', { type: 'button', role: 'menuitem', onclick: () => { menu.open = false; openMovement(p, 'ajuste'); } }, 'Contagem de estoque'),
            h('button', { type: 'button', role: 'menuitem', onclick: () => { menu.open = false; openExpiryEdit(p); } }, p.expiresAt ? 'Mudar validade' : 'Informar validade'),
            h('button', { type: 'button', role: 'menuitem', disabled: !p.quantity, onclick: () => { menu.open = false; openLoanForm(p); } }, 'Emprestar'),
            h('button', { type: 'button', role: 'menuitem', class: 'danger', onclick: () => { menu.open = false; deleteProduct(p); } }, 'Excluir')));
        actions.push(menu);
      } else {
        actions.push(h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => openProductForm(p) }, 'Editar'));
      }
    }
    const meta = [catName(p.categoryId), groupName(p.groupId), p.location].filter(Boolean).join(' · ');
    const exp = expiryInfo(p);
    const quickOpen = state.quick?.id === p.id && cardsMode() && state.level >= 2;
    return h('tr', { class: `row-${stockStatus(p)}${quickOpen ? ' has-quick' : ''}` },
      h('td', {}, h('strong', { class: 'cell-title' }, p.name), p.code ? h('span', { class: 'cell-sub' }, p.code) : null,
        meta ? h('span', { class: 'cell-sub show-sm' }, meta) : null,
        exp ? h('span', { class: `exp-badge ${exp.tone}${(Number(p.quantity) || 0) === 0 ? ' faded' : ''}` }, exp.label) : null),
      h('td', { class: 'hide-sm' }, catName(p.categoryId) || h('span', { class: 'muted' }, '—')),
      h('td', { class: 'hide-sm' }, groupName(p.groupId) || h('span', { class: 'muted' }, '—')),
      h('td', { class: 'hide-sm' }, p.location || h('span', { class: 'muted' }, '—')),
      h('td', { class: 'col-qty' }, tide(p)),
      h('td', { class: 'col-actions' }, h('div', { class: 'row-actions' }, actions)),
      quickOpen ? quickPanel(p) : null);
  }));
}

// ---------- Entrada/saída rápida (celular): − 1 + e confirmar, sem abrir janela ----------
function openQuick(p, type) {
  state.quick = state.quick?.id === p.id && state.quick.type === type ? null : { id: p.id, type, qty: 1 };
  renderProducts();
  if (state.quick) requestAnimationFrame(() => $('.quick-go')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
}

function quickPanel(p) {
  const q = state.quick;
  const isOut = q.type === 'saida';
  const max = isOut ? (Number(p.quantity) || 0) : 1000000000;
  if (q.qty > max) q.qty = Math.max(1, max);
  const input = h('input', { type: 'number', min: 1, max, step: 1, inputmode: 'numeric', value: q.qty, class: 'quick-qty', 'aria-label': 'Quantidade' });
  const go = h('button', { type: 'button', class: `btn quick-go ${isOut ? 'btn-out-solid' : 'btn-in-solid'}` });
  const sync = () => {
    const n = intOrNull(input.value) || 0;
    go.textContent = `${isOut ? 'Tirar' : 'Pôr'} ${fmtNum(n)} ${p.unit || 'un'}`;
    go.disabled = !n || n > max;
  };
  const set = (n) => { const v = Math.max(1, Math.min(max, n)); input.value = v; q.qty = v; sync(); };
  input.addEventListener('input', () => { q.qty = intOrNull(input.value) || 1; sync(); });

  // Entrada rápida (celular): validade do que chegou, igual à janela de Entrada do computador.
  // O que foi digitado fica guardado em state.quick, porque a lista é redesenhada quando o estoque muda.
  const validity = isOut ? null : validityField(q.exp || '');
  const expNote = h('p', { class: 'muted small validity-merge', 'aria-live': 'polite' });
  const expBox = validity ? h('div', { class: `quick-exp${p.expiresAt || q.showExp ? '' : ' hidden'}` },
    field('Validade do que chegou', validity.wrap, p.expiresAt ? `Hoje: ${fmtDay(p.expiresAt)}. Em branco se for a mesma.` : 'Opcional.'),
    expNote) : null;
  const expLink = validity && !p.expiresAt && !q.showExp ? h('button', { type: 'button', class: 'link small made-link',
    onclick: () => { q.showExp = true; expBox.classList.remove('hidden'); expLink.classList.add('hidden'); validity.text.focus(); } }, '+ Informar validade') : null;
  if (validity) {
    const keep = () => { q.exp = validity.peek() || ''; expNote.textContent = mergeMessage(p, validity.peek()); };
    validity.text.addEventListener('input', keep);
    validity.text.addEventListener('change', keep);
    keep();
  }

  go.addEventListener('click', () => {
    const n = intOrNull(input.value);
    if (!n) return;
    const incoming = validity && !expBox.classList.contains('hidden') ? validity.read() : '';
    if (incoming === null) { haptic('erro'); toast('Confira a validade: digite assim 31/03/2027 (ou deixe em branco).', 'error'); validity.text.focus(); return; }
    haptic();
    busy(go, async () => {
      try {
        await registerMovement(p, q.type, n, '', { expiresAt: incoming });
        state.quick = null;
        toast(isOut ? `Saída de ${fmtNum(n)} ${p.unit || 'un'} registrada.` : `Entrada de ${fmtNum(n)} ${p.unit || 'un'} registrada.`, 'success');
        renderProducts();
      } catch (error) {
        haptic('erro');
        toast(friendlyError(error), 'error');
      }
    });
  });
  sync();
  return h('td', { class: 'col-quick' },
    h('div', { class: `quick quick-${q.type}` },
      h('div', { class: 'quick-head' },
        h('span', { class: 'quick-title' }, isOut ? 'Saída rápida' : 'Entrada rápida'),
        h('button', { type: 'button', class: 'link', onclick: () => { state.quick = null; renderProducts(); openMovement(p, q.type); } }, 'Anotar detalhes'),
        h('button', { type: 'button', class: 'icon-btn quick-close', 'aria-label': 'Fechar', onclick: () => { state.quick = null; renderProducts(); } }, '✕')),
      h('div', { class: 'quick-row' },
        h('button', { type: 'button', class: 'btn quick-step', 'aria-label': 'Menos um', onclick: () => { haptic(); set((intOrNull(input.value) || 1) - 1); } }, '−'),
        input,
        h('button', { type: 'button', class: 'btn quick-step', 'aria-label': 'Mais um', onclick: () => { haptic(); set((intOrNull(input.value) || 0) + 1); } }, '+'),
        go),
      h('div', { class: 'quick-presets' },
        [5, 10, 20].map((n) => h('button', { type: 'button', class: 'chip', disabled: n > max, onclick: () => set(n) }, String(n))),
        isOut && max > 1 ? h('button', { type: 'button', class: 'chip', onclick: () => set(max) }, `Tudo (${fmtNum(max)})`) : null),
      expLink,
      expBox));
}

function openProductForm(product = null) {
  if (state.level < 2) return;
  const editing = Boolean(product);
  const p = product || {};
  const inputs = {
    name: h('input', { type: 'text', required: true, maxlength: 120, value: p.name || '' }),
    code: h('input', { type: 'text', maxlength: 40, value: p.code || '', placeholder: 'Ex.: MED-001' }),
    category: selectEl({}, [{ value: '', label: 'Sem grupo' }, ...state.categories.map((c) => ({ value: c.id, label: c.name }))], p.categoryId),
    group: selectEl({}, [{ value: '', label: 'Sem setor' }, ...state.groups.map((g) => ({ value: g.id, label: g.name }))], p.groupId),
    unit: selectEl({}, UNITS.map((u) => ({ value: u, label: u })), p.unit || 'un'),
    quantity: h('input', { type: 'number', min: 0, max: 1000000000, step: 1, value: editing ? p.quantity : 0, disabled: editing, inputmode: 'numeric' }),
    min: h('input', { type: 'number', min: 0, max: 1000000000, step: 1, value: p.minQuantity ?? 0, inputmode: 'numeric' }),
    location: h('input', { type: 'text', maxlength: 80, value: p.location || '', placeholder: 'Ex.: Almoxarifado, prateleira 2' }),
    notes: h('textarea', { maxlength: 500, rows: 2 }, p.notes || ''),
    made: dateInput(p.madeAt, { label: 'Escolher data', max: isoDay(new Date()) }),
    validity: validityField(p.expiresAt || '')
  };
  // Fabricação quase nunca é usada: fica escondida atrás de um link (aparece se o produto já tiver)
  const madeBox = h('div', { class: `span-2${p.madeAt ? '' : ' hidden'}` }, field('Fabricado em', inputs.made.wrap, 'Opcional'));
  const madeLink = h('button', { type: 'button', class: `link small made-link span-2${p.madeAt ? ' hidden' : ''}`,
    onclick: () => { madeBox.classList.remove('hidden'); madeLink.classList.add('hidden'); } }, '+ Data de fabricação');
  const errorEl = h('p', { class: 'form-error', role: 'alert' });
  const noTaxonomy = !state.categories.length && !state.groups.length;

  const form = h('form', { class: 'grid-form', novalidate: true, onsubmit: (e) => saveProduct(e, product, inputs, errorEl) },
    h('div', { class: 'span-2' }, field('Nome do produto', inputs.name)),
    field('Código', inputs.code),
    field('Unidade', inputs.unit),
    field('Grupo', inputs.category, 'Tipo do item: Papelaria, Limpeza…'),
    field('Setor', inputs.group, 'A quem pertence: Secretaria, Laboratório…'),
    field(editing ? 'Quantidade atual' : 'Quantidade inicial', inputs.quantity, editing ? 'Para mudar, use Entrada, Saída ou Contagem.' : null),
    field('Estoque mínimo', inputs.min, 'Abaixo disso o produto aparece em "Precisam de reposição".'),
    h('div', { class: 'span-2' }, field('Onde fica', inputs.location)),
    h('div', { class: 'span-2' }, field('Validade', inputs.validity.wrap, `Opcional: em branco, o produto não vence. O aviso aparece ${EXPIRY_WARN_DAYS} dias antes.`)),
    madeLink,
    madeBox,
    h('div', { class: 'span-2' }, field('Observações', inputs.notes)),
    noTaxonomy ? h('p', { class: 'muted small span-2' }, state.level >= 3 ? 'Dica: crie grupos e setores em "Grupos e setores" para organizar melhor.' : 'Ainda não há grupos nem setores. Um gestor pode criá-los.') : null,
    h('div', { class: 'span-2' }, errorEl),
    h('div', { class: 'modal-actions span-2' },
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: closeModal }, 'Cancelar'),
      h('button', { type: 'submit', class: 'btn btn-primary' }, editing ? 'Salvar alterações' : 'Cadastrar produto')));

  openModal({ title: editing ? 'Editar produto' : 'Novo produto', body: form, wide: true });
}

function intOrNull(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= 1000000000 ? n : null;
}

async function saveProduct(event, product, inputs, errorEl) {
  event.preventDefault();
  errorEl.textContent = '';
  const name = inputs.name.value.trim();
  const minQuantity = intOrNull(inputs.min.value);
  const quantity = product ? product.quantity : intOrNull(inputs.quantity.value);
  if (!name) { errorEl.textContent = 'Dê um nome ao produto.'; return; }
  if (quantity === null || minQuantity === null) { errorEl.textContent = 'Quantidades precisam ser números inteiros, de 0 para cima.'; return; }
  const expiresAt = inputs.validity.read();
  if (expiresAt === null) { errorEl.textContent = 'Não entendi a validade. Digite assim: 31/03/2027 ou 03/2027 (ou deixe em branco).'; return; }
  const madeAt = inputs.made.input.value;
  const withExpiry = Boolean(expiresAt || madeAt);
  if (madeAt && expiresAt && madeAt > expiresAt) { errorEl.textContent = 'A data de fabricação está depois da validade.'; return; }

  const dup = state.products.find((p) => p.id !== product?.id && normalize(p.name) === normalize(name));
  if (dup && !product) {
    const go = await confirmDialog({ title: 'Produto parecido', message: `Já existe "${dup.name}". Cadastrar mesmo assim?`, confirmLabel: 'Cadastrar' });
    if (!go) { openProductForm(); return; }
  }

  const { F, db } = state.fb;
  const data = {
    name,
    code: inputs.code.value.trim(),
    categoryId: inputs.category.value,
    groupId: inputs.group.value,
    unit: inputs.unit.value,
    minQuantity,
    location: inputs.location.value.trim(),
    notes: inputs.notes.value.trim(),
    updatedAt: F.serverTimestamp(),
    updatedBy: state.user.uid
  };
  // Só manda os campos de validade quando são usados (ou para apagar uma validade que existia)
  if (withExpiry || product?.expiresAt || product?.madeAt) Object.assign(data, { madeAt, expiresAt });

  await busy(event.submitter, async () => {
    try {
      if (product) {
        await F.updateDoc(F.doc(db, 'products', product.id), data);
        toast('Produto salvo.', 'success');
      } else {
        const ref = F.doc(F.collection(db, 'products'));
        const batch = F.writeBatch(db);
        const full = { ...data, quantity, createdAt: F.serverTimestamp(), createdBy: state.user.uid };
        if (quantity > 0) {
          const movRef = F.doc(F.collection(db, 'movements'));
          full.lastMovementId = movRef.id;
          batch.set(movRef, {
            productId: ref.id, productName: name, type: 'inicial', quantity, before: 0, after: quantity,
            note: 'Cadastro do produto', by: state.user.uid, byName: myName(), at: F.serverTimestamp()
          });
        }
        batch.set(ref, full);
        await batch.commit();
        toast('Produto cadastrado.', 'success');
      }
      closeModal();
    } catch (error) {
      errorEl.textContent = friendlyError(error);
    }
  });
}

async function deleteProduct(p) {
  if (state.level < 3) return;
  const ok = await confirmDialog({
    title: 'Excluir produto',
    message: `Excluir "${p.name}"? O histórico de movimentações continua guardado.`,
    confirmLabel: 'Excluir produto',
    danger: true
  });
  if (!ok) return;
  const { F, db } = state.fb;
  try {
    const batch = F.writeBatch(db);
    batch.delete(F.doc(db, 'products', p.id));
    batch.set(F.doc(F.collection(db, 'audit')), auditEntry('Produto excluído', `${p.name} (estoque: ${p.quantity} ${p.unit || 'un'})`));
    await batch.commit();
    toast('Produto excluído.', 'success');
  } catch (error) {
    reportError(error);
  }
}

function auditEntry(action, detail) {
  return {
    action,
    detail: String(detail).slice(0, 300),
    actorUid: state.user.uid,
    actorName: myName(),
    at: state.fb.F.serverTimestamp()
  };
}

// =====================================================================
//  Entradas, saídas e contagem
// =====================================================================
function openMovement(p, type) {
  if (state.level < 2 || (type === 'ajuste' && state.level < 3)) return;
  const titles = { entrada: 'Registrar entrada', saida: 'Registrar saída', ajuste: 'Contagem de estoque' };
  const qtyLabel = { entrada: 'Quantidade que chegou', saida: 'Quantidade que saiu', ajuste: 'Quantidade contada na prateleira' };
  const notePh = { entrada: 'Ex.: Nota fiscal 1234, doação', saida: 'Ex.: Para a sala 3B, prof. Ana', ajuste: 'Ex.: Inventário de fim de semestre' };

  const qty = h('input', { type: 'number', min: type === 'ajuste' ? 0 : 1, max: type === 'saida' ? p.quantity : 1000000000, step: 1, required: true, inputmode: 'numeric', value: type === 'ajuste' ? p.quantity : '' });
  // Entrada: validade do que chegou. Produto com validade já mostra o campo; sem validade, fica atrás de um link.
  const validity = type === 'entrada' ? validityField('') : null;
  const validityNote = h('p', { class: 'muted small validity-merge', 'aria-live': 'polite' });
  const validityBox = validity ? h('div', { class: p.expiresAt ? '' : 'hidden' },
    field('Validade do que chegou', validity.wrap, p.expiresAt ? `Hoje o produto está marcado com ${fmtDay(p.expiresAt)}. Deixe em branco se for a mesma.` : 'Opcional.'),
    validityNote) : null;
  const validityLink = validity && !p.expiresAt ? h('button', { type: 'button', class: 'link small made-link',
    onclick: () => { validityBox.classList.remove('hidden'); validityLink.classList.add('hidden'); validity.text.focus(); } }, '+ Informar validade') : null;
  // Explica qual data o produto vai mostrar depois da entrada
  const explainMerge = () => { validityNote.textContent = mergeMessage(p, validity.peek()); };
  if (validity) {
    validity.text.addEventListener('input', explainMerge);
    validity.text.addEventListener('change', explainMerge);
  }
  const note = h('input', { type: 'text', maxlength: 200, placeholder: notePh[type] });
  const preview = h('p', { class: 'move-preview', 'aria-live': 'polite' });
  const errorEl = h('p', { class: 'form-error', role: 'alert' });

  const updatePreview = () => {
    const n = intOrNull(qty.value);
    if (n === null) { preview.textContent = `Estoque atual: ${fmtNum(p.quantity)} ${p.unit || 'un'}`; return; }
    const after = type === 'entrada' ? p.quantity + n : type === 'saida' ? p.quantity - n : n;
    preview.textContent = `Estoque: ${fmtNum(p.quantity)} → ${fmtNum(after)} ${p.unit || 'un'}`;
    preview.classList.toggle('bad', after < 0);
  };
  qty.addEventListener('input', updatePreview);
  updatePreview();

  const form = h('form', { class: 'stack-form', novalidate: true, onsubmit: (e) => saveMovement(e, p, type, qty, note, errorEl, validity) },
    h('p', { class: 'move-product' }, h('strong', {}, p.name), p.code ? ` · ${p.code}` : ''),
    field(qtyLabel[type], qty),
    validityBox,
    validityLink,
    field(type === 'saida' ? 'Para onde / para quem' : 'Observação', note),
    preview,
    errorEl,
    h('div', { class: 'modal-actions' },
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: closeModal }, 'Cancelar'),
      h('button', { type: 'submit', class: `btn ${type === 'saida' ? 'btn-out-solid' : 'btn-primary'}` }, titles[type])));

  openModal({ title: titles[type], body: form });
}

async function saveMovement(event, p, type, qtyInput, noteInput, errorEl, validity = null) {
  event.preventDefault();
  errorEl.textContent = '';
  const n = intOrNull(qtyInput.value);
  if (n === null || (type !== 'ajuste' && n === 0)) { haptic('erro'); errorEl.textContent = 'Digite uma quantidade válida.'; return; }
  const incoming = validity ? validity.read() : '';
  if (incoming === null) { haptic('erro'); errorEl.textContent = 'Não entendi a validade. Digite assim: 31/03/2027 ou 03/2027 (ou deixe em branco).'; return; }
  haptic();

  await busy(event.submitter, async () => {
    try {
      await registerMovement(p, type, n, noteInput.value, { expiresAt: incoming });
      closeModal();
      toast(type === 'entrada' ? 'Entrada registrada.' : type === 'saida' ? 'Saída registrada.' : 'Contagem registrada.', 'success');
    } catch (error) {
      errorEl.textContent = friendlyError(error);
    }
  });
}

// Grava a movimentação e o novo estoque juntos (o banco recusa um sem o outro)
async function registerMovement(p, type, n, note, { expiresAt: incoming = '' } = {}) {
  const { F, db } = state.fb;
  await F.runTransaction(db, async (tx) => {
    const ref = F.doc(db, 'products', p.id);
    const snap = await tx.get(ref);
    if (!snap.exists()) throw Object.assign(new Error('gone'), { userMessage: 'Este produto foi excluído.' });
    const before = Number(snap.data().quantity) || 0;
    const after = type === 'entrada' ? before + n : type === 'saida' ? before - n : n;
    if (after < 0) throw Object.assign(new Error('neg'), { userMessage: `Não dá para tirar ${n}: só há ${before} em estoque.` });
    if (type === 'ajuste' && after === before) throw Object.assign(new Error('same'), { userMessage: 'A contagem é igual ao estoque atual. Nada a ajustar.' });
    const movRef = F.doc(F.collection(db, 'movements'));
    tx.set(movRef, {
      productId: p.id, productName: snap.data().name, type, quantity: n, before, after,
      note: String(note || '').trim().slice(0, 200), by: state.user.uid, byName: myName(), at: F.serverTimestamp()
    });
    const update = { quantity: after, lastMovementId: movRef.id, updatedAt: F.serverTimestamp(), updatedBy: state.user.uid };
    // Entrada com validade: o produto fica com a data do que vence primeiro
    if (type === 'entrada' && incoming) {
      const final = mergedExpiry(snap.data().expiresAt || '', before, incoming);
      if (final !== (snap.data().expiresAt || '')) update.expiresAt = final;
    }
    tx.update(ref, update);
  });
}

// Campo de data com o calendário do sistema (guarda AAAA-MM-DD num campo escondido)
function dateInput(value, { label = 'Escolher data', min, max } = {}) {
  const input = h('input', { type: 'hidden', value: value || '' });
  const text = h('span', { class: 'date-btn-label' });
  const btn = h('button', { type: 'button', class: 'date-btn', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' }, calendarIcon(), text);
  const sync = () => {
    text.textContent = input.value ? fmtDay(input.value) : label;
    btn.classList.toggle('has-value', Boolean(input.value));
  };
  const set = (iso) => { input.value = iso || ''; sync(); input.dispatchEvent(new Event('change')); };
  btn.addEventListener('click', (event) => {
    event.preventDefault();
    if (btn.getAttribute('aria-expanded') === 'true') { closeCalendar(); return; }
    openCalendar(btn, { value: input.value, min, max, years: true, onPick: set, onClear: () => set('') });
  });
  sync();
  return { wrap: h('div', { class: 'date-field' }, btn, input), input, set };
}

function calendarIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('aria-hidden', 'true');
  const rect = document.createElementNS(ns, 'rect');
  for (const [k, v] of Object.entries({ x: 3, y: 4.5, width: 14, height: 12.5, rx: 2.5 })) rect.setAttribute(k, v);
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M3 8.5h14M7 2.8v3.4M13 2.8v3.4');
  svg.append(rect, path);
  return svg;
}

// =====================================================================
//  Empréstimos (projetor, caixa de som, notebook…)
// =====================================================================
function loanState(l) {
  if (l.status === 'devolvido') return 'devolvido';
  const days = daysUntil(l.dueDate);
  if (days < 0) return 'atrasado';
  if (days === 0) return 'hoje';
  return 'aberto';
}

function visibleLoans() {
  const term = normalize($('#loan-search').value);
  return state.loans.filter((l) => {
    const st = loanState(l);
    if (state.loanFilter === 'aberto' && st === 'devolvido') return false;
    if (state.loanFilter === 'atrasado' && st !== 'atrasado') return false;
    if (state.loanFilter === 'devolvido' && st !== 'devolvido') return false;
    return !term || normalize(`${l.productName} ${l.borrower} ${l.note}`).includes(term);
  }).sort((a, b) => {
    const open = (l) => (l.status === 'devolvido' ? 1 : 0);
    return open(a) - open(b) || (open(a) ? 0 : String(a.dueDate).localeCompare(String(b.dueDate)));
  });
}

function renderLoans() {
  const open = state.loans.filter((l) => l.status !== 'devolvido');
  const late = open.filter((l) => loanState(l) === 'atrasado');
  for (const chip of $$('#loan-chips .chip')) {
    chip.setAttribute('aria-pressed', String(chip.dataset.loan === state.loanFilter));
    const counter = chip.querySelector('.chip-count');
    if (counter) counter.textContent = chip.dataset.loan === 'aberto' ? (open.length || '') : (late.length || '');
  }
  $('#new-loan').disabled = Boolean(state.loansBlocked);
  if (state.loansBlocked) {
    clear($('#loan-rows'), h('tr', {}, h('td', { colspan: 6, class: 'empty' },
      state.realLevel >= 5
        ? 'Os empréstimos ainda não foram liberados no banco: publique o arquivo firestore.rules atualizado no Firebase (Firestore → Regras).'
        : 'Os empréstimos ainda estão sendo ativados. Tente de novo mais tarde.')));
    return;
  }
  const list = visibleLoans();
  if (!list.length) {
    const msg = !state.loans.length
      ? (state.level >= 2 ? 'Nenhum empréstimo ainda. Use "Novo empréstimo" ou o "Mais" de um produto.' : 'Nenhum empréstimo registrado.')
      : state.loanFilter === 'atrasado' ? 'Nenhum empréstimo atrasado.' : 'Nenhum empréstimo com esse filtro.';
    clear($('#loan-rows'), h('tr', {}, h('td', { colspan: 6, class: 'empty' }, msg)));
    return;
  }
  clear($('#loan-rows'), list.map((l) => {
    const st = loanState(l);
    const days = daysUntil(l.dueDate);
    const tag = st === 'devolvido'
      ? h('span', { class: 'loan-tag done' }, `Devolvido em ${fmtDate(l.returnedAt)}`)
      : st === 'atrasado'
        ? h('span', { class: 'loan-tag late' }, Math.abs(days) === 1 ? 'Atrasado 1 dia' : `Atrasado ${Math.abs(days)} dias`)
        : st === 'hoje'
          ? h('span', { class: 'loan-tag today' }, 'Devolver hoje')
          : h('span', { class: 'loan-tag ok' }, days === 1 ? 'Devolver amanhã' : `Faltam ${days} dias`);
    const action = st !== 'devolvido' && state.level >= 2
      ? h('button', { type: 'button', class: 'btn btn-sm btn-in', onclick: () => returnLoan(l) }, 'Marcar devolvido')
      : null;
    return h('tr', { class: st === 'atrasado' ? 'row-late' : st === 'devolvido' ? 'row-done' : '' },
      h('td', { class: 'card-title' },
        h('span', { class: 'card-title-text' }, l.productName),
        h('span', { class: 'loan-qty' }, `${fmtNum(l.quantity)} ${l.unit || 'un'}`)),
      h('td', { 'data-label': 'Com quem' }, h('span', { class: 'stack-cell' }, h('strong', {}, l.borrower), l.note ? h('span', { class: 'cell-sub' }, l.note) : null)),
      h('td', { 'data-label': 'Saiu em', class: 'nowrap' }, h('span', { class: 'stack-cell' }, fmtDate(l.at), h('span', { class: 'cell-sub' }, `por ${l.byName}`))),
      h('td', { 'data-label': 'Devolver até', class: 'nowrap' }, fmtDay(l.dueDate)),
      h('td', { 'data-label': 'Situação' }, tag),
      h('td', { class: 'col-actions' }, action));
  }));
}

function openLoanForm(product = null) {
  if (state.level < 2) return;
  const available = state.products.filter((p) => (Number(p.quantity) || 0) > 0);
  if (!available.length) { toast('Nenhum produto com estoque para emprestar.', 'error'); return; }
  const pick = selectEl({ required: true },
    [{ value: '', label: 'Escolha o item' }, ...available.map((p) => ({ value: p.id, label: `${p.name} (${fmtNum(p.quantity)} ${p.unit || 'un'})` }))],
    product?.id || '');
  const qty = h('input', { type: 'number', min: 1, step: 1, value: 1, required: true, inputmode: 'numeric' });
  const borrower = h('input', { type: 'text', maxlength: 80, required: true, placeholder: 'Ex.: Prof. Ana, sala 3B', autocomplete: 'off' });
  const inAWeek = new Date(); inAWeek.setDate(inAWeek.getDate() + 7);
  const due = dateInput(isoDay(inAWeek), { min: isoDay(new Date()) });
  const note = h('input', { type: 'text', maxlength: 200, placeholder: 'Ex.: com cabo HDMI e controle' });
  const errorEl = h('p', { class: 'form-error', role: 'alert' });
  const syncMax = () => {
    const p = state.products.find((x) => x.id === pick.value);
    qty.max = p ? p.quantity : '';
  };
  pick.addEventListener('change', syncMax);
  syncMax();

  const form = h('form', { class: 'stack-form', novalidate: true, onsubmit: (e) => saveLoan(e, { pick, qty, borrower, due, note }, errorEl) },
    field('Item', pick),
    h('div', { class: 'grid-2' }, field('Quantidade', qty), field('Devolver até', due.wrap)),
    field('Com quem vai ficar', borrower),
    field('Observação', note),
    h('p', { class: 'muted small' }, 'O item sai do estoque agora e volta quando você marcar "Devolvido".'),
    errorEl,
    h('div', { class: 'modal-actions' },
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: closeModal }, 'Cancelar'),
      h('button', { type: 'submit', class: 'btn btn-primary' }, 'Registrar empréstimo')));
  openModal({ title: 'Novo empréstimo', body: form });
}

async function saveLoan(event, f, errorEl) {
  event.preventDefault();
  errorEl.textContent = '';
  const p = state.products.find((x) => x.id === f.pick.value);
  const n = intOrNull(f.qty.value);
  const borrower = f.borrower.value.trim();
  const dueDate = f.due.input.value;
  const fail = (msg) => { haptic('erro'); errorEl.textContent = msg; };
  if (!p) return fail('Escolha o item.');
  if (!n) return fail('Digite uma quantidade válida.');
  if (!borrower) return fail('Diga com quem o item vai ficar.');
  if (!dueDate) return fail('Escolha a data de devolução.');
  haptic();
  const { F, db } = state.fb;
  await busy(event.submitter, async () => {
    try {
      await F.runTransaction(db, async (tx) => {
        const ref = F.doc(db, 'products', p.id);
        const snap = await tx.get(ref);
        if (!snap.exists()) throw Object.assign(new Error('gone'), { userMessage: 'Este produto foi excluído.' });
        const before = Number(snap.data().quantity) || 0;
        const after = before - n;
        if (after < 0) throw Object.assign(new Error('neg'), { userMessage: `Só há ${before} em estoque.` });
        const movRef = F.doc(F.collection(db, 'movements'));
        const loanRef = F.doc(F.collection(db, 'loans'));
        tx.set(movRef, {
          productId: p.id, productName: snap.data().name, type: 'saida', quantity: n, before, after,
          note: `Empréstimo: ${borrower} (devolver até ${fmtDay(dueDate)})`.slice(0, 200),
          by: state.user.uid, byName: myName(), at: F.serverTimestamp()
        });
        tx.update(ref, { quantity: after, lastMovementId: movRef.id, updatedAt: F.serverTimestamp(), updatedBy: state.user.uid });
        tx.set(loanRef, {
          productId: p.id, productName: snap.data().name, unit: snap.data().unit || 'un', quantity: n,
          borrower, dueDate, note: f.note.value.trim().slice(0, 200), status: 'aberto', movementId: movRef.id,
          by: state.user.uid, byName: myName(), at: F.serverTimestamp()
        });
      });
      closeModal();
      toast('Empréstimo registrado.', 'success');
      if (state.section !== 'emprestimos') showSection('emprestimos');
    } catch (error) {
      haptic('erro');
      errorEl.textContent = friendlyError(error);
    }
  });
}

async function returnLoan(l) {
  if (state.level < 2) return;
  const ok = await confirmDialog({
    title: 'Confirmar devolução',
    message: `${l.borrower} devolveu ${fmtNum(l.quantity)} ${l.unit || 'un'} de "${l.productName}"? O item volta para o estoque.`,
    confirmLabel: 'Sim, foi devolvido'
  });
  if (!ok) return;
  haptic();
  const { F, db } = state.fb;
  try {
    await F.runTransaction(db, async (tx) => {
      const loanRef = F.doc(db, 'loans', l.id);
      const loanSnap = await tx.get(loanRef);
      if (!loanSnap.exists() || loanSnap.data().status !== 'aberto') throw Object.assign(new Error('done'), { userMessage: 'Este empréstimo já foi marcado como devolvido.' });
      const ref = F.doc(db, 'products', l.productId);
      const snap = await tx.get(ref);
      const changes = { status: 'devolvido', returnedAt: F.serverTimestamp(), returnedBy: state.user.uid, returnedByName: myName() };
      if (snap.exists()) {
        const before = Number(snap.data().quantity) || 0;
        const movRef = F.doc(F.collection(db, 'movements'));
        tx.set(movRef, {
          productId: l.productId, productName: snap.data().name, type: 'entrada', quantity: l.quantity, before, after: before + l.quantity,
          note: `Devolução: ${l.borrower}`.slice(0, 200), by: state.user.uid, byName: myName(), at: F.serverTimestamp()
        });
        tx.update(ref, { quantity: before + l.quantity, lastMovementId: movRef.id, updatedAt: F.serverTimestamp(), updatedBy: state.user.uid });
        changes.returnMovementId = movRef.id;
      }
      tx.update(loanRef, changes);
    });
    toast('Devolução registrada. O item voltou para o estoque.', 'success');
  } catch (error) {
    haptic('erro');
    toast(friendlyError(error), 'error');
  }
}

function exportLoans() {
  const rows = [['Item', 'Quantidade', 'Unidade', 'Com quem', 'Saiu em', 'Registrado por', 'Devolver até', 'Situação', 'Devolvido em', 'Observação']];
  const labels = { aberto: 'Em aberto', hoje: 'Devolver hoje', atrasado: 'Atrasado', devolvido: 'Devolvido' };
  for (const l of visibleLoans()) {
    rows.push([l.productName, l.quantity, l.unit || 'un', l.borrower, fmtDateTime(l.at), l.byName, fmtDay(l.dueDate),
      labels[loanState(l)], l.returnedAt ? fmtDateTime(l.returnedAt) : '', l.note]);
  }
  downloadCsv(`emprestimos-${isoDay(new Date())}.csv`, rows);
}

// =====================================================================
//  Relatório do mês
// =====================================================================
const MONTH_NAMES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const monthLabel = (d) => `${MONTH_NAMES[d.getMonth()]} de ${d.getFullYear()}`;
const thisMonth = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); };

async function loadReport() {
  if (!state.report.month) state.report.month = thisMonth();
  const start = state.report.month;
  const end = new Date(start.getFullYear(), start.getMonth() + 1, 1);
  const key = isoDay(start);
  if (state.report.key === key && state.report.items && !state.report.stale) { renderReport(); return; }
  Object.assign(state.report, { key, items: null, loading: true, failed: false, stale: false });
  renderReport();
  try {
    const { F, db } = state.fb;
    const snap = await F.getDocs(F.query(F.collection(db, 'movements'),
      F.where('at', '>=', start), F.where('at', '<', end), F.orderBy('at', 'desc'), F.limit(5000)));
    if (state.report.key !== key) return;
    Object.assign(state.report, { items: snap.docs.map((d) => ({ id: d.id, ...d.data() })), loading: false });
  } catch (error) {
    if (state.report.key !== key) return;
    Object.assign(state.report, { loading: false, failed: true });
    reportError(error, 'relatório do mês');
  }
  renderReport();
}

function reportData() {
  const byProduct = new Map();
  for (const m of state.report.items || []) {
    const row = byProduct.get(m.productId) || { id: m.productId, name: m.productName, entradas: 0, saidas: 0, diff: 0, count: 0 };
    row.name = row.name || m.productName;
    row.count += 1;
    if (m.type === 'saida') row.saidas += m.quantity;
    else if (m.type === 'entrada' || m.type === 'inicial') row.entradas += m.quantity;
    else if (m.type === 'ajuste') row.diff += (m.after - m.before);
    byProduct.set(m.productId, row);
  }
  const rows = [...byProduct.values()].map((r) => {
    const p = state.products.find((x) => x.id === r.id);
    return { ...r, unit: p?.unit || 'un', category: p ? catName(p.categoryId) : '', group: p ? groupName(p.groupId) : '', stock: p ? p.quantity : null, deleted: !p };
  });
  return rows;
}

function barList(items, { unit = true, empty }) {
  if (!items.length) return h('p', { class: 'muted small' }, empty);
  const max = Math.max(...items.map((i) => i.value), 1);
  return h('ul', { class: 'bar-list' }, items.map((i) => h('li', {},
    h('div', { class: 'bar-label' }, h('span', { class: 'bar-name' }, i.label), h('strong', { class: 'bar-value' }, `${fmtNum(i.value)}${unit && i.unit ? ` ${i.unit}` : ''}`)),
    h('span', { class: `bar-track ${i.tone || ''}`, 'aria-hidden': 'true' }, h('span', { class: 'bar-fill', style: { width: `${Math.max(3, (i.value / max) * 100)}%` } })))));
}

function sumBy(rows, keyFn) {
  const map = new Map();
  for (const r of rows) {
    if (!r.saidas) continue;
    const key = keyFn(r) || 'Sem setor';
    map.set(key, (map.get(key) || 0) + r.saidas);
  }
  return [...map.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, 8);
}

function renderReport() {
  const body = $('#report-body');
  if (!body) return;
  const month = state.report.month || thisMonth();
  $('#report-month').textContent = monthLabel(month);
  $('#report-next').disabled = month >= thisMonth();
  if (state.report.loading) { clear(body, h('p', { class: 'muted' }, 'Carregando o mês…')); return; }
  if (state.report.failed) {
    clear(body, h('div', { class: 'panel' }, h('p', {}, 'Não deu para carregar o relatório agora.'),
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { state.report.stale = true; loadReport(); } }, 'Tentar de novo')));
    return;
  }
  const items = state.report.items || [];
  if (!items.length) { clear(body, h('div', { class: 'panel' }, h('p', { class: 'muted' }, `Nenhuma movimentação em ${monthLabel(month).toLowerCase()}.`))); return; }

  const rows = reportData();
  const totalOut = rows.reduce((s, r) => s + r.saidas, 0);
  const totalIn = rows.reduce((s, r) => s + r.entradas, 0);
  const end = new Date(month.getFullYear(), month.getMonth() + 1, 1);
  const loansInMonth = state.loans.filter((l) => { const d = toDate(l.at); return d && d >= month && d < end; }).length;
  const stat = (label, value) => h('div', { class: 'stat stat-static' }, h('span', { class: 'stat-value' }, fmtNum(value)), h('span', { class: 'stat-label' }, label));

  const topOut = rows.filter((r) => r.saidas).sort((a, b) => b.saidas - a.saidas).slice(0, 10)
    .map((r) => ({ label: r.name, value: r.saidas, unit: r.unit, tone: 'out' }));
  const topIn = rows.filter((r) => r.entradas).sort((a, b) => b.entradas - a.entradas).slice(0, 6)
    .map((r) => ({ label: r.name, value: r.entradas, unit: r.unit, tone: 'in' }));
  const diffs = rows.filter((r) => r.diff).sort((a, b) => a.diff - b.diff);

  clear(body,
    h('div', { class: 'stats' },
      stat('itens saíram', totalOut),
      stat('itens entraram', totalIn),
      stat(items.length === 1 ? 'movimentação' : 'movimentações', items.length),
      stat(loansInMonth === 1 ? 'empréstimo' : 'empréstimos', loansInMonth)),
    h('div', { class: 'split' },
      h('article', { class: 'panel' }, h('h2', {}, 'Mais usados (saídas)'), barList(topOut, { empty: 'Nada saiu neste mês.' })),
      h('article', { class: 'panel' }, h('h2', {}, 'Mais repostos (entradas)'), barList(topIn, { empty: 'Nada entrou neste mês.' })),
      h('article', { class: 'panel' }, h('h2', {}, 'Saídas por setor'),
        barList(sumBy(rows, (r) => r.group), { unit: false, empty: 'Nada saiu neste mês.' }),
        h('p', { class: 'muted small report-note' }, 'Soma das quantidades que saíram de cada setor.')),
      h('article', { class: 'panel' }, h('h2', {}, 'Saídas por grupo'),
        barList(sumBy(rows, (r) => r.category || 'Sem grupo'), { unit: false, empty: 'Nada saiu neste mês.' }))),
    diffs.length
      ? h('article', { class: 'panel report-diffs' }, h('h2', {}, 'Diferenças encontradas na contagem'),
          h('p', { class: 'muted small' }, 'Quando a contagem da prateleira não bateu com o sistema.'),
          h('ul', { class: 'list' }, diffs.map((r) => h('li', {},
            h('div', { class: 'list-main' }, h('strong', {}, r.name), h('span', { class: 'muted small' }, r.diff < 0 ? 'Faltou na prateleira' : 'Sobrou na prateleira')),
            h('span', { class: `move-badge ${r.diff < 0 ? 'saida' : 'entrada'}` }, `${r.diff > 0 ? '+' : '−'}${fmtNum(Math.abs(r.diff))} ${r.unit}`)))))
      : null);
}

function exportReport() {
  if (!state.report.items) return;
  const rows = [['Produto', 'Grupo', 'Setor', 'Unidade', 'Entradas', 'Saídas', 'Diferença na contagem', 'Movimentações', 'Estoque atual']];
  for (const r of reportData().sort((a, b) => b.saidas - a.saidas)) {
    rows.push([r.name, r.category, r.group, r.unit, r.entradas, r.saidas, r.diff, r.count, r.deleted ? 'Excluído' : r.stock]);
  }
  downloadCsv(`relatorio-${state.report.key.slice(0, 7)}.csv`, rows);
}

// =====================================================================
//  Histórico de movimentações
// =====================================================================
function visibleMovements() {
  const term = normalize($('#movement-search').value);
  const type = $('#filter-movement-type').value;
  const source = state.day.movements ? state.day.movements.items : state.movements;
  return source.filter((m) => (!type || m.type === type)
    && (!term || normalize(`${m.productName} ${m.byName} ${m.note}`).includes(term)));
}

function renderMovements() {
  const list = visibleMovements();
  const day = state.day.movements;
  $('#movement-info').textContent = day
    ? (day.loading ? 'Carregando…' : `${fmtNum(list.length)} ${list.length === 1 ? 'movimentação' : 'movimentações'} em ${fmtDay(day.date)}.`)
    : '';
  if (!list.length) {
    const msg = day ? (day.loading ? 'Carregando…' : 'Nenhuma movimentação neste dia.')
      : state.movements.length ? 'Nada encontrado com esses filtros.' : 'Nenhuma movimentação registrada ainda.';
    clear($('#movement-rows'), h('tr', {}, h('td', { colspan: 7, class: 'empty' }, msg)));
    return;
  }
  // Agrupa por dia: um título ("Hoje", "Ontem", "Sexta-feira, 4 de dezembro") antes de cada dia
  const rows = [];
  let lastDay = '';
  const perDay = new Map();
  for (const m of list) { const k = dayKey(m.at); perDay.set(k, (perDay.get(k) || 0) + 1); }
  for (const m of list) {
    const k = dayKey(m.at);
    if (k !== lastDay) {
      lastDay = k;
      const n = perDay.get(k);
      rows.push(h('tr', { class: 'day-row' }, h('th', { colspan: 7, scope: 'colgroup' },
        h('span', { class: 'day-name' }, dayTitle(m.at)),
        h('span', { class: 'day-count' }, `${fmtNum(n)} ${n === 1 ? 'movimentação' : 'movimentações'}`))));
    }
    rows.push(movementRow(m));
  }
  clear($('#movement-rows'), rows);
}

const dayKey = (value) => { const d = toDate(value); return d ? `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}` : ''; };
function dayTitle(value) {
  const d = toDate(value);
  if (!d) return 'Sem data';
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const that = new Date(d); that.setHours(0, 0, 0, 0);
  const diff = Math.round((today - that) / 86400000);
  if (diff === 0) return 'Hoje';
  if (diff === 1) return 'Ontem';
  const text = d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });
  return text.charAt(0).toUpperCase() + text.slice(1);
}
const fmtTime = (value) => { const d = toDate(value); return d ? d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '—'; };

function movementRow(m) {
  return h('tr', {},
    h('td', { class: 'nowrap', 'data-label': 'Hora' }, fmtTime(m.at)),
    h('td', { class: 'card-title' }, h('span', { class: 'card-title-text' }, m.productName), h('span', { class: 'show-cards' }, moveBadge(m))),
    h('td', { 'data-label': 'Tipo' }, h('span', { class: `type-tag ${m.type}` }, MOVE_LABEL[m.type] || m.type)),
    h('td', { class: 'num hide-cards', 'data-label': 'Qtd.' }, moveBadge(m)),
    h('td', { class: 'num nowrap muted', 'data-label': 'Estoque' }, h('span', {}, `${fmtNum(m.before)} → `, h('strong', {}, fmtNum(m.after)))),
    h('td', { 'data-label': 'Quem' }, m.byName),
    h('td', { class: 'muted', 'data-label': 'Observação' }, m.note || '—'));
}

// =====================================================================
//  Grupos (coleção categories) e setores (coleção groups)
// =====================================================================
function renderTaxonomy() {
  if (state.level < 3) return;
  renderTaxonomyList('categories', $('#category-list'), 'categoryId', 'grupo');
  renderTaxonomyList('groups', $('#group-list'), 'groupId', 'setor');
}

function renderTaxonomyList(collectionName, listEl, key, noun) {
  const items = state[collectionName];
  if (!items.length) {
    clear(listEl, h('li', { class: 'empty empty-suggest' },
      h('span', {}, `Nenhum ${noun} ainda.`),
      h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: (e) => addSuggestions(e, collectionName, noun) },
        `Adicionar ${noun === 'grupo' ? 'grupos' : 'setores'} comuns de escola`)));
    return;
  }
  clear(listEl, items.map((item) => {
    const used = state.products.filter((p) => p[key] === item.id).length;
    return h('li', {},
      h('div', { class: 'list-main' }, h('strong', {}, item.name), h('span', { class: 'muted small' }, used ? `${used} ${used === 1 ? 'produto' : 'produtos'}` : 'Sem produtos')),
      h('div', { class: 'row-actions' },
        h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => renameTaxonomy(collectionName, item, noun) }, 'Renomear'),
        h('button', { type: 'button', class: 'btn btn-sm btn-danger-ghost', onclick: () => deleteTaxonomy(collectionName, item, used, noun) }, 'Excluir')));
  }));
}

const SUGGESTIONS = {
  categories: ['Papelaria', 'Limpeza', 'Informática', 'Escritório', 'Copa e cozinha', 'Manutenção', 'Material pedagógico', 'Esportes'],
  groups: ['Secretaria', 'Coordenação', 'Direção', 'Almoxarifado', 'Sala dos professores', 'Laboratório', 'Biblioteca', 'Cantina', 'Manutenção', 'Tecnologia (TI)']
};

async function addSuggestions(event, collectionName, noun) {
  const { F, db } = state.fb;
  await busy(event.currentTarget, async () => {
    try {
      const batch = F.writeBatch(db);
      for (const name of SUGGESTIONS[collectionName]) {
        batch.set(F.doc(F.collection(db, collectionName)), { name, updatedAt: F.serverTimestamp(), updatedBy: state.user.uid });
      }
      batch.set(F.doc(F.collection(db, 'audit')), auditEntry(`${noun === 'grupo' ? 'Grupos' : 'Setores'} sugeridos adicionados`, SUGGESTIONS[collectionName].join(', ')));
      await batch.commit();
      toast('Pronto. Renomeie ou exclua o que não servir.', 'success');
    } catch (error) {
      reportError(error);
    }
  });
}

async function addTaxonomy(event, collectionName, input, noun) {
  event.preventDefault();
  const name = input.value.trim().slice(0, 60);
  if (!name) return;
  if (state[collectionName].some((c) => normalize(c.name) === normalize(name))) {
    toast(`Já existe um ${noun} com esse nome.`, 'error');
    return;
  }
  const { F, db } = state.fb;
  try {
    const batch = F.writeBatch(db);
    batch.set(F.doc(F.collection(db, collectionName)), { name, updatedAt: F.serverTimestamp(), updatedBy: state.user.uid });
    batch.set(F.doc(F.collection(db, 'audit')), auditEntry(`${capital(noun)} criado`, name));
    await batch.commit();
    input.value = '';
    input.focus();
  } catch (error) {
    reportError(error);
  }
}

function renameTaxonomy(collectionName, item, noun) {
  const input = h('input', { type: 'text', maxlength: 60, required: true, value: item.name });
  const errorEl = h('p', { class: 'form-error', role: 'alert' });
  const form = h('form', { class: 'stack-form', onsubmit: async (e) => {
    e.preventDefault();
    const name = input.value.trim();
    if (!name || name === item.name) { closeModal(); return; }
    const { F, db } = state.fb;
    try {
      const batch = F.writeBatch(db);
      batch.update(F.doc(db, collectionName, item.id), { name, updatedAt: F.serverTimestamp(), updatedBy: state.user.uid });
      batch.set(F.doc(F.collection(db, 'audit')), auditEntry(`${capital(noun)} renomeado`, `${item.name} → ${name}`));
      await batch.commit();
      closeModal();
    } catch (error) {
      errorEl.textContent = friendlyError(error);
    }
  } },
  field('Novo nome', input), errorEl,
  h('div', { class: 'modal-actions' },
    h('button', { type: 'button', class: 'btn btn-ghost', onclick: closeModal }, 'Cancelar'),
    h('button', { type: 'submit', class: 'btn btn-primary' }, 'Renomear')));
  openModal({ title: `Renomear ${noun}`, body: form });
}

async function deleteTaxonomy(collectionName, item, used, noun) {
  if (used) {
    toast(`"${item.name}" ainda tem ${used} ${used === 1 ? 'produto' : 'produtos'}. Mude esses produtos para outro ${noun} antes de excluir.`, 'error');
    return;
  }
  const ok = await confirmDialog({ title: `Excluir ${noun}`, message: `Excluir "${item.name}"?`, confirmLabel: 'Excluir', danger: true });
  if (!ok) return;
  const { F, db } = state.fb;
  try {
    const batch = F.writeBatch(db);
    batch.delete(F.doc(db, collectionName, item.id));
    batch.set(F.doc(F.collection(db, 'audit')), auditEntry(`${capital(noun)} excluído`, item.name));
    await batch.commit();
  } catch (error) {
    reportError(error);
  }
}

const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// =====================================================================
//  Usuários (somente admin)
// =====================================================================
function renderPendingBadge() {
  const pending = state.users.filter((u) => u.role === 'pendente' && u.active).length;
  const badge = $('#pending-badge');
  badge.textContent = pending;
  badge.classList.toggle('hidden', !pending);
  const notice = $('#pending-notice');
  notice.classList.toggle('hidden', !pending);
  clear(notice,
    h('span', {}, h('strong', {}, pending === 1 ? '1 pessoa aguardando liberação.' : `${pending} pessoas aguardando liberação.`),
      ' Escolha o nível de acesso de cada uma.'),
    h('span', { class: 'notice-go' }, 'Ver pessoas'));
}

function renderRolesLegend() {
  const legend = $('#roles-legend');
  if (!legend || legend.childElementCount) return;
  clear(legend, ['leitor', 'operador', 'gestor', 'admin'].map((key) => h('div', {},
    h('dt', {}, h('span', { class: `role-chip role-${key}` }, ROLES[key].label)),
    h('dd', {}, ROLES[key].desc))));
}

function renderUsers() {
  if (state.level < 4) return;
  renderRolesLegend();
  const sorted = [...state.users].sort((a, b) => (a.role === 'pendente' ? -1 : 0) - (b.role === 'pendente' ? -1 : 0));
  // Resetados que ainda não refizeram o cadastro (se já refizeram, o perfil novo aparece no lugar)
  const resets = state.resets.filter((r) => !state.users.some((u) => u.id === r.id));
  if (!sorted.length && !resets.length) {
    clear($('#user-rows'), h('tr', {}, h('td', { colspan: 5, class: 'empty' }, 'Ninguém cadastrado ainda.')));
    return;
  }
  clear($('#user-rows'), sorted.map((u) => {
    const isMe = u.id === state.user.uid;
    const locked = isMe || isAdminEmail(u.email) || isDevEmail(u.email);
    const roleSelect = isDevEmail(u.email)
      ? h('span', { class: 'role-chip role-dev' }, ROLES.dev.label)
      : selectEl({ 'aria-label': `Nível de acesso de ${u.name}`, disabled: locked },
        Object.entries(ROLES).filter(([value]) => value !== 'dev').map(([value, r]) => ({ value, label: r.label })), u.role);
    if (roleSelect.tagName !== 'SELECT') roleSelect.options = [];
    for (const option of roleSelect.options || []) option.title = ROLES[option.value]?.desc || '';
    const roleDesc = h('span', { class: 'role-desc' }, ROLES[isDevEmail(u.email) ? 'dev' : u.role]?.desc || '');
    roleSelect.addEventListener('change', () => { roleDesc.textContent = ROLES[roleSelect.value]?.desc || ''; });
    roleSelect.addEventListener('change', () => changeUser(u, { role: roleSelect.value }, `Nível de ${u.name}: ${ROLES[u.role]?.label} → ${ROLES[roleSelect.value].label}`, roleSelect));
    const statusBtn = h('button', {
      type: 'button', class: `btn btn-sm ${u.active ? 'btn-ghost' : 'btn-primary'}`, disabled: locked,
      onclick: async () => {
        const ok = await confirmDialog({
          title: u.active ? 'Desativar acesso' : 'Reativar acesso',
          message: u.active ? `${u.name} não vai mais conseguir ver o inventário.` : `${u.name} volta a acessar com o nível ${ROLES[u.role]?.label}.`,
          confirmLabel: u.active ? 'Desativar' : 'Reativar', danger: u.active
        });
        if (ok) changeUser(u, { active: !u.active }, `${u.name}: acesso ${u.active ? 'desativado' : 'reativado'}`);
      }
    }, u.active ? 'Desativar' : 'Reativar');
    // Setor Desenvolvedor: só o Dev reseta ou exclui (as regras do servidor garantem)
    const canRemove = !locked && (state.realLevel >= 5 || u.sector !== DEV_SECTOR);
    const menu = canRemove ? h('details', { class: 'more' },
      h('summary', { class: 'btn btn-sm btn-ghost', 'aria-label': `Mais ações para ${u.name}` }, 'Mais'),
      h('div', { class: 'more-menu', role: 'menu' },
        h('button', { type: 'button', role: 'menuitem', onclick: () => { menu.open = false; confirmResetUser(u); } }, 'Resetar perfil'),
        h('button', { type: 'button', role: 'menuitem', class: 'danger', onclick: () => { menu.open = false; confirmDeleteUser(u); } }, 'Excluir conta'))) : null;

    return h('tr', { class: u.role === 'pendente' && u.active ? 'row-pending' : u.active ? '' : 'row-off' },
      h('td', { class: 'card-title' }, h('strong', { class: 'cell-title' }, u.name, isMe ? ' (você)' : ''), h('span', { class: 'cell-sub' }, [u.username, u.email].filter(Boolean).join(' · '))),
      h('td', { 'data-label': 'Setor' }, sectorCell(u)),
      h('td', { 'data-label': 'Nível' }, roleSelect,
        u.role === 'pendente' && u.active
          ? h('span', { class: 'hint-inline' }, 'Escolha um nível para liberar')
          : roleDesc),
      h('td', { 'data-label': 'Situação' }, h('div', { class: 'status-group' }, h('span', { class: `status ${u.active ? 'on' : 'off'}` }, u.active ? 'Ativo' : 'Desativado'), h('div', { class: 'status-actions' }, statusBtn, menu))),
      h('td', { class: 'nowrap muted', 'data-label': 'Desde' }, fmtDate(u.createdAt)));
  }).concat(resets.map(resetRow)));
}

// Linha de quem foi resetado e ainda não entrou para refazer o cadastro
function resetRow(r) {
  const person = { id: r.id, name: r.name || r.email, username: r.username, email: r.email, sector: r.sector };
  const canRemove = state.realLevel >= 5 || r.sector !== DEV_SECTOR;
  const menu = canRemove ? h('details', { class: 'more' },
    h('summary', { class: 'btn btn-sm btn-ghost', 'aria-label': `Mais ações para ${person.name}` }, 'Mais'),
    h('div', { class: 'more-menu', role: 'menu' },
      h('button', { type: 'button', role: 'menuitem', class: 'danger', onclick: () => { menu.open = false; confirmDeleteUser(person, true); } }, 'Excluir conta'))) : null;
  return h('tr', { class: 'row-reset' },
    h('td', { class: 'card-title' }, h('strong', { class: 'cell-title' }, person.name), h('span', { class: 'cell-sub' }, [r.username, r.email].filter(Boolean).join(' · '))),
    h('td', { 'data-label': 'Setor' }, r.sector || h('span', { class: 'muted' }, '—')),
    h('td', { 'data-label': 'Nível' }, h('span', { class: 'role-chip role-reset' }, 'Resetado'),
      h('span', { class: 'hint-inline' }, `Esperando a pessoa entrar e confirmar os dados${r.previousRole && ROLES[r.previousRole] ? `. Antes era ${ROLES[r.previousRole].label}` : ''}.`)),
    h('td', { 'data-label': 'Situação' }, h('div', { class: 'status-group' }, h('span', { class: 'status off' }, 'Resetado'), menu ? h('div', { class: 'status-actions' }, menu) : null)),
    h('td', { class: 'nowrap muted', 'data-label': 'Desde' }, fmtDate(r.at)));
}

// ---------- Resetar perfil e excluir conta ----------
// Confirmação do mesmo jeito do reset do sistema: só libera o botão depois de digitar a palavra.
function typedConfirm({ title, intro, items, word, confirmLabel, run }) {
  const typed = h('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: word, 'aria-label': `Digite ${word} para confirmar` });
  const go = h('button', { type: 'button', class: 'btn btn-danger', disabled: true }, confirmLabel);
  const progress = h('p', { class: 'muted small', 'aria-live': 'polite' });
  typed.addEventListener('input', () => { go.disabled = typed.value.trim().toUpperCase() !== word; });
  go.addEventListener('click', async () => {
    go.disabled = true;
    typed.disabled = true;
    progress.textContent = 'Aplicando…';
    try {
      await run();
      closeModal();
    } catch (error) {
      progress.textContent = '';
      typed.disabled = false;
      go.disabled = false;
      reportError(error);
    }
  });
  openModal({
    title,
    body: h('div', { class: 'stack-form' },
      h('p', {}, intro),
      h('ul', { class: 'confirm-list' }, items.map((text) => h('li', {}, text))),
      field(`Digite ${word} para confirmar`, typed),
      progress),
    actions: [h('button', { type: 'button', class: 'btn btn-ghost', onclick: closeModal }, 'Cancelar'), go]
  });
}

const personLabel = (u) => (u.username ? `${u.name} (${u.username})` : u.name);

function confirmResetUser(u) {
  typedConfirm({
    title: 'Resetar perfil',
    intro: h('span', {}, 'O perfil de ', h('strong', {}, personLabel(u)), ' vai ser apagado e refeito do zero.'),
    items: [
      'O login continua valendo. Na próxima vez que entrar, a pessoa encontra nome, usuário e setor já preenchidos e só confirma.',
      `O nível volta para Pendente${u.role !== 'pendente' && ROLES[u.role] ? ` (hoje é ${ROLES[u.role].label})` : ''}: depois do novo cadastro, alguém precisa liberar o acesso de novo.`,
      'Movimentações, empréstimos e histórico feitos por ela continuam como estão.'
    ],
    word: 'RESETAR',
    confirmLabel: 'Resetar perfil',
    run: () => resetUser(u)
  });
}

function confirmDeleteUser(u, alreadyReset = false) {
  typedConfirm({
    title: 'Excluir conta',
    intro: h('span', {}, 'A conta de ', h('strong', {}, personLabel(u)), ' vai ser excluída de vez.'),
    items: [
      `O perfil é apagado${u.username ? ` e o usuário ${u.username} fica livre para outra pessoa usar` : ''}.`,
      'Diferente do reset, nada fica guardado: se tentar entrar de novo, a pessoa cai num cadastro em branco, como alguém novo, e precisa ser liberada outra vez.',
      'Movimentações, empréstimos e histórico feitos por ela continuam como estão.',
      'Não dá para desfazer.'
    ],
    word: 'EXCLUIR',
    confirmLabel: 'Excluir conta',
    run: () => deleteUser(u, alreadyReset)
  });
}

async function resetUser(u) {
  const { F, db } = state.fb;
  const batch = F.writeBatch(db);
  // Os dados ficam guardados para preencher o cadastro; o nome nome.cmed continua reservado para a pessoa
  batch.set(F.doc(db, 'resets', u.id), {
    name: String(u.name || '').slice(0, 80),
    username: String(u.username || '').slice(0, 30),
    sector: String(u.sector || '').slice(0, 40),
    email: u.email,
    previousRole: String(u.role || '').slice(0, 20),
    by: state.user.uid,
    byName: myName().slice(0, 80),
    at: F.serverTimestamp()
  });
  batch.delete(F.doc(db, 'users', u.id));
  batch.set(F.doc(F.collection(db, 'audit')), auditEntry('Perfil resetado', personLabel(u)));
  await batch.commit();
  toast(`Perfil de ${u.name} resetado.`, 'success');
}

async function deleteUser(u, alreadyReset) {
  const { F, db } = state.fb;
  const batch = F.writeBatch(db);
  if (u.username) {
    // Só solta o nome se ele ainda for desta pessoa
    const reserved = await F.getDoc(F.doc(db, 'usernames', u.username));
    if (reserved.exists() && reserved.data().uid === u.id) batch.delete(F.doc(db, 'usernames', u.username));
  }
  if (!alreadyReset) batch.delete(F.doc(db, 'users', u.id));
  batch.delete(F.doc(db, 'resets', u.id));
  batch.set(F.doc(F.collection(db, 'audit')), auditEntry('Conta excluída', personLabel(u)));
  await batch.commit();
  toast(`Conta de ${u.name} excluída.`, 'success');
}

function sectorCell(u) {
  const chip = (text) => (text === DEV_SECTOR ? h('span', { class: 'role-chip role-dev' }, text) : text);
  // Quem é da TI e já foi liberado atende os chamados: o aviso deixa isso à vista para o admin
  const tiHint = u.sector === TI_SECTOR && u.active && ROLES[u.role]?.level >= 1
    ? h('span', { class: 'role-desc' }, 'Atende os chamados') : null;
  const isDevOnly = state.realLevel < 5 && u.sector === DEV_SECTOR;
  if (state.realLevel < 4 || state.viewAs || isDevOnly) return h('span', {}, u.sector ? chip(u.sector) : h('span', { class: 'muted' }, '—'), tiHint);
  // Admin muda o setor de qualquer um (é assim que alguém entra ou sai da TI); o setor Desenvolvedor é só do Dev
  const options = [...sectorOptions(), ...(state.realLevel >= 5 ? [DEV_SECTOR] : [])];
  if (u.sector && !options.includes(u.sector)) options.unshift(u.sector);
  const select = selectEl({ 'aria-label': `Setor de ${u.name}`, class: u.sector === DEV_SECTOR ? 'sector-dev' : '' },
    [...(u.sector ? [] : [{ value: '', label: '—' }]), ...options.map((v) => ({ value: v, label: v }))], u.sector || '');
  select.addEventListener('change', async () => {
    if (!select.value) return;
    const intoTi = select.value === TI_SECTOR && u.sector !== TI_SECTOR;
    const outOfTi = u.sector === TI_SECTOR && select.value !== TI_SECTOR;
    if (intoTi || outOfTi) {
      const ok = await confirmDialog({
        title: intoTi ? 'Colocar na TI' : 'Tirar da TI',
        message: intoTi
          ? `${u.name} vai poder ler, responder e resolver os chamados de todo mundo${u.role === 'pendente' ? ' assim que o acesso for liberado' : ''}.`
          : `${u.name} deixa de ver os chamados das outras pessoas.`,
        confirmLabel: intoTi ? 'Colocar na TI' : 'Tirar da TI'
      });
      if (!ok) { select.value = u.sector || ''; return; }
    }
    changeUser(u, { sector: select.value }, `Setor de ${u.name}: ${u.sector || '—'} → ${select.value}`, null);
  });
  return h('span', {}, select, tiHint);
}

async function changeUser(u, changes, detail, selectToRevert) {
  const { F, db } = state.fb;
  try {
    const batch = F.writeBatch(db);
    batch.update(F.doc(db, 'users', u.id), { ...changes, updatedAt: F.serverTimestamp() });
    batch.set(F.doc(F.collection(db, 'audit')), auditEntry('Acesso alterado', detail));
    await batch.commit();
    toast('sector' in changes ? 'Setor atualizado.' : 'Acesso atualizado.', 'success');
  } catch (error) {
    if (selectToRevert) selectToRevert.value = u.role;
    reportError(error);
  }
}

// =====================================================================
//  Histórico (coleção audit) e busca por data
// =====================================================================
function visibleAudit() {
  const term = normalize($('#audit-search').value);
  const source = state.day.audit ? state.day.audit.items : state.audit;
  return source.filter((a) => !term || normalize(`${a.actorName} ${a.action} ${a.detail}`).includes(term));
}

function renderAudit() {
  if (state.level < 4) return;
  const list = visibleAudit();
  const day = state.day.audit;
  $('#audit-info').textContent = day
    ? (day.loading ? 'Carregando…' : `${fmtNum(list.length)} ${list.length === 1 ? 'registro' : 'registros'} em ${fmtDay(day.date)}.`)
    : '';
  if (!list.length) {
    const msg = day ? (day.loading ? 'Carregando…' : 'Nenhum registro neste dia.')
      : state.audit.length ? 'Nada encontrado com essa busca.' : 'Nenhum registro ainda.';
    clear($('#audit-rows'), h('tr', {}, h('td', { colspan: 4, class: 'empty' }, msg)));
    return;
  }
  clear($('#audit-rows'), list.map((a) => h('tr', {},
    h('td', { class: 'nowrap', 'data-label': 'Quando' }, fmtDateTime(a.at)),
    h('td', { 'data-label': 'Quem' }, a.actorName),
    h('td', { class: 'card-title' }, a.action),
    h('td', { class: 'muted', 'data-label': 'Detalhe' }, a.detail))));
}

function fmtDay(iso) { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; }
function isoDay(date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; }

// Atualiza a barra de data (botão do calendário e "Todas as datas")
function showDayOnBar(bar, iso) {
  bar.querySelector('input[type=hidden]').value = iso || '';
  const btn = bar.querySelector('.date-btn');
  btn.querySelector('.date-btn-label').textContent = iso ? fmtDay(iso) : 'Escolher data';
  btn.classList.toggle('has-value', Boolean(iso));
  bar.querySelector('[data-clear]').classList.toggle('hidden', !iso);
}

// Busca no servidor tudo o que aconteceu no dia escolhido (não só os 300 mais recentes) e acompanha ao vivo.
function setDay(key, iso) {
  // Chamados: todos já estão carregados, então o filtro do dia é feito aqui mesmo
  if (key === 'tickets') {
    state.ticketDay = iso || '';
    showDayOnBar($('[data-date-filter="ticket"]'), iso);
    renderTickets();
    return;
  }
  const collectionName = key === 'audit' ? 'audit' : 'movements';
  const render = key === 'audit' ? renderAudit : renderMovements;
  const bar = $(`[data-date-filter="${key === 'audit' ? 'audit' : 'movement'}"]`);
  if (state.dayUnsub[key]) state.dayUnsub[key]();
  state.dayUnsub[key] = null;
  showDayOnBar(bar, iso);
  if (!iso) {
    state.day[key] = null;
    render();
    return;
  }
  const [y, m, d] = iso.split('-').map(Number);
  const start = new Date(y, m - 1, d);
  const end = new Date(y, m - 1, d + 1);
  state.day[key] = { date: iso, items: [], loading: true };
  render();
  const { F, db } = state.fb;
  const q = F.query(F.collection(db, collectionName), F.where('at', '>=', start), F.where('at', '<', end), F.orderBy('at', 'desc'), F.limit(2000));
  state.dayUnsub[key] = F.onSnapshot(q, (snap) => {
    if (!state.day[key] || state.day[key].date !== iso) return;
    state.day[key] = { date: iso, items: snap.docs.map((doc) => ({ id: doc.id, ...doc.data() })), loading: false };
    render();
  }, reportError);
}

function bindDateFilter(barKey, key) {
  const bar = $(`[data-date-filter="${barKey}"]`);
  const input = bar.querySelector('input[type=hidden]');
  const btn = bar.querySelector('.date-btn');
  btn.addEventListener('click', () => {
    if (btn.getAttribute('aria-expanded') === 'true') { closeCalendar(); return; }
    openCalendar(btn, { value: input.value, max: isoDay(new Date()), onPick: (iso) => setDay(key, iso) });
  });
  bar.querySelector('[data-today]').addEventListener('click', () => setDay(key, isoDay(new Date())));
  bar.querySelector('[data-clear]').addEventListener('click', () => setDay(key, ''));
  for (const btn of bar.querySelectorAll('.day-step')) {
    btn.addEventListener('click', () => {
      const base = input.value ? new Date(`${input.value}T12:00:00`) : new Date();
      base.setDate(base.getDate() + Number(btn.dataset.step));
      if (base > new Date()) return;
      setDay(key, isoDay(base));
    });
  }
}

// =====================================================================
//  Minha conta
// =====================================================================
async function onSaveProfile(event) {
  event.preventDefault();
  const name = $('#profile-name').value.trim().slice(0, 80);
  const sector = $('#profile-sector').value;
  if (!name) { toast('Digite seu nome.', 'error'); return; }
  if (!sector) { toast('Escolha o seu setor.', 'error'); return; }
  const { F, A, db } = state.fb;
  await busy(event.submitter, async () => {
    try {
      await F.updateDoc(F.doc(db, 'users', state.user.uid), { name, sector, updatedAt: F.serverTimestamp() });
      await A.updateProfile(state.user, { displayName: name });
      toast('Dados salvos.', 'success');
    } catch (error) {
      reportError(error);
    }
  });
}

// ---------- Trocar o e-mail da conta ----------
// O Firebase manda um link para o e-mail novo; a troca só acontece quando a pessoa clica nele.
// O e-mail antigo recebe um aviso com um link para desfazer, se não tiver sido ela.
// Depois da troca o Firebase encerra as sessões abertas: a pessoa entra de novo com o mesmo nome.cmed e senha.
let syncingEmail = false;
let emailWatch = null;

const emailLocked = () => isAdminEmail(state.user?.email) || isDevEmail(state.user?.email);

function renderEmailChange() {
  const button = $('#email-change');
  const note = $('#email-pending');
  if (!button || !note) return;
  button.classList.remove('hidden');
  const pending = state.pendingEmail;
  note.classList.toggle('hidden', !pending);
  if (pending) {
    clear(note,
      'Aguardando você confirmar ', h('strong', {}, pending), '. Abra o link que mandamos para esse e-mail. Até lá, o login continua com o atual. ',
      h('button', { type: 'button', class: 'link', onclick: () => openEmailChange(pending) }, 'Reenviar'));
  }
  watchEmailChange();
}

// Lê do nome.cmed se há uma troca esperando confirmação
async function loadPendingEmail() {
  if (!state.profile?.username) return;
  const entry = await usernameEntry(state.profile.username);
  const pending = entry?.pendingEmail && entry.pendingEmail.toLowerCase() !== (state.user?.email || '').toLowerCase() ? entry.pendingEmail : '';
  if (pending !== (state.pendingEmail || '')) { state.pendingEmail = pending; renderEmailChange(); }
}

// Enquanto espera a confirmação, confere quando a pessoa volta para o sistema (e de tempos em tempos)
function watchEmailChange() {
  if (!state.pendingEmail || !state.user) { clearInterval(emailWatch); emailWatch = null; return; }
  if (emailWatch) return;
  emailWatch = setInterval(() => { if (document.visibilityState === 'visible') checkEmailChange(); }, 20000);
}

async function checkEmailChange() {
  if (!state.user) { clearInterval(emailWatch); emailWatch = null; return; }
  if (!state.pendingEmail || syncingEmail) return;
  try {
    await state.user.reload();
  } catch (error) {
    if (['auth/user-token-expired', 'auth/invalid-user-token'].includes(error.code)) emailChangedSignOut();
    return;
  }
  if (state.profile?.email && state.user.email && state.user.email.toLowerCase() !== state.profile.email.toLowerCase()) syncAccountEmail();
}

async function emailChangedSignOut() {
  clearInterval(emailWatch);
  emailWatch = null;
  state.pendingEmail = '';
  toast('Seu e-mail foi trocado. Entre de novo com o mesmo usuário e senha.', 'success');
  try { await state.fb.A.signOut(state.fb.auth); } catch { /* já saiu */ }
}

async function syncAccountEmail() {
  if (syncingEmail || !state.user) return;
  syncingEmail = true;
  const { F, db } = state.fb;
  try {
    await state.user.getIdToken(true); // o banco confere o e-mail novo pelo token
    const email = state.user.email;
    const batch = F.writeBatch(db);
    batch.update(F.doc(db, 'users', state.user.uid), { email, updatedAt: F.serverTimestamp() });
    if (state.profile?.username) {
      batch.update(F.doc(db, 'usernames', state.profile.username), { email, pendingEmail: F.deleteField() });
    }
    await batch.commit();
    state.pendingEmail = '';
    $('#profile-email').value = email;
    renderEmailChange();
    toast(`Pronto: seu e-mail agora é ${email}.`, 'success');
  } catch (error) {
    if (['auth/user-token-expired', 'auth/invalid-user-token'].includes(error.code)) emailChangedSignOut();
    else reportError(error, 'troca de e-mail');
  } finally {
    syncingEmail = false;
  }
}

function openEmailChange(prefill = '') {
  const { A } = state.fb;
  // Admin principal e Dev: o acesso vem deste e-mail (config.js e firestore.rules)
  const locked = emailLocked();
  const lockedNote = locked ? h('div', { class: 'email-locked-note' },
    h('strong', {}, `Atenção: seu acesso de ${isDevEmail(state.user.email) ? 'Dev e de administrador principal' : 'administrador principal'} vem deste e-mail.`),
    h('p', {}, 'Antes de clicar no link de confirmação, coloque o e-mail novo nas listas ADMIN_EMAILS e DEV_EMAILS (em js/config.js e no firestore.rules) e publique as regras. Se confirmar antes, você entra como uma conta comum e perde esse acesso até as listas serem atualizadas.')) : null;
  const understood = locked ? h('input', { type: 'checkbox' }) : null;
  const withPassword = hasPassword(state.user);
  const newEmail = h('input', { type: 'email', autocomplete: 'email', maxlength: '120', value: prefill, placeholder: 'nome@exemplo.com' });
  const password = withPassword ? h('input', { type: 'password', autocomplete: 'current-password', maxlength: '128' }) : null;
  const errorEl = h('p', { class: 'form-error', role: 'alert' });
  const send = h('button', { type: 'button', class: 'btn btn-primary' }, withPassword ? 'Enviar link de confirmação' : 'Confirmar com o Google e enviar');

  // Antes de mexer no e-mail o Firebase pede que a pessoa prove que é ela
  const confirmIdentity = async () => {
    if (withPassword) {
      await A.reauthenticateWithCredential(state.user, A.EmailAuthProvider.credential(state.user.email, password.value));
    } else if (isDesktopApp()) {
      const token = await window.__TAURI_INTERNALS__.invoke('google_login');
      await A.reauthenticateWithCredential(state.user, A.GoogleAuthProvider.credential(token));
    } else {
      const provider = new A.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account', login_hint: state.user.email });
      await A.reauthenticateWithPopup(state.user, provider);
    }
  };

  send.addEventListener('click', () => busy(send, async () => {
    errorEl.textContent = '';
    const email = newEmail.value.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { errorEl.textContent = 'Digite um e-mail válido.'; return; }
    if (email === (state.user.email || '').toLowerCase()) { errorEl.textContent = 'Esse já é o seu e-mail.'; return; }
    if (withPassword && !password.value) { errorEl.textContent = 'Digite sua senha atual.'; return; }
    if (locked && !understood.checked) { errorEl.textContent = 'Marque que você entendeu o aviso sobre o seu acesso.'; return; }
    try {
      await confirmIdentity();
      await sendWithFallback((settings) => A.verifyBeforeUpdateEmail(state.user, email, settings));
      // Guarda o e-mail novo no nome.cmed: assim o login continua funcionando logo depois da confirmação
      if (state.profile?.username) {
        const { F, db } = state.fb;
        await F.updateDoc(F.doc(db, 'usernames', state.profile.username), { pendingEmail: email });
      }
      state.pendingEmail = email;
      renderEmailChange();
      closeModal();
      toast(`Enviamos o link para ${email}. A troca só acontece quando você clicar nele.`, 'success');
    } catch (error) {
      const code = typeof error === 'string' ? error : error?.code;
      errorEl.textContent = code === 'auth/invalid-credential' || code === 'auth/wrong-password' ? 'A senha atual está errada.'
        : code === 'auth/email-already-in-use' ? 'Esse e-mail já é usado por outra conta.'
        : code === 'auth/user-mismatch' ? 'Escolha a mesma conta Google com que você entra no sistema.'
        : ['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled', 'cancelled'].includes(code) ? 'Confirmação com o Google cancelada.'
        : code === 'auth/too-many-requests' ? 'Foram muitas tentativas seguidas. Espere alguns minutos e tente de novo.'
        : typeof error === 'string' ? 'Não foi possível confirmar com o Google agora. Tente de novo.'
        : friendlyError(error);
      if (!['auth/invalid-credential', 'auth/wrong-password', 'auth/email-already-in-use', 'cancelled', 'auth/popup-closed-by-user'].includes(code)) {
        logError(code || 'trocar-email', error?.message || String(error), 'trocar-email');
      }
    }
  }));

  openModal({
    title: 'Trocar e-mail',
    body: h('div', { class: 'stack-form' },
      h('p', { class: 'muted small' }, 'Seu e-mail atual é ', h('strong', {}, state.user.email), '.'),
      lockedNote,
      field('E-mail novo', newEmail),
      password ? field('Sua senha atual', password, 'Para confirmar que é você.') : h('p', { class: 'muted small' }, 'Sua conta entra pelo Google: vamos pedir para você escolher a sua conta de novo, para confirmar que é você.'),
      h('ul', { class: 'confirm-list small' },
        h('li', {}, 'Mandamos um link para o e-mail novo. A troca só acontece quando você clicar nele.'),
        h('li', {}, 'Até lá, nada muda: você continua entrando como sempre.'),
        h('li', {}, 'Depois de confirmar, entre de novo com o mesmo usuário (nome.cmed) e a mesma senha.'),
        h('li', {}, 'O e-mail atual recebe um aviso da troca, com um link para desfazer se não tiver sido você.')),
      locked ? h('label', { class: 'check-line' }, understood, ' Entendi: vou atualizar as listas antes de confirmar.') : null,
      errorEl),
    actions: [h('button', { type: 'button', class: 'btn btn-ghost', onclick: closeModal }, 'Cancelar'), send]
  });
  (prefill ? (password || send) : newEmail).focus();
}

async function onChangePassword(event) {
  event.preventDefault();
  const errorEl = $('#password-error');
  errorEl.textContent = '';
  const current = $('#pw-current').value;
  const next = $('#pw-new').value;
  const problem = passwordProblem(next);
  if (!current) { errorEl.textContent = 'Digite a senha atual.'; return; }
  if (problem) { errorEl.textContent = problem; return; }
  const { A } = state.fb;
  if (!state.user.providerData?.some((p) => p.providerId === 'password')) {
    errorEl.textContent = 'Sua conta ainda não tem senha. Use "Esqueci minha senha" para receber um link e criar uma.';
    return;
  }
  await busy(event.submitter, async () => {
    try {
      const cred = A.EmailAuthProvider.credential(state.user.email, current);
      await A.reauthenticateWithCredential(state.user, cred);
      await A.updatePassword(state.user, next);
      $('#form-password').reset();
      $('#pw-username').value = state.profile?.username || state.user.email;
      toast('Senha trocada.', 'success');
    } catch (error) {
      errorEl.textContent = error.code === 'auth/invalid-credential' || error.code === 'auth/wrong-password'
        ? 'A senha atual está errada. Se não lembra, use "Esqueci minha senha".' : friendlyError(error);
    }
  });
}

// =====================================================================
//  Chamados (suporte)
// =====================================================================
// Quem atende os chamados: Dev, administradores e quem é da TI já liberado.
// Mantenha igual a isSupport() no firestore.rules.
const isSupport = () => state.realLevel >= 4 || (state.realLevel >= 1 && state.profile?.sector === TI_SECTOR);
const TICKET_TYPES = {
  conta: 'Problema com a conta', bug: 'Algo não funciona', duvida: 'Dúvida ou pedido', sugestao: 'Sugestão', outro: 'Outro'
};
const TICKET_STATUS = { aberto: 'Aberto', andamento: 'Em andamento', resolvido: 'Resolvido' };
const SECTION_NAMES = {
  painel: 'Painel', produtos: 'Produtos', movimentos: 'Movimentações', emprestimos: 'Empréstimos', relatorio: 'Relatório do mês',
  cadastros: 'Grupos e setores', usuarios: 'Usuários', historico: 'Histórico', perfil: 'Minha conta', dev: 'Dev',
  chamados: 'Chamados'
};
const unreadFor = (t) => (isSupport() && t.by !== state.user?.uid ? t.unreadForSupport : t.unreadForUser);

function renderTickets() {
  const list = $('#ticket-list');
  if (!list) return;
  const support = isSupport();
  $('#ticket-chips').classList.toggle('hidden', !support);
  $('#tickets-intro').textContent = support
    ? 'Chamados abertos pelas pessoas do sistema. Os mais recentes ficam em cima.'
    : 'Teve problema com a conta, encontrou algo que não funciona ou tem uma dúvida? Abra um chamado e acompanhe a resposta por aqui.';
  const unread = state.tickets.filter(unreadFor).length;
  $('#tickets-badge').textContent = unread;
  $('#tickets-badge').classList.toggle('hidden', !unread);
  const pending = state.tickets.filter((t) => t.status !== 'resolvido').length;
  for (const chip of $$('#ticket-chips .chip')) {
    chip.setAttribute('aria-pressed', String(chip.dataset.ticket === state.ticketFilter));
    const counter = chip.querySelector('.chip-count');
    if (counter) counter.textContent = pending || '';
  }
  if (state.ticketsBlocked) {
    clear(list, h('li', { class: 'empty' }, support
      ? 'Os chamados ainda não foram liberados no banco: publique o firestore.rules atualizado no Firebase (Firestore → Regras).'
      : 'Os chamados ainda estão sendo ativados. Tente de novo mais tarde.'));
    $('#new-ticket').disabled = true;
    return;
  }
  $('#new-ticket').disabled = false;
  const day = state.ticketDay;
  const shown = state.tickets.filter((t) => (!support || !state.ticketFilter
    || (state.ticketFilter === 'pendentes' ? t.status !== 'resolvido' : t.status === state.ticketFilter))
    && (!day || (toDate(t.at) && isoDay(toDate(t.at)) === day)));
  // "aberto em" é a data em que o chamado foi criado; a situação (Abertos/Resolvidos) vem antes, separada
  const n = shown.length;
  const statusWord = support && state.ticketFilter === 'resolvido' ? (n === 1 ? ' resolvido' : ' resolvidos')
    : support && state.ticketFilter === 'pendentes' ? (n === 1 ? ' ainda não resolvido' : ' ainda não resolvidos') : '';
  $('#ticket-info').textContent = day
    ? `${fmtNum(n)} ${n === 1 ? 'chamado' : 'chamados'}${statusWord}${statusWord ? ',' : ''} ${n === 1 ? 'aberto' : 'abertos'} em ${fmtDay(day)}.`
    : '';
  if (!shown.length) {
    clear(list, h('li', { class: 'empty' }, day
      ? 'Nenhum chamado aberto neste dia.'
      : state.tickets.length
        ? 'Nenhum chamado com esse filtro.'
        : support ? 'Nenhum chamado ainda.' : 'Você ainda não abriu nenhum chamado.'));
    return;
  }
  clear(list, shown.map((t) => h('li', {},
    h('button', { type: 'button', class: `ticket-card${unreadFor(t) ? ' is-unread' : ''}`, onclick: () => openTicket(t.id) },
      h('span', { class: 'ticket-top' },
        h('span', { class: `ticket-status st-${t.status}` }, TICKET_STATUS[t.status] || t.status),
        h('span', { class: 'ticket-type' }, TICKET_TYPES[t.type] || t.type),
        unreadFor(t) ? h('span', { class: 'ticket-new' }, support ? 'Novidade' : 'Nova resposta') : null),
      h('strong', { class: 'ticket-subject' }, t.subject),
      h('span', { class: 'ticket-meta' },
        support ? `${t.byName}${t.username ? ` (${t.username})` : ''} · ` : '',
        `Aberto em ${fmtDateTime(t.at)}`,
        t.updatedAt && toDate(t.updatedAt)?.getTime() !== toDate(t.at)?.getTime() ? ` · atualizado ${fmtDateTime(t.updatedAt)}` : '')))));
}

function openTicketForm() {
  const type = selectEl({ required: true }, [{ value: '', label: 'Escolha o tipo' }, ...Object.entries(TICKET_TYPES).map(([value, label]) => ({ value, label }))], '');
  const subject = h('input', { type: 'text', maxlength: 100, required: true, placeholder: 'Ex.: Não consigo dar saída no papel A4' });
  const text = h('textarea', { maxlength: 2000, rows: 5, required: true, placeholder: 'Conte o que aconteceu, o que você estava tentando fazer e, se der, o que apareceu na tela.' });
  const errorEl = h('p', { class: 'form-error', role: 'alert' });
  const from = SECTION_NAMES[state.prevSection] || '';
  const form = h('form', { class: 'stack-form', novalidate: true, onsubmit: (e) => saveTicket(e, { type, subject, text }, errorEl) },
    field('Tipo', type),
    field('Assunto', subject),
    field('O que aconteceu?', text),
    h('p', { class: 'muted small' }, `Junto com o chamado vão, sozinhos, ${from ? `a tela em que você estava (${from}), ` : ''}o tipo de aparelho e a versão do sistema, para ajudar a entender o problema.`),
    errorEl,
    h('div', { class: 'modal-actions' },
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: closeModal }, 'Cancelar'),
      h('button', { type: 'submit', class: 'btn btn-primary' }, 'Enviar chamado')));
  openModal({ title: 'Abrir chamado', body: form });
}

async function saveTicket(event, f, errorEl) {
  event.preventDefault();
  errorEl.textContent = '';
  const subject = f.subject.value.trim();
  const text = f.text.value.trim();
  const fail = (msg) => { haptic('erro'); errorEl.textContent = msg; };
  if (!f.type.value) return fail('Escolha o tipo do chamado.');
  if (!subject) return fail('Escreva o assunto.');
  if (!text) return fail('Conte o que aconteceu.');
  haptic();
  const { F, db } = state.fb;
  await busy(event.submitter, async () => {
    try {
      const ref = F.doc(F.collection(db, 'tickets'));
      const batch = F.writeBatch(db);
      batch.set(ref, {
        type: f.type.value, subject, status: 'aberto',
        by: state.user.uid, byName: myName(), username: state.profile?.username || '', email: state.user.email,
        section: SECTION_NAMES[state.prevSection] || '',
        env: isDesktopApp() ? 'programa' : isMobileDevice() ? 'celular' : 'navegador',
        version: APP_VERSION, ua: navigator.userAgent.slice(0, 220), recentErrors: recentErrors.join(' | ').slice(0, 600),
        unreadForSupport: true, unreadForUser: false, at: F.serverTimestamp(), updatedAt: F.serverTimestamp()
      });
      batch.set(F.doc(F.collection(db, 'tickets', ref.id, 'messages')), {
        text, by: state.user.uid, byName: myName(), support: isSupport(), at: F.serverTimestamp()
      });
      await batch.commit();
      closeModal();
      toast('Chamado enviado. A resposta aparece aqui em Chamados.', 'success');
    } catch (error) {
      haptic('erro');
      errorEl.textContent = friendlyError(error);
    }
  });
}

let ticketUnsub = null;
function openTicket(id) {
  const t = state.tickets.find((x) => x.id === id);
  if (!t) return;
  const { F, db } = state.fb;
  const support = isSupport();
  const mine = t.by === state.user.uid;
  const thread = h('ol', { class: 'ticket-thread', 'aria-live': 'polite' }, h('li', { class: 'muted small' }, 'Carregando a conversa…'));
  const reply = h('textarea', { maxlength: 2000, rows: 3, placeholder: support && !mine ? 'Escreva a resposta para a pessoa' : 'Escreva uma mensagem' });
  const errorEl = h('p', { class: 'form-error', role: 'alert' });
  const statusPick = support
    ? selectEl({}, Object.entries(TICKET_STATUS).map(([value, label]) => ({ value, label })), t.status)
    : null;

  // Marca como lido
  const readField = support && !mine ? 'unreadForSupport' : 'unreadForUser';
  if (t[readField]) F.updateDoc(F.doc(db, 'tickets', id), { [readField]: false }).catch(() => {});

  const info = support
    ? h('dl', { class: 'kv ticket-info' },
        h('div', {}, h('dt', {}, 'Quem abriu'), h('dd', {}, `${t.byName}${t.username ? ` (${t.username})` : ''}`)),
        h('div', {}, h('dt', {}, 'E-mail'), h('dd', {}, t.email)),
        h('div', {}, h('dt', {}, 'Tipo'), h('dd', {}, TICKET_TYPES[t.type] || t.type)),
        t.section ? h('div', {}, h('dt', {}, 'Estava em'), h('dd', {}, t.section)) : null,
        h('div', {}, h('dt', {}, 'Aparelho'), h('dd', {}, `${t.env || '—'} · versão ${t.version || '—'}`)),
        t.ua ? h('div', {}, h('dt', {}, 'Navegador'), h('dd', { class: 'small' }, t.ua)) : null,
        t.recentErrors ? h('div', {}, h('dt', {}, 'Erros recentes'), h('dd', { class: 'small' }, t.recentErrors)) : null)
    : h('p', { class: 'muted small' }, `${TICKET_TYPES[t.type] || ''} · aberto em ${fmtDateTime(t.at)}`);

  const send = async (event) => {
    event.preventDefault();
    errorEl.textContent = '';
    const text = reply.value.trim();
    const newStatus = statusPick ? statusPick.value : (t.status === 'resolvido' ? 'aberto' : t.status);
    if (!text && (!statusPick || newStatus === t.status)) { errorEl.textContent = 'Escreva uma mensagem.'; return; }
    haptic();
    await busy(event.submitter, async () => {
      try {
        const batch = F.writeBatch(db);
        if (text) {
          batch.set(F.doc(F.collection(db, 'tickets', id, 'messages')), {
            text, by: state.user.uid, byName: myName(), support, at: F.serverTimestamp()
          });
        }
        const answeringOther = support && !mine;
        batch.update(F.doc(db, 'tickets', id), {
          status: newStatus,
          unreadForSupport: answeringOther ? false : Boolean(text) || t.unreadForSupport === true,
          unreadForUser: answeringOther ? Boolean(text) || newStatus !== t.status : false,
          updatedAt: F.serverTimestamp()
        });
        await batch.commit();
        t.status = newStatus;
        reply.value = '';
        toast(text ? 'Mensagem enviada.' : 'Situação atualizada.', 'success');
      } catch (error) {
        haptic('erro');
        errorEl.textContent = friendlyError(error);
      }
    });
  };

  const closeBtn = !support && t.status !== 'resolvido'
    ? h('button', { type: 'button', class: 'btn btn-ghost', onclick: async (e) => {
        await busy(e.currentTarget, async () => {
          try {
            await F.updateDoc(F.doc(db, 'tickets', id), { status: 'resolvido', unreadForSupport: true, updatedAt: F.serverTimestamp() });
            toast('Chamado encerrado.', 'success');
            closeModal();
          } catch (error) { toast(friendlyError(error), 'error'); }
        });
      } }, 'Já resolveu, encerrar')
    : null;

  const form = h('form', { class: 'stack-form ticket-reply', novalidate: true, onsubmit: send },
    statusPick ? field('Situação', statusPick) : null,
    field(support && !mine ? 'Responder' : (t.status === 'resolvido' ? 'Mandar mensagem (reabre o chamado)' : 'Mandar mensagem'), reply),
    errorEl,
    h('div', { class: 'modal-actions' }, closeBtn,
      h('button', { type: 'submit', class: 'btn btn-primary' }, support && !mine ? 'Enviar resposta' : 'Enviar')));

  openModal({ title: t.subject, body: h('div', { class: 'ticket-view' }, info, thread, form), wide: true });

  // Conversa em tempo real enquanto a janela estiver aberta
  if (ticketUnsub) ticketUnsub();
  ticketUnsub = F.onSnapshot(F.query(F.collection(db, 'tickets', id, 'messages'), F.orderBy('at', 'asc')), (snap) => {
    const msgs = snap.docs.map((d) => d.data());
    clear(thread, msgs.length ? msgs.map((m) => h('li', { class: `ticket-msg${m.support ? ' from-support' : ''}${m.by === state.user.uid ? ' mine' : ''}` },
      h('span', { class: 'ticket-msg-head' }, h('strong', {}, m.support ? `${m.byName} · Suporte` : m.byName), ' ', h('span', { class: 'muted' }, fmtDateTime(m.at))),
      h('p', {}, m.text))) : h('li', { class: 'muted small' }, 'Sem mensagens.'));
    thread.scrollTop = thread.scrollHeight;
  }, (error) => { reportError(error, 'conversa do chamado'); });
  const modal = $('#modal');
  const stop = () => { if (ticketUnsub) { ticketUnsub(); ticketUnsub = null; } modal.removeEventListener('close', stop); };
  modal.addEventListener('close', stop);
}

// "Esqueci minha senha" em Minha conta: manda o link de troca para o e-mail da conta
const maskEmail = (email) => {
  const [user, domain] = String(email).split('@');
  return `${user.slice(0, 2)}${'•'.repeat(Math.max(3, user.length - 2))}@${domain}`;
};
let resetCooldown = null;
async function onForgotInside() {
  const btn = $('#pw-forgot');
  const errorEl = $('#password-error');
  const okEl = $('#password-ok');
  errorEl.textContent = '';
  okEl.textContent = '';
  const email = state.user?.email;
  if (!email) return;
  let sent = false;
  await busy(btn, async () => {
    try {
      await sendWithFallback((settings) => state.fb.A.sendPasswordResetEmail(state.fb.auth, email, settings));
      okEl.textContent = `Enviamos um link para ${maskEmail(email)}. Abra o e-mail e escolha a senha nova (veja também o spam).`;
      sent = true;
    } catch (error) {
      errorEl.textContent = friendlyError(error);
    }
  });
  if (!sent) return;
  // Espera 60 segundos antes de deixar pedir de novo
  let left = 60;
  btn.disabled = true;
  clearInterval(resetCooldown);
  const tick = () => { btn.textContent = `Reenviar em ${left}s`; };
  tick();
  resetCooldown = setInterval(() => {
    left -= 1;
    if (left > 0) { tick(); return; }
    clearInterval(resetCooldown);
    btn.disabled = false;
    btn.textContent = 'Reenviar o e-mail';
  }, 1000);
}

// =====================================================================
//  Exportação
// =====================================================================
function exportProducts() {
  const rows = [['Produto', 'Código', 'Grupo', 'Setor', 'Local', 'Quantidade', 'Unidade', 'Mínimo', 'Situação', 'Fabricado em', 'Válido até', 'Observações']];
  for (const p of filteredProducts()) {
    const status = stockStatus(p);
    rows.push([p.name, p.code, catName(p.categoryId), groupName(p.groupId), p.location, p.quantity, p.unit || 'un', p.minQuantity,
      status === 'out' ? 'Zerado' : status === 'low' ? 'No mínimo' : 'Ok',
      p.madeAt ? fmtDay(p.madeAt) : '', p.expiresAt ? fmtDay(p.expiresAt) : '', p.notes]);
  }
  downloadCsv(`inventario-${new Date().toISOString().slice(0, 10)}.csv`, rows);
}


function exportMovements() {
  const rows = [['Data e hora', 'Produto', 'Tipo', 'Quantidade', 'Antes', 'Depois', 'Responsável', 'Observação']];
  for (const m of visibleMovements()) {
    rows.push([fmtDateTime(m.at), m.productName, MOVE_LABEL[m.type] || m.type, m.quantity, m.before, m.after, m.byName, m.note]);
  }
  const suffix = state.day.movements ? state.day.movements.date : new Date().toISOString().slice(0, 10);
  downloadCsv(`movimentacoes-${suffix}.csv`, rows);
}

function exportAudit() {
  const rows = [['Data e hora', 'Quem', 'O que', 'Detalhe']];
  for (const a of visibleAudit()) rows.push([fmtDateTime(a.at), a.actorName, a.action, a.detail]);
  const suffix = state.day.audit ? state.day.audit.date : new Date().toISOString().slice(0, 10);
  downloadCsv(`historico-${suffix}.csv`, rows);
}

// =====================================================================
//  Eventos fixos
// =====================================================================
async function busy(button, fn) {
  if (button) { button.disabled = true; button.classList.add('loading'); }
  try { await fn(); } finally {
    if (button) { button.disabled = false; button.classList.remove('loading'); }
  }
}

async function goToLogin() {
  stopVerifyPolling();
  if (state.fb?.auth.currentUser) {
    await signOutNow(); // a mudança de sessão já mostra a tela de login
    return;
  }
  showAuthPanel('login');
  showView('auth');
}

function showAuthPanel(panel) {
  for (const el of $$('.auth-panel')) el.classList.toggle('hidden', el.id !== `panel-${panel}`);
  for (const el of $$('.form-error, .form-ok', $('#view-auth'))) el.textContent = '';
  const first = $(`#panel-${panel} input`);
  if (document.body.dataset.view === 'auth') { setHash(PANEL_HASH[panel]); setTitle(PANEL_TITLES[panel]); }
  if (first && document.body.dataset.view === 'auth') first.focus();
}

function bindStaticUi() {
  document.title = `Inventário · ${ORG_NAME}`;
  $('#form-login').addEventListener('submit', onLogin);
  $('#form-register').addEventListener('submit', onRegister);
  $('#form-forgot').addEventListener('submit', onForgot);
  $('#pw-forgot').addEventListener('click', onForgotInside);
  $('#email-change').addEventListener('click', () => openEmailChange());
  // Voltou para o sistema depois de clicar no link (talvez no celular): confere se a troca já valeu
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkEmailChange(); });
  $('#new-ticket').addEventListener('click', openTicketForm);
  for (const chip of $$('#ticket-chips .chip')) {
    chip.addEventListener('click', () => { state.ticketFilter = chip.dataset.ticket; renderTickets(); });
  }
  $('#form-username').addEventListener('submit', onChooseUsername);
  $('#form-create-password').addEventListener('submit', onCreatePassword);
  $('#login-google').addEventListener('click', (e) => onGoogle(e, $('#login-error')));
  $('#register-google').addEventListener('click', (e) => onGoogle(e, $('#register-error')));
  for (const id of ['#reg-user', '#un-user']) {
    $(id).addEventListener('blur', (e) => { if (e.target.value.trim()) e.target.value = normalizeUsername(e.target.value); });
  }
  $('#verify-resend').addEventListener('click', onResendVerification);
  $('#verify-check').addEventListener('click', (e) => busy(e.currentTarget, () => state.verifyCheck?.(true)));
  for (const btn of $$('[data-panel]')) btn.addEventListener('click', () => showAuthPanel(btn.dataset.panel));
  // Dentro do sistema, Sair pede confirmação (nas telas de espera/bloqueio sai direto)
  for (const btn of $$('[data-signout]')) btn.addEventListener('click', async () => {
    if (btn.closest('#view-app')) {
      setAccount(false);
      const ok = await confirmDialog({ title: 'Sair do sistema', message: 'Você quer sair mesmo?', confirmLabel: 'Sair', cancelLabel: 'Voltar', danger: true });
      if (!ok) return;
      setMenu(false);
    }
    signOutNow();
  });
  for (const btn of $$('.pass-toggle')) {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.target);
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.textContent = show ? 'Ocultar' : 'Mostrar';
      btn.setAttribute('aria-label', show ? 'Ocultar senha' : 'Mostrar senha');
    });
  }
  $('#reg-password').addEventListener('input', (e) => {
    const problem = e.target.value ? passwordProblem(e.target.value) : '';
    const hint = $('#reg-strength');
    hint.textContent = problem || (e.target.value ? 'Senha ok.' : 'Pelo menos 8 caracteres, com letras e números.');
    hint.classList.toggle('ok', Boolean(e.target.value) && !problem);
  });

  for (const btn of $$('.nav-item')) {
    btn.addEventListener('click', () => {
      showSection(btn.dataset.section);
      window.scrollTo({ top: 0 });
      $('#main').focus({ preventScroll: true });
    });
  }
  $('#menu-toggle').addEventListener('click', () => setMenu(!$('#sidebar').classList.contains('open')));
  $('#tab-menu').addEventListener('click', () => setMenu(!$('#sidebar').classList.contains('open')));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && $('#sidebar').classList.contains('open') && !$('#modal').open) setMenu(false);
  });
  window.matchMedia('(min-width: 861px)').addEventListener('change', (event) => { if (event.matches) setMenu(false); });
  window.addEventListener('resize', () => syncHighlights());
  // A fonte do menu pode terminar de carregar depois: ajusta a pílula ao tamanho final
  document.fonts?.ready.then(() => syncHighlights());
  // Bolinha no "Menu" da barra de baixo quando há pessoas aguardando ou erros novos
  const syncMenuBadge = () => {
    const any = ['#pending-badge', '#dev-badge', '#loans-badge', '#tickets-badge'].some((id) => { const el = $(id); return el && !el.classList.contains('hidden') && !el.closest('.nav-item')?.classList.contains('hidden'); });
    $('#tab-menu-badge').classList.toggle('hidden', !any);
  };
  const badgeWatch = new MutationObserver(syncMenuBadge);
  for (const id of ['#pending-badge', '#dev-badge', '#loans-badge', '#tickets-badge']) badgeWatch.observe($(id), { attributes: true, attributeFilter: ['class'] });
  for (const id of ['#pending-badge', '#dev-badge', '#loans-badge', '#tickets-badge']) badgeWatch.observe($(id).closest('.nav-item'), { attributes: true, attributeFilter: ['class'] });
  if (isMobileDevice()) $('#login-remember-label').textContent = 'Manter conectado neste aparelho';
  watchKeyboard();
  // Tema: Auto (segue o aparelho), Claro ou Escuro — fica guardado neste aparelho
  const syncThemeButtons = () => {
    const current = window.inventarioTema?.get() || 'auto';
    for (const btn of $$('[data-theme-option]')) btn.setAttribute('aria-checked', String(btn.dataset.themeOption === current));
    syncThemeGoo();
  };
  for (const btn of $$('[data-theme-option]')) {
    btn.addEventListener('click', () => { window.inventarioTema?.set(btn.dataset.themeOption); syncThemeButtons(); });
  }
  $('#who-btn').addEventListener('click', () => setAccount(!$('#sidebar-foot').classList.contains('pop-open')));
  document.addEventListener('click', (e) => {
    if ($('#sidebar-foot').classList.contains('pop-open') && !e.target.closest('#sidebar-foot, #who-btn')) setAccount(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && $('#sidebar-foot').classList.contains('pop-open')) { setAccount(false); $('#who-btn').focus(); }
  });
  syncThemeButtons();
  window.addEventListener('hashchange', () => {
    const target = location.hash.slice(1);
    if (document.body.dataset.view === 'auth' && panelFromHash(target)) { showAuthPanel(panelFromHash(target)); return; }
    if (document.body.dataset.view === 'app' && target && target !== state.section && !isScreenHash(target)) showSection(target);
  });
  // Abriu já num endereço: tela do sistema (ex.: #produtos) ou de entrada (ex.: #criar-conta)
  const initial = location.hash.slice(1);
  if (panelFromHash(initial)) state.authPanel = panelFromHash(initial);
  else if (initial && !isScreenHash(initial)) state.section = initial === 'auditoria' ? 'historico' : initial;

  document.addEventListener('click', (event) => {
    for (const menu of $$('details.more[open]')) if (!menu.contains(event.target)) menu.open = false;
  });
  // Menu "Mais": abre por cima de tudo (não fica preso na rolagem da tabela) e sobe se não couber embaixo
  document.addEventListener('toggle', (event) => {
    const details = event.target;
    if (!details.matches?.('details.more') || !details.open) return;
    for (const other of $$('details.more[open]')) if (other !== details) other.open = false;
    const menu = details.querySelector('.more-menu');
    const rect = details.querySelector('summary').getBoundingClientRect();
    details.dataset.top = rect.top;
    const height = menu.offsetHeight;
    const width = menu.offsetWidth;
    const fitsBelow = window.innerHeight - rect.bottom >= height + 8;
    menu.style.top = `${Math.max(8, fitsBelow ? rect.bottom + 4 : rect.top - height - 4)}px`;
    menu.style.left = `${Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8))}px`;
    menu.querySelector('button')?.focus();
  }, true);
  const closeMenus = () => { for (const menu of $$('details.more[open]')) menu.open = false; };
  window.addEventListener('resize', closeMenus);
  document.addEventListener('scroll', (event) => {
    if (event.target.closest?.('.more-menu')) return;
    for (const menu of $$('details.more[open]')) {
      const r = menu.querySelector('summary').getBoundingClientRect();
      if (Math.abs(r.top - Number(menu.dataset.top)) > 2) menu.open = false; // só fecha se o botão saiu do lugar
    }
  }, true);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') for (const menu of $$('details.more[open]')) { menu.open = false; menu.querySelector('summary').focus(); }
  });
  $('#pending-notice').addEventListener('click', () => showSection('usuarios'));
  // Logo: sempre volta para a tela de login (dentro do sistema, pede confirmação antes de sair)
  for (const btn of $$('[data-go-login]')) btn.addEventListener('click', goToLogin);
  $('#brand-home').addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Voltar para a tela de login',
      message: 'Você vai sair da sua conta. Para entrar de novo, use seu usuário e senha ou o Google.',
      confirmLabel: 'Sair e ir para o login'
    });
    if (ok) goToLogin();
  });
  $('#error-retry').addEventListener('click', retryOpen);
  // Atalho: tecla / abre a busca de produtos
  document.addEventListener('keydown', (event) => {
    if (event.key !== '/' || document.body.dataset.view !== 'app') return;
    if (event.target.closest('input, textarea, select, [contenteditable]') || $('#modal').open) return;
    event.preventDefault();
    showSection('produtos');
    $('#product-search').focus();
  });
  $('#new-product').addEventListener('click', () => openProductForm());
  $('#product-search').addEventListener('input', debounce(renderProducts, 120));
  $('#filter-category').addEventListener('change', renderProducts);
  $('#filter-group').addEventListener('change', renderProducts);
  for (const box of $$('#stats .kpi')) {
    box.addEventListener('click', () => {
      state.panelFilter = state.panelFilter === box.dataset.panel ? '' : box.dataset.panel; // clicar de novo volta ao normal
      renderDashboard();
      if (window.matchMedia('(max-width: 860px)').matches) $('#low-list').closest('.panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }
  $('#expiry-more').addEventListener('click', () => { state.expiryShowAll = !state.expiryShowAll; renderExpiryPanel(); });
  $('#low-more').addEventListener('click', () => {
    state.stockFilter = state.panelFilter === 'todos' ? '' : state.panelFilter || 'repor';
    renderProducts(); showSection('produtos');
  });
  for (const chip of $$('#stock-chips .kpi')) {
    chip.addEventListener('click', () => { state.stockFilter = chip.dataset.stock; renderProducts(); });
  }
  // Empréstimos
  $('#new-loan').addEventListener('click', () => openLoanForm());
  $('#loan-search').addEventListener('input', debounce(renderLoans, 120));
  for (const chip of $$('#loan-chips .chip')) {
    chip.addEventListener('click', () => { state.loanFilter = chip.dataset.loan; renderLoans(); });
  }
  $('#export-loans').addEventListener('click', exportLoans);
  $('#loans-notice').addEventListener('click', () => { state.loanFilter = 'atrasado'; renderLoans(); showSection('emprestimos'); });
  // Relatório do mês
  const moveMonth = (step) => {
    const m = state.report.month || thisMonth();
    state.report.month = new Date(m.getFullYear(), m.getMonth() + step, 1);
    loadReport();
  };
  $('#report-prev').addEventListener('click', () => moveMonth(-1));
  $('#report-next').addEventListener('click', () => moveMonth(1));
  $('#export-report').addEventListener('click', exportReport);
  // Exportar pelo Menu (celular)
  // No celular a busca não mostra o atalho de teclado "( / )"
  if (isMobileDevice()) for (const input of $$('[data-mobile-placeholder]')) input.placeholder = input.dataset.mobilePlaceholder;
  // Saiu do modo cartões (girou o celular, aumentou a janela): fecha a entrada/saída rápida
  window.matchMedia('(max-width: 720px)').addEventListener('change', () => { if (state.quick) { state.quick = null; renderProducts(); } });
  $('#movement-search').addEventListener('input', debounce(renderMovements, 120));
  $('#filter-movement-type').addEventListener('change', renderMovements);
  $('#export-products').addEventListener('click', exportProducts);
  $('#export-movements').addEventListener('click', exportMovements);
  $('#export-audit').addEventListener('click', exportAudit);
  $('#audit-search').addEventListener('input', debounce(renderAudit, 120));
  bindDateFilter('movement', 'movements');
  bindDateFilter('audit', 'audit');
  bindDateFilter('ticket', 'tickets');
  $('#form-category').addEventListener('submit', (e) => addTaxonomy(e, 'categories', $('#category-name'), 'grupo'));
  $('#form-group').addEventListener('submit', (e) => addTaxonomy(e, 'groups', $('#group-name'), 'setor'));
  $('#form-profile').addEventListener('submit', onSaveProfile);
  $('#form-password').addEventListener('submit', onChangePassword);
}

// =====================================================================
//  Aplicativo instalável (PWA)
// =====================================================================
let installPrompt = null;
const EXE_URL = 'https://github.com/juancerqueiramiranda/inventorymediterraneo/releases/latest/download/Inventario-Mediterraneo-Setup.exe';
const isWindows = () => /Windows/i.test(navigator.userAgent);
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
// No celular e no tablet não tem download: o botão "Baixar o App" some.
if (isStandalone() || isDesktopApp() || isMobileDevice()) for (const btn of $$('[data-install]')) btn.classList.add('hidden');
if (isWindows()) for (const sub of $$('[data-install] .app-download-text > span')) sub.textContent = 'Programa para Windows';

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  if (isMobileDevice()) return; // no celular não oferece instalar
  installPrompt = event;
});
window.addEventListener('appinstalled', () => {
  installPrompt = null;
  for (const btn of $$('[data-install]')) btn.classList.add('hidden');
  toast('App instalado. Ele aparece no menu Iniciar e na área de trabalho.', 'success');
});
for (const btn of $$('[data-install]')) {
  btn.addEventListener('click', async () => {
    if (isMobileDevice()) return;
    if (isWindows()) { downloadWindowsApp(); return; }
    if (installPrompt) {
      installPrompt.prompt();
      await installPrompt.userChoice;
      installPrompt = null;
      return;
    }
    showInstallHelp();
  });
}

// No Windows: baixa o instalador (.exe) e explica o aviso do Windows na primeira vez.
function downloadWindowsApp() {
  const link = h('a', { href: EXE_URL, download: 'Inventario-Mediterraneo-Setup.exe' });
  document.body.append(link);
  link.click();
  link.remove();
  openModal({
    title: 'Baixando o programa',
    body: h('div', { class: 'install-help' },
      h('img', { src: 'assets/icon-192.png', alt: '', width: 72, height: 72 }),
      h('ol', {},
        h('li', {}, 'Abra o arquivo ', h('strong', {}, 'Inventario-Mediterraneo-Setup.exe'), ' que foi baixado.'),
        h('li', {}, 'Se aparecer "O Windows protegeu o computador", clique em ', h('strong', {}, 'Mais informações'), ' e depois em ', h('strong', {}, 'Executar assim mesmo'), '. Isso só acontece na primeira vez.'),
        h('li', {}, 'Siga a instalação. O programa ganha um ícone na área de trabalho e no menu Iniciar.')),
      h('p', { class: 'muted small' }, 'Não precisa de permissão de administrador. As atualizações do sistema chegam sozinhas no programa.'),
      h('p', { class: 'small' }, 'O download não começou? ', h('a', { href: EXE_URL }, 'Clique aqui para baixar.'))),
    actions: [h('button', { type: 'button', class: 'btn btn-primary', onclick: closeModal }, 'Entendi')]
  });
}

// Quando o navegador não oferece a instalação direta, mostra como fazer.
// (Só no computador: no celular o botão nem aparece.)
function showInstallHelp() {
  const steps = ['Abra este site no Chrome ou no Edge.', 'Clique no ícone de instalar no fim da barra de endereço (um monitor com uma seta).', 'Confirme em "Instalar". O app vai para o menu Iniciar e para a área de trabalho.'];
  openModal({
    title: 'Baixar o App',
    body: h('div', { class: 'install-help' },
      h('img', { src: 'assets/icon-192.png', alt: '', width: 72, height: 72 }),
      h('ol', {}, steps.map((step) => h('li', {}, step))),
      h('p', { class: 'muted small' }, 'Não precisa de permissão de administrador. As atualizações chegam sozinhas.')),
    actions: [h('button', { type: 'button', class: 'btn btn-primary', onclick: closeModal }, 'Entendi')]
  });
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
  }
}
