// Configuração do projeto Firebase usado pelas contas (opcional).
// Estes valores são públicos por natureza (vão para o navegador); a segurança vem das
// regras do Firestore, que só deixam cada pessoa ler e escrever os próprios dados.
// Deixe `null` para desativar as contas.
import type { FirebaseOptions } from "firebase/app";

export const firebaseConfig: FirebaseOptions | null = null;
