import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react';

/** Resposta de GET /api/vendas/solicitacao-credito?analise=ID (lib/vendas/analiseCreditoCliente.ts). */
export interface AnaliseCredito {
  cliente: { codcli: string; nome: string; nomefant: string | null; cpfcgc: string | null; claspgto: string | null; status: string | null; tipo: string | null; uf: string | null; datacad: string | null; obs: string | null } | null;
  motivo: {
    atraso: boolean; semSaldo: boolean; motivo: string; descricao: string;
    limite: number; debito: number; saldo: number; faltaSaldo: number;
    diasAtraso: number; atrasoPermitido: number; qtdVencidos: number; valorVencido: number; classe: string;
  };
  creditoAtual: { disponivel: number; limite: number; limite_usado: number; modo: string; datavencimento: string } | null;
  aberto: { qtd: number; total: number; qtdVencidos: number; vencido: number; qtdAVencer: number; aVencer: number; maiorAtraso: number; atrasoMedio: number };
  titulos: { cod_receb: string; documento: string; cod_conta: string | null; emissao: string | null; vencimento: string | null; valor: number; recebido: number; saldo: number; dias_atraso: number }[];
  comportamento: { meses: number; titulos: number; valor: number; emDia: number; pctEmDia: number | null; atrasoMedio: number | null; maiorAtraso: number | null }[];
  compras: {
    ultima: { codvenda: string; nf: string | null; data: string; total: number } | null;
    maior12m: { codvenda: string; nf: string | null; data: string; total: number } | null;
    maiorMes12m: { mes: string; total: number } | null;
    total12m: number; qtd12m: number;
  };
  ultimasCompras: { codvenda: string; nronf: string | null; data: string; total: number; status: string; forma: string | null }[];
  creditosAnteriores: { data: string; vencimento: string; limite: number; usado: number; status: string; modo: string }[];
}

const brl = (v: number | null | undefined) =>
  Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// datas vêm como 'YYYY-MM-DD' (texto): não passar por new Date (fuso).
const dataBR = (v: string | null | undefined) => (v ? v.slice(0, 10).split('-').reverse().join('/') : '-');

const STATUS_CREDITO: Record<string, string> = { A: 'Ativo', C: 'Cancelado', F: 'Usado todo', E: 'Expirado' };
const STATUS_VENDA: Record<string, string> = { F: 'Faturada', N: 'Não faturada', B: 'Bloqueada', C: 'Cancelada' };
const CLASSE: Record<string, string> = { A: 'A', B: 'Bloqueado', C: 'C', D: 'À vista (D)', V: 'À vista (V)', I: 'Inativo', Z: 'Cobrança judicial' };

function Card({ titulo, valor, destaque, sub }: { titulo: string; valor: React.ReactNode; destaque?: 'red' | 'green'; sub?: React.ReactNode }) {
  return (
    <div className="rounded-md bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800 p-2">
      <div className="text-[11px] text-gray-500">{titulo}</div>
      <div className={`font-bold text-sm ${destaque === 'red' ? 'text-red-600' : destaque === 'green' ? 'text-green-700' : ''}`}>{valor}</div>
      {sub ? <div className="text-[11px] text-gray-500">{sub}</div> : null}
    </div>
  );
}

type Aba = 'titulos' | 'compras' | 'comportamento' | 'creditos';

export function AnaliseCreditoPainel({ dados, carregando, erro, valorVenda }: {
  dados: AnaliseCredito | null; carregando: boolean; erro: string; valorVenda: number;
}) {
  const [aba, setAba] = useState<Aba>('titulos');

  if (carregando) {
    return <div className="flex items-center gap-2 text-sm text-gray-500 py-6 justify-center"><Loader2 size={16} className="animate-spin" /> Carregando a análise do cliente…</div>;
  }
  if (erro) return <div className="text-sm font-semibold text-red-600">{erro}</div>;
  if (!dados) return null;

  const m = dados.motivo;
  const c = dados.cliente;
  const bloqueado = m.atraso || m.semSaldo;
  const soma = <T,>(l: T[], f: (x: T) => number) => l.reduce((a, x) => a + Number(f(x) || 0), 0);
  const tit = dados.titulos;
  const titVenc = tit.filter((t) => t.dias_atraso > 0);
  const titAVencer = tit.filter((t) => t.dias_atraso <= 0);
  const pagos12 = dados.comportamento.find((p) => p.meses === 12) || dados.comportamento[dados.comportamento.length - 1];
  const compras = dados.ultimasCompras;
  const comprasValidas = compras.filter((v) => v.status !== 'C');
  const cred = dados.creditosAnteriores;

  return (
    <div className="flex flex-col gap-3 text-xs">
      {/* Motivo do bloqueio */}
      <div className={`flex items-start gap-2 p-2.5 rounded-md border ${bloqueado
        ? 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
        : 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800 text-green-800 dark:text-green-200'}`}>
        {bloqueado ? <AlertTriangle size={16} className="shrink-0 mt-0.5" /> : <CheckCircle2 size={16} className="shrink-0 mt-0.5" />}
        <div>
          <div className="font-bold text-sm">
            {m.atraso && m.semSaldo ? 'Bloqueio por ATRASO e por FALTA DE SALDO'
              : m.atraso ? 'Bloqueio por ATRASO (o saldo cobre a venda)'
              : m.semSaldo ? 'Bloqueio por FALTA DE SALDO (sem título vencido)'
              : 'Sem bloqueio hoje'}
          </div>
          <div>{m.descricao}</div>
        </div>
      </div>

      {/* Cadastro */}
      {c ? (
        <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-gray-700 dark:text-gray-300">
          <span><b>{c.codcli}</b> - {c.nome}{c.nomefant ? ` (${c.nomefant})` : ''}</span>
          {c.cpfcgc ? <span>CNPJ/CPF: {c.cpfcgc}</span> : null}
          <span>Classe: <b>{CLASSE[String(c.claspgto || '').trim()] || c.claspgto || '-'}</b></span>
          <span>Cliente desde: {dataBR(c.datacad)}</span>
          <span>Atraso permitido: {m.atrasoPermitido} dia(s)</span>
          {c.obs ? <span className="w-full italic">Obs.: {c.obs}</span> : null}
        </div>
      ) : null}

      {/* Números principais */}
      <div className="grid grid-cols-2 md:grid-cols-6 gap-2">
        <Card titulo="Limite" valor={brl(m.limite)} />
        <Card titulo="Débito" valor={brl(m.debito)} />
        <Card titulo="Saldo disponível" valor={brl(m.saldo)} destaque={m.saldo < valorVenda ? 'red' : 'green'} sub={`venda de ${brl(valorVenda)}`} />
        <Card titulo="Falta para fechar" valor={brl(m.faltaSaldo)} destaque={m.faltaSaldo > 0 ? 'red' : undefined} />
        <Card titulo="Vencido" valor={brl(dados.aberto.vencido)} destaque={dados.aberto.vencido > 0 ? 'red' : undefined}
          sub={`${dados.aberto.qtdVencidos} título(s) · maior atraso ${dados.aberto.maiorAtraso} d`} />
        <Card titulo="A vencer" valor={brl(dados.aberto.aVencer)} sub={`${dados.aberto.qtdAVencer} título(s)`} />
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        <Card titulo="Última compra" valor={dados.compras.ultima ? brl(dados.compras.ultima.total) : '-'}
          sub={dados.compras.ultima ? `${dataBR(dados.compras.ultima.data)} · venda ${dados.compras.ultima.codvenda}` : 'sem compras'} />
        <Card titulo="Maior compra (12 meses)" valor={dados.compras.maior12m ? brl(dados.compras.maior12m.total) : '-'}
          sub={dados.compras.maior12m ? dataBR(dados.compras.maior12m.data) : ''} />
        <Card titulo="Maior mês (12 meses)" valor={dados.compras.maiorMes12m ? brl(dados.compras.maiorMes12m.total) : '-'}
          sub={dados.compras.maiorMes12m?.mes || ''} />
        <Card titulo="Compras em 12 meses" valor={brl(dados.compras.total12m)} sub={`${dados.compras.qtd12m} venda(s)`} />
      </div>
      {dados.creditoAtual ? (
        <div className="p-2 rounded-md bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200">
          O cliente já tem crédito temporário válido: R$ {brl(dados.creditoAtual.disponivel)} disponível
          ({dados.creditoAtual.modo === 'DIFERENCA' ? 'só o que falta' : 'valor total'}) até {dataBR(dados.creditoAtual.datavencimento)}.
          Aprovar substitui este crédito.
        </div>
      ) : null}

      {/* Abas */}
      <div className="flex gap-1 border-b border-gray-200 dark:border-zinc-700">
        {([
          ['titulos', `Títulos em aberto (${dados.titulos.length})`],
          ['comportamento', 'Comportamento de pagamento'],
          ['compras', `Últimas compras (${dados.ultimasCompras.length})`],
          ['creditos', `Créditos anteriores (${dados.creditosAnteriores.length})`],
        ] as [Aba, string][]).map(([k, l]) => (
          <button key={k} onClick={() => setAba(k)}
            className={`px-3 py-1.5 font-semibold border-b-2 -mb-px ${aba === k ? 'border-[#347AB6] text-[#347AB6] dark:text-sky-300' : 'border-transparent text-gray-500 hover:text-gray-800 dark:hover:text-white'}`}>
            {l}
          </button>
        ))}
      </div>

      <div className="max-h-64 overflow-auto border border-gray-100 dark:border-zinc-800 rounded-md">
        {aba === 'titulos' ? (
          dados.titulos.length === 0 ? <div className="p-3 text-gray-500">Nenhum título em aberto.</div> : (
            <table className="w-full">
              <thead className="sticky top-0 bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-gray-300">
                <tr><th className="text-left p-1.5">Documento</th><th className="text-left p-1.5">Conta</th><th className="text-left p-1.5">Emissão</th><th className="text-left p-1.5">Vencimento</th><th className="text-right p-1.5">Valor</th><th className="text-right p-1.5">Recebido</th><th className="text-right p-1.5">Em aberto</th><th className="text-right p-1.5">Atraso</th></tr>
              </thead>
              <tbody>
                {dados.titulos.map((t) => (
                  <tr key={t.cod_receb} className={`border-t border-gray-100 dark:border-zinc-800 ${t.dias_atraso > 0 ? 'text-red-700 dark:text-red-300' : ''}`}>
                    <td className="p-1.5">{t.documento}</td><td className="p-1.5">{t.cod_conta || '-'}</td>
                    <td className="p-1.5">{dataBR(t.emissao)}</td><td className="p-1.5">{dataBR(t.vencimento)}</td>
                    <td className="p-1.5 text-right">{brl(t.valor)}</td><td className="p-1.5 text-right">{brl(t.recebido)}</td>
                    <td className="p-1.5 text-right font-semibold">{brl(t.saldo)}</td>
                    <td className="p-1.5 text-right">{t.dias_atraso > 0 ? `${t.dias_atraso} d` : 'a vencer'}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="sticky bottom-0 bg-gray-100 dark:bg-zinc-800 font-bold border-t-2 border-gray-300 dark:border-zinc-600">
                <tr className="text-red-700 dark:text-red-300">
                  <td className="p-1.5" colSpan={4}>Vencidos: {titVenc.length} título(s)</td>
                  <td className="p-1.5 text-right">{brl(soma(titVenc, (t) => t.valor))}</td>
                  <td className="p-1.5 text-right">{brl(soma(titVenc, (t) => t.recebido))}</td>
                  <td className="p-1.5 text-right">{brl(soma(titVenc, (t) => t.saldo))}</td>
                  <td className="p-1.5 text-right">{titVenc.length ? `${Math.max(...titVenc.map((t) => t.dias_atraso))} d` : '-'}</td>
                </tr>
                <tr>
                  <td className="p-1.5" colSpan={4}>A vencer: {titAVencer.length} título(s)</td>
                  <td className="p-1.5 text-right">{brl(soma(titAVencer, (t) => t.valor))}</td>
                  <td className="p-1.5 text-right">{brl(soma(titAVencer, (t) => t.recebido))}</td>
                  <td className="p-1.5 text-right">{brl(soma(titAVencer, (t) => t.saldo))}</td>
                  <td className="p-1.5" />
                </tr>
                <tr className="border-t border-gray-300 dark:border-zinc-600">
                  <td className="p-1.5" colSpan={4}>
                    Total em aberto: {dados.aberto.qtd} título(s)
                    {dados.aberto.qtd > tit.length ? <span className="font-normal text-gray-500"> (lista mostra {tit.length}; total geral R$ {brl(dados.aberto.total)})</span> : null}
                  </td>
                  <td className="p-1.5 text-right">{brl(soma(tit, (t) => t.valor))}</td>
                  <td className="p-1.5 text-right">{brl(soma(tit, (t) => t.recebido))}</td>
                  <td className="p-1.5 text-right">{brl(soma(tit, (t) => t.saldo))}</td>
                  <td className="p-1.5" />
                </tr>
              </tfoot>
            </table>
          )
        ) : null}

        {aba === 'comportamento' ? (
          <table className="w-full">
            <thead className="sticky top-0 bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-gray-300">
              <tr><th className="text-left p-1.5">Período (pagamentos)</th><th className="text-right p-1.5">Títulos pagos</th><th className="text-right p-1.5">Valor pago</th><th className="text-right p-1.5">Pagos em dia</th><th className="text-right p-1.5">Atraso médio</th><th className="text-right p-1.5">Maior atraso</th></tr>
            </thead>
            <tbody>
              {dados.comportamento.map((p) => (
                <tr key={p.meses} className="border-t border-gray-100 dark:border-zinc-800">
                  <td className="p-1.5">Últimos {p.meses} meses</td>
                  <td className="p-1.5 text-right">{p.titulos}</td>
                  <td className="p-1.5 text-right">{brl(p.valor)}</td>
                  <td className="p-1.5 text-right">{p.titulos ? `${p.emDia} (${p.pctEmDia}%)` : '-'}</td>
                  <td className="p-1.5 text-right">{p.titulos ? `${p.atrasoMedio ?? 0} d` : '-'}</td>
                  <td className="p-1.5 text-right">{p.titulos ? `${p.maiorAtraso ?? 0} d` : '-'}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="sticky bottom-0 bg-gray-100 dark:bg-zinc-800 font-bold border-t-2 border-gray-300 dark:border-zinc-600">
              <tr>
                <td className="p-1.5">Pagos (12 meses)</td>
                <td className="p-1.5 text-right">{pagos12?.titulos ?? 0}</td>
                <td className="p-1.5 text-right">{brl(pagos12?.valor)}</td>
                <td className="p-1.5 text-right">{pagos12?.titulos ? `${pagos12.emDia} em dia · ${pagos12.titulos - pagos12.emDia} com atraso` : '-'}</td>
                <td className="p-1.5" colSpan={2} />
              </tr>
              <tr className="text-red-700 dark:text-red-300">
                <td className="p-1.5">Em aberto hoje</td>
                <td className="p-1.5 text-right">{dados.aberto.qtd}</td>
                <td className="p-1.5 text-right">{brl(dados.aberto.total)}</td>
                <td className="p-1.5 text-right">{dados.aberto.qtdVencidos} vencido(s) {brl(dados.aberto.vencido)} · {dados.aberto.qtdAVencer} a vencer {brl(dados.aberto.aVencer)}</td>
                <td className="p-1.5 text-right">{dados.aberto.qtdVencidos ? `${dados.aberto.atrasoMedio} d` : '-'}</td>
                <td className="p-1.5 text-right">{dados.aberto.qtdVencidos ? `${dados.aberto.maiorAtraso} d` : '-'}</td>
              </tr>
            </tfoot>
          </table>
        ) : null}

        {aba === 'compras' ? (
          dados.ultimasCompras.length === 0 ? <div className="p-3 text-gray-500">Nenhuma compra registrada.</div> : (
            <table className="w-full">
              <thead className="sticky top-0 bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-gray-300">
                <tr><th className="text-left p-1.5">Data</th><th className="text-left p-1.5">Venda</th><th className="text-left p-1.5">NF</th><th className="text-left p-1.5">Pagamento</th><th className="text-left p-1.5">Situação</th><th className="text-right p-1.5">Total</th></tr>
              </thead>
              <tbody>
                {dados.ultimasCompras.map((v) => (
                  <tr key={v.codvenda} className="border-t border-gray-100 dark:border-zinc-800">
                    <td className="p-1.5">{dataBR(v.data)}</td><td className="p-1.5">{v.codvenda}</td><td className="p-1.5">{v.nronf || '-'}</td>
                    <td className="p-1.5">{v.forma || '-'}</td><td className="p-1.5">{STATUS_VENDA[v.status] || v.status}</td>
                    <td className="p-1.5 text-right">{brl(v.total)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="sticky bottom-0 bg-gray-100 dark:bg-zinc-800 font-bold border-t-2 border-gray-300 dark:border-zinc-600">
                <tr>
                  <td className="p-1.5" colSpan={5}>
                    Total: {compras.length} venda(s)
                    {comprasValidas.length !== compras.length ? <span className="font-normal text-gray-500"> ({compras.length - comprasValidas.length} cancelada(s) fora do total)</span> : null}
                    {comprasValidas.length ? <span className="font-normal text-gray-500"> · média {brl(soma(comprasValidas, (v) => v.total) / comprasValidas.length)}</span> : null}
                  </td>
                  <td className="p-1.5 text-right">{brl(soma(comprasValidas, (v) => v.total))}</td>
                </tr>
              </tfoot>
            </table>
          )
        ) : null}

        {aba === 'creditos' ? (
          dados.creditosAnteriores.length === 0 ? <div className="p-3 text-gray-500">Nenhum crédito temporário anterior.</div> : (
            <table className="w-full">
              <thead className="sticky top-0 bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-gray-300">
                <tr><th className="text-left p-1.5">Liberado em</th><th className="text-left p-1.5">Vencimento</th><th className="text-left p-1.5">Modelo</th><th className="text-right p-1.5">Limite</th><th className="text-right p-1.5">Usado</th><th className="text-left p-1.5">Situação</th></tr>
              </thead>
              <tbody>
                {dados.creditosAnteriores.map((cr, i) => (
                  <tr key={i} className="border-t border-gray-100 dark:border-zinc-800">
                    <td className="p-1.5">{dataBR(cr.data)}</td><td className="p-1.5">{dataBR(cr.vencimento)}</td>
                    <td className="p-1.5">{cr.modo === 'DIFERENCA' ? 'Só o que falta' : 'Valor total'}</td>
                    <td className="p-1.5 text-right">{brl(cr.limite)}</td><td className="p-1.5 text-right">{brl(cr.usado)}</td>
                    <td className="p-1.5">{STATUS_CREDITO[cr.status] || cr.status}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="sticky bottom-0 bg-gray-100 dark:bg-zinc-800 font-bold border-t-2 border-gray-300 dark:border-zinc-600">
                <tr>
                  <td className="p-1.5" colSpan={3}>Total: {cred.length} crédito(s)</td>
                  <td className="p-1.5 text-right">{brl(soma(cred, (x) => x.limite))}</td>
                  <td className="p-1.5 text-right">{brl(soma(cred, (x) => x.usado))}</td>
                  <td className="p-1.5" />
                </tr>
              </tfoot>
            </table>
          )
        ) : null}
      </div>
    </div>
  );
}
