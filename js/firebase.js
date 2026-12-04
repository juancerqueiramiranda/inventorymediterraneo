// Inicialização única do Firebase (SDK oficial via CDN do Google).
// O projeto não tem etapa de build (é HTML + JS puro publicado no GitHub Pages),
// por isso a configuração fica em js/config.js em vez de variáveis de ambiente.
// Esses valores são públicos por natureza; a proteção dos dados está em firestore.rules.

import { firebaseConfig } from './config.js';

export const SDK_VERSION = '13.4.0';
const SDK = `https://www.gstatic.com/firebasejs/${SDK_VERSION}/`;

export const isConfigured = Boolean(firebaseConfig.apiKey) && !firebaseConfig.apiKey.startsWith('COLE_AQUI');

let ready = null;

export function initFirebase() {
  if (!ready) ready = load();
  return ready;
}

async function load() {
  const [P, A, F] = await Promise.all([
    import(`${SDK}firebase-app.js`),
    import(`${SDK}firebase-auth.js`),
    import(`${SDK}firebase-firestore.js`)
  ]);
  const app = P.getApps().length ? P.getApp() : P.initializeApp(firebaseConfig);
  const auth = A.initializeAuth(app, {
    persistence: [A.browserLocalPersistence, A.browserSessionPersistence],
    popupRedirectResolver: A.browserPopupRedirectResolver // necessário para o login com Google
  });
  auth.languageCode = 'pt-BR';
  const db = F.getFirestore(app);
  return { app, auth, db, A, F };
}
