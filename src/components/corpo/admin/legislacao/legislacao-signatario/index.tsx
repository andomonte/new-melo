import React from 'react';
import CrudSimplesPage, { CrudConfig } from '@/components/common/CrudSimplesPage';
import { opcoesLegislacao } from '../opcoesLegislacao';

const UFS = ['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI',
  'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO'];

/** Estados signatários de cada legislação de ICMS-ST (cad_legislacao_signatario). */
const config: CrudConfig = {
  titulo: 'Signatários da Legislação de ICMS-ST',
  screenKey: 'legislacao-signatario',
  chave: 'LES_ID',
  chaveAuto: true,
  endpoints: {
    list: '/api/legislacao/signatario',
    add: '/api/legislacao/signatario',
    update: '/api/legislacao/signatario',
    del: '/api/legislacao/signatario',
  },
  colunas: [
    { key: 'LES_ID', label: 'Código' },
    { key: 'LES_LEI_ID', label: 'Cód. Legislação' },
    { key: 'LEI_DESCRICAO', label: 'Legislação' },
    { key: 'LES_UF', label: 'UF' },
    { key: 'LES_MVA_ST_ORIGINAL', label: 'MVA ST Original (%)', formato: 'decimal' },
  ],
  campos: [
    { key: 'LES_ID', label: 'Código', span: 1 },
    { key: 'LES_LEI_ID', label: 'Legislação', tipo: 'select', required: true, span: 1, carregarOpcoes: opcoesLegislacao },
    { key: 'LES_UF', label: 'UF', tipo: 'select', required: true, span: 1, opcoes: UFS.map((u) => ({ value: u, label: u })) },
    { key: 'LES_MVA_ST_ORIGINAL', label: 'MVA ST Original (%)', tipo: 'number', decimais: 2, required: true, span: 1 },
  ],
  searchPlaceholder: 'Pesquisar por UF ou código da legislação...',
};

export default function LegislacaoSignatarioPage() {
  return <CrudSimplesPage config={config} />;
}
