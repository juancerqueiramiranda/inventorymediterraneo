// Página aberta no navegador pelo programa de Windows.
// O Google não deixa fazer login dentro de programas, então o login acontece aqui
// e o resultado volta para o programa por um endereço local (127.0.0.1) que só ele escuta.
// O "state" é um código aleatório criado pelo programa: sem ele, o programa recusa a resposta.

import { firebaseConfig } from './config.js';

const SDK = 'https://www.gstatic.com/firebasejs/13.4.0/';
const params = new URLSearchParams(location.search);
const port = params.get('port') || '';
const state = params.get('state') || '';
const valid = /^\d{4,5}$/.test(port) && Number(port) > 1023 && Number(port) < 65536 && /^[a-f0-9]{32,64}$/.test(state);

const $ = (id) => document.getElementById(id);
const startBtn = $('dl-start');
const cancelBtn = $('dl-cancel');
const status = $('dl-status');

function setStatus(text, tone = '') {
  status.textContent = text;
  status.className = `verify-status ${tone}`;
}

function backToProgram(query) {
  // Substitui a página atual: a resposta não fica no botão "voltar" do navegador.
  location.replace(`http://127.0.0.1:${port}/callback?state=${state}&${query}`);
}

if (!valid) {
  $('dl-title').textContent = 'Link de login inválido';
  $('dl-text').textContent = 'Esta página só funciona quando aberta pelo programa Inventário Mediterrâneo. Volte ao programa e clique em "Entrar com Google" de novo.';
  startBtn.remove();
  cancelBtn.remove();
} else {
  let auth = null;
  let A = null;

  // Carrega o Firebase antes do clique: o navegador só permite abrir a janela do Google logo após o clique.
  Promise.all([import(`${SDK}firebase-app.js`), import(`${SDK}firebase-auth.js`)])
    .then(([P, authMod]) => {
      A = authMod;
      const app = P.initializeApp(firebaseConfig, 'login-do-programa');
      // Sessão só na memória: o navegador não fica logado depois.
      auth = A.initializeAuth(app, { persistence: A.inMemoryPersistence, popupRedirectResolver: A.browserPopupRedirectResolver });
      auth.languageCode = 'pt-BR';
      startBtn.disabled = false;
    })
    .catch(() => setStatus('Não foi possível carregar o login. Verifique a internet e recarregue a página.', 'bad'));

  startBtn.addEventListener('click', async () => {
    if (!auth) return;
    startBtn.disabled = true;
    setStatus('Aguardando a janela do Google…');
    try {
      const provider = new A.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const result = await A.signInWithPopup(auth, provider);
      const credential = A.GoogleAuthProvider.credentialFromResult(result);
      if (!credential?.idToken) throw Object.assign(new Error('sem token'), { code: 'sem-token' });
      await A.signOut(auth);
      setStatus('Pronto! Voltando ao programa…', 'ok');
      backToProgram(`token=${encodeURIComponent(credential.idToken)}`);
    } catch (error) {
      startBtn.disabled = false;
      if (['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled'].includes(error.code)) {
        setStatus('Login cancelado. Clique em "Continuar com Google" para tentar de novo.');
      } else if (error.code === 'auth/popup-blocked') {
        setStatus('O navegador bloqueou a janela do Google. Permita pop-ups para este site e tente de novo.', 'bad');
      } else {
        console.warn('[inventário] login do programa:', error.code, error.message);
        setStatus('Não foi possível entrar com o Google agora. Tente de novo.', 'bad');
      }
    }
  });

  cancelBtn.addEventListener('click', () => backToProgram('error=cancelled'));
}
