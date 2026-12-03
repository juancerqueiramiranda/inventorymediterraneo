// =====================================================================
//  CONFIGURAÇÃO DO SISTEMA
//  1) Crie o projeto no Firebase (passo a passo no README.md).
//  2) Cole abaixo os valores de "firebaseConfig" que o Firebase mostra.
//  Esses valores NÃO são senhas: o Firebase foi feito para eles ficarem
//  públicos. Quem protege os dados são as regras do arquivo firestore.rules.
// =====================================================================

export const firebaseConfig = {
  apiKey: 'COLE_AQUI_A_API_KEY',
  authDomain: 'SEU-PROJETO.firebaseapp.com',
  projectId: 'SEU-PROJETO',
  storageBucket: 'SEU-PROJETO.appspot.com',
  messagingSenderId: '000000000000',
  appId: '1:000000000000:web:0000000000000000'
};

// E-mails que entram sempre como Administrador.
// ATENÇÃO: aqui só muda o que a tela mostra. Quem garante o acesso de verdade
// é a lista ADMIN_EMAILS dentro de firestore.rules — mantenha as duas iguais.
export const ADMIN_EMAILS = ['juancerqueiramiranda@gmail.com'];

// Sai da conta sozinho depois deste tempo sem uso (computador compartilhado).
export const IDLE_MINUTES = 30;

export const ORG_NAME = 'Colégio Mediterrâneo';
