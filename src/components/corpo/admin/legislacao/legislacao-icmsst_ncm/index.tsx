import React from 'react';
import CrudSimplesPage, { CrudConfig } from '@/components/common/CrudSimplesPage';
import { opcoesLegislacao } from '../opcoesLegislacao';

/** NCMs abrangidos por cada legislação de ICMS-ST (cad_legislacao_icmsst_ncm). */
const config: CrudConfig = {
  titulo: 'NCMs da Legislação de ICMS-ST',
  screenKey: 'legislacao-icmsst-ncm',
  chave: 'LIN_ID',
  chaveAuto: true,
  endpoints: {
    list: '/api/legislacao/ncm',
    add: '/api/legislacao/ncm',
    update: '/api/legislacao/ncm',
    del: '/api/legislacao/ncm',
  },
  colunas: [
    { key: 'LIN_ID', label: 'Código' },
    { key: 'LIN_LEI_ID', label: 'Cód. Legislação' },
    { key: 'LEI_DESCRICAO', label: 'Legislação' },
    { key: 'LIN_NCM', label: 'NCM' },
    { key: 'LIN_CEST', label: 'CEST' },
    { key: 'LIN_STATUS', label: 'Situação' },
    { key: 'LIN_MVA_ST_ORIGINAL', label: 'MVA ST Original (%)', formato: 'decimal' },
  ],
  campos: [
    { key: 'LIN_ID', label: 'Código', span: 1 },
    { key: 'LIN_LEI_ID', label: 'Legislação', tipo: 'select', required: true, span: 1, carregarOpcoes: opcoesLegislacao },
    { key: 'LIN_NCM', label: 'NCM (ou início do NCM)', required: true, span: 1 },
    { key: 'LIN_CEST', label: 'CEST', span: 1 },
    {
      key: 'LIN_STATUS', label: 'Situação', tipo: 'select', required: true, span: 1,
      opcoes: [
        { value: 'REGRA', label: 'REGRA (entra no ST)' },
        { value: 'EXCECAO', label: 'EXCEÇÃO (fica fora do ST)' },
      ],
    },
    { key: 'LIN_MVA_ST_ORIGINAL', label: 'MVA ST Original (%)', tipo: 'number', decimais: 2, span: 1 },
  ],
  searchPlaceholder: 'Pesquisar por NCM, CEST, situação ou código da legislação...',
};

export default function LegislacaoNcmPage() {
  return <CrudSimplesPage config={config} />;
}
