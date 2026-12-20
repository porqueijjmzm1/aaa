// Configuração do projeto Firebase usado pelas contas (opcional).
// Estes valores são públicos por natureza (vão para o navegador); a segurança vem das
// regras do Firestore (firestore.rules), que só deixam cada pessoa ler e escrever os próprios dados.
// Deixe `null` para desativar as contas.
import type { FirebaseOptions } from "firebase/app";

export const firebaseConfig: FirebaseOptions | null = {
  apiKey: "AIzaSyAmCIY6PaKB7agf2paFxtRHAP038V6Ah4U",
  authDomain: "chess-8d81d.firebaseapp.com",
  projectId: "chess-8d81d",
  storageBucket: "chess-8d81d.firebasestorage.app",
  messagingSenderId: "523444303455",
  appId: "1:523444303455:web:f5088374ee4a3f3ef70dea",
};
