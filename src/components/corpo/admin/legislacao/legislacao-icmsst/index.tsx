import React from 'react';
import CrudSimplesPage, { CrudConfig } from '@/components/common/CrudSimplesPage';

/** Leis e protocolos de ICMS-ST (cad_legislacao_icmsst) — lidos pelo cálculo de imposto. */
const config: CrudConfig = {
  titulo: 'Legislação de ICMS-ST',
  screenKey: 'legislacao-icmsst',
  chave: 'LEI_ID',
  chaveAuto: true,
  endpoints: {
    list: '/api/legislacao/icmsst',
    add: '/api/legislacao/icmsst',
    update: '/api/legislacao/icmsst',
    del: '/api/legislacao/icmsst',
  },
  colunas: [
    { key: 'LEI_ID', label: 'Código' },
    { key: 'LEI_TIPO', label: 'Tipo' },
    { key: 'LEI_PROTOCOLO', label: 'Número' },
    { key: 'LEI_STATUS', label: 'Status' },
    { key: 'LEI_DATA_PUBLICACAO', label: 'Publicação', formato: 'data' },
    { key: 'LEI_DATA_VIGENCIA', label: 'Vigência', formato: 'data' },
    { key: 'LEI_MVA_AJUSTADA', label: 'Fórmula do MVA' },
    { key: 'LEI_DATA_CADASTRO', label: 'Cadastro', formato: 'data' },
  ],
  campos: [
    { key: 'LEI_ID', label: 'Código', span: 1 },
    {
      key: 'LEI_TIPO', label: 'Tipo', tipo: 'select', span: 1,
      opcoes: [
        { value: 'PROTOCOLO', label: 'PROTOCOLO' },
        { value: 'DECRETO', label: 'DECRETO' },
        { value: 'RESOLUCAO', label: 'RESOLUÇÃO' },
        { value: 'CONVENIO', label: 'CONVÊNIO' },
      ],
    },
    { key: 'LEI_PROTOCOLO', label: 'Número', required: true, span: 1 },
    {
      key: 'LEI_STATUS', label: 'Status', tipo: 'select', required: true, span: 1,
      opcoes: [
        { value: 'EM VIGOR', label: 'EM VIGOR' },
        { value: 'REVOGADO', label: 'REVOGADO' },
      ],
    },
    { key: 'LEI_DATA_PUBLICACAO', label: 'Publicação', tipo: 'date', required: true, span: 1 },
    { key: 'LEI_DATA_VIGENCIA', label: 'Vigência', tipo: 'date', required: true, span: 1 },
    {
      key: 'LEI_MVA_AJUSTADA', label: 'Fórmula do MVA', tipo: 'select', required: true, span: 2,
      opcoes: [
        { value: '((1 + :MVA_ST_ORIGINAL) * (1 - :ALQ_INTER) / (1 - :ALQ_INTRA)) - 1', label: 'MVA ajustado: ((1 + MVA) × (1 − alíq. inter) / (1 − alíq. intra)) − 1' },
        { value: '(:MVA_ST_ORIGINAL)', label: 'MVA original (sem ajuste)' },
      ],
    },
  ],
  searchPlaceholder: 'Pesquisar por número, tipo ou status...',
};

export default function LegislacaoIcmsstPage() {
  return <CrudSimplesPage config={config} />;
}
