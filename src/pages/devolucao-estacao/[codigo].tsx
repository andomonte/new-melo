// Link fixo por filial: /devolucao-estacao/<codigo_filial> (1 = MANAUS, 2 = RORAIMA, 3 = RONDONIA).
// A filial vem da URL e não aparece para escolha (ver FilialGate).
import React from 'react';
import { useRouter } from 'next/router';
import Tela from '../devolucao-estacao';

export default function DevolucaoEstacaoPorFilial() {
  const router = useRouter();
  if (!router.isReady) return null;
  return <Tela codigoFilial={Number(router.query.codigo)} />;
}
