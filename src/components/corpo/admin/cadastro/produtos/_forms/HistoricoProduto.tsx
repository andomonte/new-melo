/**
 * Aba "Histórico" do cadastro de produto: quem cadastrou, quando, e cada alteração (de → para).
 * Grava sozinho pelo gatilho de dbprod (migration 161); aqui só consulta.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';

interface Linha {
  id: string;
  acao: string;
  quando: string;
  usuario: string;
  nome: string | null;
  origem: string | null;
  campos: Record<string, any> | null;
}

const ACAO: Record<string, { rotulo: string; cor: string }> = {
  CRIACAO: { rotulo: 'Cadastro', cor: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200' },
  ALTERACAO: { rotulo: 'Alteração', cor: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200' },
  INATIVACAO: { rotulo: 'Inativação', cor: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200' },
  REATIVACAO: { rotulo: 'Reativação', cor: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200' },
  EXCLUSAO: { rotulo: 'Exclusão', cor: 'bg-gray-200 text-gray-800 dark:bg-zinc-700 dark:text-gray-100' },
};

const CAMPO: Record<string, string> = {
  descr: 'Descrição', ref: 'Referência', codmarca: 'Marca', codgpf: 'Grupo de função', codgpp: 'Grupo de produto',
  codgpe: 'Grupo de equivalência', prcompra: 'Preço de compra', prvenda: 'Preço de venda', primp: 'Preço de importação',
  prfabr: 'Preço de fábrica', prcomprasemst: 'Compra sem ST', prcompraf: 'Preço de compra (filial)',
  pesoliq: 'Peso líquido', qtembal: 'Qtd. na embalagem', local: 'Local', local2: 'Local 2', obs: 'Observação',
  unimed: 'Unidade', clasfiscal: 'NCM', cest: 'CEST', strib: 'Situação tributária', trib: 'Tributação', codbar: 'Código de barras',
  ipi: 'IPI', isentoipi: 'Isento de IPI', pis: 'PIS', cofins: 'COFINS', isentopiscofins: 'Isento de PIS/COFINS',
  percsubst: '% substituição', naotemst: 'Não tem ST', curva: 'Curva', qtestmin: 'Estoque mínimo', qtestmax: 'Estoque máximo',
  inf: 'Informativo', multiplo: 'Múltiplo de venda', multiplocompra: 'Múltiplo de compra', reforiginal: 'Referência original',
  aplic_extendida: 'Aplicação', margem: 'Margem', margempromo: 'Margem promoção', margem_min_venda: 'Margem mínima',
  margem_med_venda: 'Margem média', margem_ide_venda: 'Margem ideal', compradireta: 'Compra direta', excluido: 'Excluído',
  tipo: 'Tipo', nfci: 'FCI', ii: 'Imposto de importação', descr_importacao: 'Descrição de importação', sem_gtin: 'Sem GTIN',
  consumo_interno: 'Consumo interno', dolar: 'Dólar', tabelado: 'Tabelado', codrelacionado: 'Relacionado', codunico: 'Código único',
  dtprcompra: 'Data preço de compra', dtprvenda: 'Data preço de venda', dtprfabr: 'Data preço de fábrica', dtprimp: 'Data preço de importação',
};

const valor = (v: any) => (v === null || v === undefined || v === '' ? '—' : String(v));

export default function HistoricoProduto({ codprod }: { codprod?: string }) {
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');

  const carregar = useCallback(async () => {
    if (!codprod) return;
    setCarregando(true);
    setErro('');
    try {
      const r = await fetch(`/api/produtos/historico?codprod=${encodeURIComponent(codprod)}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d?.error || 'Erro ao ler o histórico.');
      setLinhas(d.linhas || []);
      if (d.aviso) setErro(d.aviso);
    } catch (e: any) {
      setErro(e?.message || 'Erro ao ler o histórico.');
    } finally {
      setCarregando(false);
    }
  }, [codprod]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  if (!codprod) return <p className="p-4 text-sm text-gray-500">Salve o produto para ver o histórico.</p>;

  return (
    <div className="p-2 space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm text-gray-600 dark:text-gray-300">
          Quem cadastrou e cada alteração do cadastro. Estoque, custo médio e datas de compra/venda não entram.
        </p>
        <button
          type="button"
          onClick={carregar}
          className="flex items-center gap-1 px-3 py-1.5 text-sm rounded border border-gray-300 dark:border-zinc-600 hover:bg-gray-100 dark:hover:bg-zinc-700"
        >
          {carregando ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Atualizar
        </button>
      </div>

      {erro && <p className="text-sm text-red-600">{erro}</p>}
      {!carregando && !erro && linhas.length === 0 && (
        <p className="text-sm text-gray-500">
          Nenhum registro. O histórico começou em 30/12/2026; produtos anteriores só mostram o que mudou depois disso.
        </p>
      )}

      <div className="space-y-2">
        {linhas.map((l) => {
          const a = ACAO[l.acao] || { rotulo: l.acao, cor: 'bg-gray-100 text-gray-800' };
          const campos = Object.entries(l.campos || {});
          return (
            <div key={l.id} className="rounded border border-gray-200 dark:border-zinc-700 p-3">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className={`px-2 py-0.5 rounded text-xs font-semibold ${a.cor}`}>{a.rotulo}</span>
                <span className="font-medium">{l.quando}</span>
                <span className="text-gray-600 dark:text-gray-300">
                  por {l.nome ? `${l.nome} (${l.usuario})` : l.usuario}
                </span>
                {l.origem && <span className="text-xs text-gray-500">— {l.origem}</span>}
              </div>
              {campos.length > 0 && (
                <table className="mt-2 w-full text-xs">
                  <tbody>
                    {campos.map(([k, v]) => {
                      const temDePara = v && typeof v === 'object' && ('de' in v || 'para' in v);
                      return (
                        <tr key={k} className="border-t border-gray-100 dark:border-zinc-800">
                          <td className="py-1 pr-3 w-48 text-gray-500">{CAMPO[k] || k}</td>
                          {temDePara ? (
                            <td className="py-1">
                              <span className="line-through text-gray-400">{valor(v.de)}</span>
                              <span className="mx-2">→</span>
                              <span className="font-medium">{valor(v.para)}</span>
                            </td>
                          ) : (
                            <td className="py-1 font-medium">{valor(v)}</td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
