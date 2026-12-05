// =====================================================================
//  CONFIGURAÇÃO DO SISTEMA
//  1) Crie o projeto no Firebase (passo a passo no README.md).
//  2) Cole abaixo os valores de "firebaseConfig" que o Firebase mostra.
//  Esses valores NÃO são senhas: o Firebase foi feito para eles ficarem
//  públicos. Quem protege os dados são as regras do arquivo firestore.rules.
// =====================================================================

export const firebaseConfig = {
  apiKey: 'AIzaSyDQlmkEwj3_EJJePi8hNuNgRjrYvdJfpig',
  authDomain: 'inventory-mediterraneo.firebaseapp.com',
  projectId: 'inventory-mediterraneo',
  storageBucket: 'inventory-mediterraneo.firebasestorage.app',
  messagingSenderId: '1054350655142',
  appId: '1:1054350655142:web:5191c0fe99398cd5763e67'
};

// E-mails que entram sempre como Administrador.
// ATENÇÃO: aqui só muda o que a tela mostra. Quem garante o acesso de verdade
// é a lista ADMIN_EMAILS dentro de firestore.rules — mantenha as duas iguais.
export const ADMIN_EMAILS = ['juancerqueiramiranda@gmail.com'];

// Nível Dev (ferramentas de desenvolvimento). Só estes e-mails.
// Quem garante de verdade é devEmails() em firestore.rules — mantenha as duas iguais.
export const DEV_EMAILS = ['juancerqueiramiranda@gmail.com'];

// Sair da conta sozinho depois de X minutos sem uso. 0 = desligado
// (cada pessoa usa o próprio computador). Para religar, coloque os minutos, ex.: 30.
export const IDLE_MINUTES = 0;

export const ORG_NAME = 'Colégio Mediterrâneo';
