import { ADMIN_EMAILS, DEV_EMAILS, IDLE_MINUTES, ORG_NAME } from './config.js';
import { initFirebase, isConfigured, SDK_VERSION } from './firebase.js';
import { createDev } from './dev.js';

// Versão do sistema (mostrada no Diagnóstico e nos registros de erro). Atualize a cada publicação importante.
export const APP_VERSION = '2026.12.05.5';
import {
  h, clear, $, $$, toast, openModal, closeModal, initModal, confirmDialog,
  fmtDate, fmtDateTime, fmtNum, toDate, debounce, normalize, downloadCsv, field, selectEl, openCalendar, closeCalendar, initCustomSelects, closeSelectList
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
  admin: { label: 'Administrador', level: 4, desc: 'Tudo, inclusive liberar pessoas, mudar níveis de acesso e ver o histórico.' },
  gestor: { label: 'Gestor', level: 3, desc: 'Produtos, grupos e setores, ajustes de contagem e exclusões.' },
  operador: { label: 'Operador', level: 2, desc: 'Cadastra e edita produtos e registra entradas e saídas.' },
  leitor: { label: 'Consulta', level: 1, desc: 'Só visualiza o estoque e o histórico.' },
  pendente: { label: 'Aguardando liberação', level: 0, desc: 'Conta nova. Não vê nada até ser liberada.' }
};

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
  audit: [],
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

function showView(name) {
  for (const view of $$('.view')) view.classList.toggle('hidden', view.id !== `view-${name}`);
  document.body.dataset.view = name;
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
function logError(code, message, where) {
  try {
    const user = state.fb?.auth.currentUser;
    if (!user || loggedCount >= 30) return;
    const key = `${code}|${where}`;
    if (Date.now() - (loggedRecently.get(key) || 0) < 60000) return; // não repete o mesmo erro em menos de 1 min
    loggedRecently.set(key, Date.now());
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

async function usernameTaken(username) {
  const { F, db } = state.fb;
  const snap = await F.getDoc(F.doc(db, 'usernames', username));
  return snap.exists();
}

async function emailForUsername(username) {
  const { F, db } = state.fb;
  try {
    const snap = await F.getDoc(F.doc(db, 'usernames', username));
    return snap.exists() ? snap.data().email : null;
  } catch {
    return null;
  }
}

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
    showAuthPanel('login');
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
    showUsernameView(user);
    return;
  }
  if (!hasPassword(user)) {
    await showCreatePasswordView(user);
    return;
  }
  const { F, db } = state.fb;
  state.profileUnsub = F.onSnapshot(F.doc(db, 'users', user.uid), (snap) => {
    applyProfile(snap.exists() ? { id: snap.id, ...snap.data() } : null);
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
  if (await usernameTaken(username)) throw Object.assign(new Error('taken'), { code: 'username-taken' });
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
  batch.set(F.doc(db, 'usernames', username), { uid: user.uid, email: user.email });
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

function showUsernameView(user) {
  const pending = readPending(user.uid);
  $('#un-name').value = pending?.name || user.displayName || '';
  $('#un-user').value = pending?.username || suggestUsername(user);
  $('#un-email').value = user.email;
  $('#un-sector').value = pending?.sector || '';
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
      if (await usernameTaken(username)) { errorEl.textContent = `O usuário ${username} já está em uso. Escolha outro.`; return; }
      if (needsPassword) { await addPasswordToAccount(user, password); await user.reload(); }
      await createProfile(user, name, username, sector);
      await handleAuth(user).catch((error) => showError(error));
    } catch (error) {
      errorEl.textContent = error.code === 'username-taken' ? `O usuário ${username} já está em uso. Escolha outro.` : friendlyError(error);
    }
  });
}

function applyProfile(profile) {
  const previousReal = state.realLevel;
  state.profile = profile;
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

  if (previousReal !== state.realLevel || !state.listeners.length) {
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
      const email = await emailForUsername(username);
      // Mesma mensagem para usuário inexistente e senha errada: não revela quem tem conta.
      if (!email) { errorEl.textContent = 'Usuário ou senha incorretos.'; return; }
      await A.setPersistence(auth, $('#login-remember').checked ? A.browserLocalPersistence : A.browserSessionPersistence);
      await A.signInWithEmailAndPassword(auth, email, password);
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
      const email = typed.includes('@') ? typed : await emailForUsername(normalizeUsername(typed));
      if (email) await sendWithFallback((settings) => state.fb.A.sendPasswordResetEmail(state.fb.auth, email, settings));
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
  if (state.realLevel >= 4) {
    listen(F.query(F.collection(db, 'users'), F.orderBy('createdAt', 'desc')), 'users', () => { renderUsers(); renderPendingBadge(); });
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
  Object.assign(state, { products: [], categories: [], groups: [], movements: [], users: [], audit: [], errors: [] });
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
  $('#who-name').textContent = myName();
  $('#who-user').textContent = state.profile?.username || '';
  $('#profile-user').value = state.profile?.username || '';
  const profileSector = $('#profile-sector');
  const hasDevOption = Array.from(profileSector.options).some((o) => o.value === DEV_SECTOR);
  const showDevOption = state.realLevel >= 5 || state.profile?.sector === DEV_SECTOR;
  if (showDevOption && !hasDevOption) profileSector.append(h('option', { value: DEV_SECTOR }, DEV_SECTOR));
  if (!showDevOption && hasDevOption) profileSector.querySelector(`option[value="${DEV_SECTOR}"]`).remove();
  profileSector.value = state.profile?.sector || '';
  profileSector.disabled = state.profile?.sector === DEV_SECTOR && state.realLevel < 5;
  const roleKey = isDevEmail(state.user?.email) ? 'dev' : isAdminEmail(state.user?.email) ? 'admin' : state.profile?.role;
  $('#who-role').textContent = ROLES[roleKey]?.label || '';
  $('#profile-role').textContent = ROLES[roleKey]?.label || '';
  $('#profile-name').value = state.profile?.name || '';
  $('#profile-email').value = state.user?.email || '';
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
  $('#tab-menu').classList.toggle('active', open);
  $('#tab-menu span:not(.tab-dot)').textContent = open ? 'Fechar' : 'Menu';
}

function showSection(section) {
  if (!canSee(section)) section = 'painel';
  state.section = section;
  document.body.dataset.section = section;
  if (section === 'dev') dev.render();
  for (const sec of $$('.section')) sec.classList.toggle('hidden', sec.id !== `sec-${section}`);
  for (const btn of $$('.nav-item')) {
    const active = btn.dataset.section === section;
    btn.classList.toggle('active', active);
    if (active) btn.setAttribute('aria-current', 'page'); else btn.removeAttribute('aria-current');
  }
  setMenu(false);
  if (location.hash !== `#${section}`) history.replaceState(null, '', `#${section}`);
}

function renderAll() {
  renderFilters();
  renderDashboard();
  renderProducts();
  renderMovements();
  renderTaxonomy();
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
    items.push(h('div', { class: `banner ${cfg.noticeTone === 'warn' ? 'banner-warn' : 'banner-info'}`, role: 'status' }, h('span', {}, cfg.notice)));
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
function renderDashboard() {
  const totalItems = state.products.reduce((sum, p) => sum + (Number(p.quantity) || 0), 0);
  const low = state.products.filter((p) => stockStatus(p) !== 'ok');
  const startOfDay = new Date(); startOfDay.setHours(0, 0, 0, 0);
  const today = state.movements.filter((m) => (toDate(m.at) || new Date()) >= startOfDay);

  const stat = (label, value, tone, section) => h('button', {
    type: 'button', class: `stat ${tone || ''}`, onclick: () => {
      if (section === 'low') { $('#filter-low').checked = true; renderProducts(); showSection('produtos'); }
      else showSection(section);
    }
  }, h('span', { class: 'stat-value' }, fmtNum(value)), h('span', { class: 'stat-label' }, label));

  clear($('#stats'),
    stat('produtos cadastrados', state.products.length, '', 'produtos'),
    stat('itens em estoque', totalItems, '', 'produtos'),
    stat(low.length === 1 ? 'produto no mínimo ou zerado' : 'produtos no mínimo ou zerados', low.length, low.length ? 'warn' : '', 'low'),
    stat(today.length === 1 ? 'movimentação hoje' : 'movimentações hoje', today.length, '', 'movimentos'));

  const lowSorted = [...low].sort((a, b) => ratio(a) - ratio(b)).slice(0, 8);
  clear($('#low-list'), lowSorted.length
    ? lowSorted.map((p) => h('li', {},
        h('div', { class: 'list-main' }, h('strong', {}, p.name), h('span', { class: 'muted small' }, [catName(p.categoryId), p.location].filter(Boolean).join(' · ') || 'Sem grupo')),
        tide(p)))
    : h('li', { class: 'empty' }, state.products.length ? 'Tudo acima do estoque mínimo.' : 'Nenhum produto cadastrado ainda.'));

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
  const lowOnly = $('#filter-low').checked;
  return state.products.filter((p) => {
    if (cat && p.categoryId !== cat) return false;
    if (grp && p.groupId !== grp) return false;
    if (lowOnly && stockStatus(p) === 'ok') return false;
    if (!term) return true;
    return normalize(`${p.name} ${p.code} ${p.location} ${catName(p.categoryId)} ${groupName(p.groupId)}`).includes(term);
  });
}

function renderProducts() {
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
      actions.push(
        h('button', { type: 'button', class: 'btn btn-sm btn-in', onclick: () => openMovement(p, 'entrada') }, 'Entrada'),
        h('button', { type: 'button', class: 'btn btn-sm btn-out', onclick: () => openMovement(p, 'saida'), disabled: !p.quantity }, 'Saída'));
      if (state.level >= 3) {
        const menu = h('details', { class: 'more' },
          h('summary', { class: 'btn btn-sm btn-ghost', 'aria-label': `Mais ações para ${p.name}` }, 'Mais'),
          h('div', { class: 'more-menu', role: 'menu' },
            h('button', { type: 'button', role: 'menuitem', onclick: () => { menu.open = false; openProductForm(p); } }, 'Editar'),
            h('button', { type: 'button', role: 'menuitem', onclick: () => { menu.open = false; openMovement(p, 'ajuste'); } }, 'Contagem de estoque'),
            h('button', { type: 'button', role: 'menuitem', class: 'danger', onclick: () => { menu.open = false; deleteProduct(p); } }, 'Excluir')));
        actions.push(menu);
      } else {
        actions.push(h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => openProductForm(p) }, 'Editar'));
      }
    }
    const meta = [catName(p.categoryId), groupName(p.groupId), p.location].filter(Boolean).join(' · ');
    return h('tr', { class: `row-${stockStatus(p)}` },
      h('td', {}, h('strong', { class: 'cell-title' }, p.name), p.code ? h('span', { class: 'cell-sub' }, p.code) : null,
        meta ? h('span', { class: 'cell-sub show-sm' }, meta) : null),
      h('td', { class: 'hide-sm' }, catName(p.categoryId) || h('span', { class: 'muted' }, '—')),
      h('td', { class: 'hide-sm' }, groupName(p.groupId) || h('span', { class: 'muted' }, '—')),
      h('td', { class: 'hide-sm' }, p.location || h('span', { class: 'muted' }, '—')),
      h('td', { class: 'col-qty' }, tide(p)),
      h('td', { class: 'col-actions' }, h('div', { class: 'row-actions' }, actions)));
  }));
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
    notes: h('textarea', { maxlength: 500, rows: 2 }, p.notes || '')
  };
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

  const form = h('form', { class: 'stack-form', novalidate: true, onsubmit: (e) => saveMovement(e, p, type, qty, note, errorEl) },
    h('p', { class: 'move-product' }, h('strong', {}, p.name), p.code ? ` · ${p.code}` : ''),
    field(qtyLabel[type], qty),
    field(type === 'saida' ? 'Para onde / para quem' : 'Observação', note),
    preview,
    errorEl,
    h('div', { class: 'modal-actions' },
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: closeModal }, 'Cancelar'),
      h('button', { type: 'submit', class: `btn ${type === 'saida' ? 'btn-out-solid' : 'btn-primary'}` }, titles[type])));

  openModal({ title: titles[type], body: form });
}

async function saveMovement(event, p, type, qtyInput, noteInput, errorEl) {
  event.preventDefault();
  errorEl.textContent = '';
  const n = intOrNull(qtyInput.value);
  if (n === null || (type !== 'ajuste' && n === 0)) { errorEl.textContent = 'Digite uma quantidade válida.'; return; }
  const { F, db } = state.fb;

  await busy(event.submitter, async () => {
    try {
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
          note: noteInput.value.trim().slice(0, 200), by: state.user.uid, byName: myName(), at: F.serverTimestamp()
        });
        tx.update(ref, { quantity: after, lastMovementId: movRef.id, updatedAt: F.serverTimestamp(), updatedBy: state.user.uid });
      });
      closeModal();
      toast(type === 'entrada' ? 'Entrada registrada.' : type === 'saida' ? 'Saída registrada.' : 'Contagem registrada.', 'success');
    } catch (error) {
      errorEl.textContent = friendlyError(error);
    }
  });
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
  clear($('#movement-rows'), list.map((m) => h('tr', {},
    h('td', { class: 'nowrap', 'data-label': 'Quando' }, fmtDateTime(m.at)),
    h('td', { class: 'card-title' }, h('span', { class: 'card-title-text' }, m.productName), h('span', { class: 'show-cards' }, moveBadge(m))),
    h('td', { 'data-label': 'Tipo' }, h('span', { class: `type-tag ${m.type}` }, MOVE_LABEL[m.type] || m.type)),
    h('td', { class: 'num hide-cards', 'data-label': 'Qtd.' }, moveBadge(m)),
    h('td', { class: 'num nowrap muted', 'data-label': 'Estoque' }, h('span', {}, `${fmtNum(m.before)} → `, h('strong', {}, fmtNum(m.after)))),
    h('td', { 'data-label': 'Quem' }, m.byName),
    h('td', { class: 'muted', 'data-label': 'Observação' }, m.note || '—'))));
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

function renderUsers() {
  if (state.level < 4) return;
  const sorted = [...state.users].sort((a, b) => (a.role === 'pendente' ? -1 : 0) - (b.role === 'pendente' ? -1 : 0));
  if (!sorted.length) {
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

    return h('tr', { class: u.role === 'pendente' && u.active ? 'row-pending' : u.active ? '' : 'row-off' },
      h('td', { class: 'card-title' }, h('strong', { class: 'cell-title' }, u.name, isMe ? ' (você)' : ''), h('span', { class: 'cell-sub' }, [u.username, u.email].filter(Boolean).join(' · '))),
      h('td', { 'data-label': 'Setor' }, sectorCell(u)),
      h('td', { 'data-label': 'Nível' }, roleSelect, u.role === 'pendente' && u.active ? h('span', { class: 'hint-inline' }, 'Escolha um nível para liberar') : null),
      h('td', { 'data-label': 'Situação' }, h('span', { class: 'status-group' }, h('span', { class: `status ${u.active ? 'on' : 'off'}` }, u.active ? 'Ativo' : 'Desativado'), ' ', statusBtn)),
      h('td', { class: 'nowrap muted', 'data-label': 'Desde' }, fmtDate(u.createdAt)));
  }));
}

function sectorCell(u) {
  const chip = (text) => (text === DEV_SECTOR ? h('span', { class: 'role-chip role-dev' }, text) : text);
  if (state.realLevel < 5 || state.viewAs) return u.sector ? chip(u.sector) : h('span', { class: 'muted' }, '—');
  const options = [...sectorOptions(), DEV_SECTOR];
  if (u.sector && !options.includes(u.sector)) options.unshift(u.sector);
  const select = selectEl({ 'aria-label': `Setor de ${u.name}`, class: u.sector === DEV_SECTOR ? 'sector-dev' : '' },
    [...(u.sector ? [] : [{ value: '', label: '—' }]), ...options.map((v) => ({ value: v, label: v }))], u.sector || '');
  select.addEventListener('change', () => {
    if (!select.value) return;
    changeUser(u, { sector: select.value }, `Setor de ${u.name}: ${u.sector || '—'} → ${select.value}`, null);
  });
  return select;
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

// Busca no servidor tudo o que aconteceu no dia escolhido (não só os 300 mais recentes) e acompanha ao vivo.
function setDay(key, iso) {
  const collectionName = key === 'audit' ? 'audit' : 'movements';
  const render = key === 'audit' ? renderAudit : renderMovements;
  const bar = $(`[data-date-filter="${key === 'audit' ? 'audit' : 'movement'}"]`);
  if (state.dayUnsub[key]) state.dayUnsub[key]();
  state.dayUnsub[key] = null;
  bar.querySelector('input[type=hidden]').value = iso || '';
  const btn = bar.querySelector('.date-btn');
  btn.querySelector('.date-btn-label').textContent = iso ? fmtDay(iso) : 'Escolher data';
  btn.classList.toggle('has-value', Boolean(iso));
  bar.querySelector('[data-clear]').classList.toggle('hidden', !iso);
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
    errorEl.textContent = 'Sua conta ainda não tem senha. Saia e entre de novo para criar uma.';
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
        ? 'A senha atual está errada.' : friendlyError(error);
    }
  });
}

// =====================================================================
//  Exportação
// =====================================================================
function exportProducts() {
  const rows = [['Produto', 'Código', 'Grupo', 'Setor', 'Local', 'Quantidade', 'Unidade', 'Mínimo', 'Situação', 'Observações']];
  for (const p of filteredProducts()) {
    const status = stockStatus(p);
    rows.push([p.name, p.code, catName(p.categoryId), groupName(p.groupId), p.location, p.quantity, p.unit || 'un', p.minQuantity,
      status === 'out' ? 'Zerado' : status === 'low' ? 'No mínimo' : 'Ok', p.notes]);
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
  if (first && document.body.dataset.view === 'auth') first.focus();
}

function bindStaticUi() {
  document.title = `Inventário · ${ORG_NAME}`;
  $('#form-login').addEventListener('submit', onLogin);
  $('#form-register').addEventListener('submit', onRegister);
  $('#form-forgot').addEventListener('submit', onForgot);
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
  for (const btn of $$('[data-signout]')) btn.addEventListener('click', () => signOutNow());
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
  // Bolinha no "Menu" da barra de baixo quando há pessoas aguardando ou erros novos
  const syncMenuBadge = () => {
    const any = ['#pending-badge', '#dev-badge'].some((id) => { const el = $(id); return el && !el.classList.contains('hidden') && !el.closest('.nav-item')?.classList.contains('hidden'); });
    $('#tab-menu-badge').classList.toggle('hidden', !any);
  };
  const badgeWatch = new MutationObserver(syncMenuBadge);
  for (const id of ['#pending-badge', '#dev-badge']) badgeWatch.observe($(id), { attributes: true, attributeFilter: ['class'] });
  for (const id of ['#pending-badge', '#dev-badge']) badgeWatch.observe($(id).closest('.nav-item'), { attributes: true, attributeFilter: ['class'] });
  if (isMobileDevice()) $('#login-remember-label').textContent = 'Manter conectado neste aparelho';
  watchKeyboard();
  // Tema: Auto (segue o aparelho), Claro ou Escuro — fica guardado neste aparelho
  const syncThemeButtons = () => {
    const current = window.inventarioTema?.get() || 'auto';
    for (const btn of $$('[data-theme-option]')) btn.setAttribute('aria-checked', String(btn.dataset.themeOption === current));
  };
  for (const btn of $$('[data-theme-option]')) {
    btn.addEventListener('click', () => { window.inventarioTema?.set(btn.dataset.themeOption); syncThemeButtons(); });
  }
  syncThemeButtons();
  window.addEventListener('hashchange', () => {
    const target = location.hash.slice(1);
    if (document.body.dataset.view === 'app' && target && target !== state.section) showSection(target);
  });
  const initial = location.hash.slice(1);
  if (initial) state.section = initial === 'auditoria' ? 'historico' : initial;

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
  $('#filter-low').addEventListener('change', renderProducts);
  $('#movement-search').addEventListener('input', debounce(renderMovements, 120));
  $('#filter-movement-type').addEventListener('change', renderMovements);
  $('#export-products').addEventListener('click', exportProducts);
  $('#export-movements').addEventListener('click', exportMovements);
  $('#export-audit').addEventListener('click', exportAudit);
  $('#audit-search').addEventListener('input', debounce(renderAudit, 120));
  bindDateFilter('movement', 'movements');
  bindDateFilter('audit', 'audit');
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
