/**
 * Bloco de cobrança das Notas de Serviço (títulos a receber, dbreceb tipo 'S'): banco, forma,
 * prazos e o vencimento de cada parcela. Os vencimentos partem de HOJE + prazo (padrão 30 dias)
 * e o usuário pode trocar a data de qualquer parcela; o servidor grava as datas escolhidas.
 * Usado no lançamento, no detalhe da nota (Gerar títulos) e na importação do portal (ADN).
 */
import React, { useEffect, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { dividirParcelas } from '@/lib/nfse/calculoNota';

const API = '/api/nfse';
const moeda = (v: any) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v || 0));
export const hojeISO = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Manaus' });
const somarDias = (iso: string, dias: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + dias)).toISOString().slice(0, 10);
};
/** Mesmas letras do servidor (gerarTitulosNfs): sem K. */
const LETRAS = 'ABCDEFGHIJLMNOP';
const lerPrazos = (s: string) => String(s || '').split(/[^0-9]+/).filter(Boolean).map(Number).slice(0, 15);
const vencimentosDe = (prazos: string) => lerPrazos(prazos).map((p) => somarDias(hojeISO(), p));

export const FORMAS_MELO = [
  { v: 'CARTEIRA', l: 'Carteira' }, { v: 'RECIBO', l: 'Recibo' },
  { v: 'CARTAO', l: 'Cartão' }, { v: 'PROMISSORIA', l: 'Promissória' },
];

export interface Cobranca { banco: string; forma: string; prazos: string; vencimentos: string[] }

/** Padrão: MELO / Carteira, uma parcela vencendo em hoje + 30 dias. */
export const novaCobranca = (): Cobranca => ({ banco: '5', forma: 'CARTEIRA', prazos: '30', vencimentos: vencimentosDe('30') });

/** Corpo enviado à API (OpcoesCobranca). */
export const corpoCobranca = (c: Cobranca) => ({
  banco: c.banco,
  forma: c.banco === '5' ? c.forma : null,
  prazos: lerPrazos(c.prazos),
  vencimentos: c.vencimentos,
});

/** Mensagem de erro dos vencimentos, ou null se estiverem ok. */
export const erroCobranca = (c: Cobranca) => {
  if (!c.vencimentos.length) return 'Informe ao menos um prazo.';
  if (c.vencimentos.some((v) => !/^\d{4}-\d{2}-\d{2}$/.test(v))) return 'Preencha o vencimento de todas as parcelas.';
  return null;
};

const select = 'block h-9 w-full rounded-md border border-gray-300 bg-white px-2 text-sm dark:border-zinc-600 dark:bg-zinc-800';

export default function CamposCobranca({ valor, cob, setCob, compacto }: {
  /** Valor líquido a dividir; sem ele (importação em lote) mostra só as datas. */
  valor?: number;
  cob: Cobranca;
  setCob: (c: Cobranca) => void;
  /** Tudo numa linha (modal do portal). */
  compacto?: boolean;
}) {
  const [bancos, setBancos] = useState<{ banco: string; nome: string }[]>([]);
  useEffect(() => {
    fetch(`${API}/bancos`).then((r) => r.json()).then((j) => setBancos(j.bancos || [])).catch(() => undefined);
  }, []);
  const valores = valor != null && cob.vencimentos.length ? dividirParcelas(valor, cob.vencimentos.length) : [];
  const setVenc = (i: number, v: string) => setCob({ ...cob, vencimentos: cob.vencimentos.map((x, k) => (k === i ? v : x)) });

  return (
    <div className={compacto ? 'flex flex-wrap items-end gap-3' : 'space-y-2'}>
      <div className={compacto ? 'contents' : 'grid grid-cols-1 gap-3 md:grid-cols-3'}>
        <div className={compacto ? 'w-48' : ''}>
          <Label>Banco de cobrança</Label>
          <select className={select} value={cob.banco} onChange={(e) => setCob({ ...cob, banco: e.target.value })}>
            {bancos.map((b) => <option key={b.banco} value={b.banco}>{b.nome}{b.banco === '5' ? ' (cobrança própria)' : ' (boleto)'}</option>)}
          </select>
        </div>
        {cob.banco === '5' && (
          <div className={compacto ? 'w-36' : ''}>
            <Label>Forma</Label>
            <select className={select} value={cob.forma} onChange={(e) => setCob({ ...cob, forma: e.target.value })}>
              {FORMAS_MELO.map((f) => <option key={f.v} value={f.v}>{f.l}</option>)}
            </select>
          </div>
        )}
        <div className={compacto ? 'w-40' : ''}>
          <Label>Prazos (dias, a partir de hoje)</Label>
          <Input value={cob.prazos} placeholder="Ex.: 30/60/90 (0 = à vista)"
            onChange={(e) => setCob({ ...cob, prazos: e.target.value, vencimentos: vencimentosDe(e.target.value) })} />
        </div>
      </div>
      {cob.vencimentos.length > 0 && (
        <div className="flex flex-wrap items-end gap-2">
          {cob.vencimentos.map((v, i) => (
            <div key={i}>
              <Label className="text-xs">
                Vencimento {cob.vencimentos.length > 1 ? LETRAS[i] : ''}
                {valores[i] != null && <span className="ml-1 font-normal text-gray-500">· {moeda(valores[i])}</span>}
              </Label>
              <Input type="date" className="h-9 w-40" value={v} onChange={(e) => setVenc(i, e.target.value)} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
