// Envio por e-mail da Reposição de Estoque (o "[SAV] Produtos Faltando e Sobrando" no web).
// Agendamentos por filial (dias, horários, destinatários, arquivos) e histórico dos envios com os anexos.
// Alterar e testar: função RPPA. Regras no servidor: src/lib/compras/reposicao/envio.ts.
import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Download, Info, Loader2, Mail, Plus, Send, Trash2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useConfirmarSalvar } from '@/hooks/useConfirmarSalvar';
import { api, primario, secundario } from './comum';
import { ARQUIVOS, baixar } from './Arquivos';

type Agenda = {
  id: number; filial: string; nome: string; ativo: boolean; dias: number[]; horarios: string[];
  destinatarios: string[]; copia: string[]; arquivos: string[]; recalcular: boolean; assunto: string | null;
  frequencia: string;
  criado_em: string; alterado_em: string | null; alterado_por: string | null;
};
type Envio = {
  id: number; agenda: string | null; tipo: string; status: string; destinatarios: string[]; copia: string[];
  mensagem: string | null; usuario: string | null; previsto_para: string | null; instante_calculo: string | null;
  criado_em: string; finalizado_em: string | null;
  arquivos_gerados: { id: number; tipo: string; nome: string; linhas: number; tamanho: number }[];
};

const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const NOVA = {
  id: 0, nome: 'Produtos Faltando e Sobrando', ativo: false, dias: [0], horarios: ['19:00'], destinatarios: '', copia: '',
  arquivos: ['faltando', 'sobrando', 'perda'], recalcular: true, assunto: '', frequencia: 'SEMANAL',
};
const FREQ: Record<string, { nome: string; ajuda: string }> = {
  SEMANAL: { nome: 'Semanal', ajuda: 'Nos dias da semana escolhidos. Discrepância: os 7 dias até a véspera.' },
  QUINZENAL: { nome: 'Quinzenal', ajuda: 'Nos dias 1 e 16 do mês. Discrepância: a quinzena anterior.' },
  MENSAL: { nome: 'Mensal', ajuda: 'No dia 1 do mês. Discrepância: o mês anterior.' },
};
type Form = Omit<typeof NOVA, 'dias' | 'horarios' | 'arquivos'> & { dias: number[]; horarios: string[]; arquivos: string[]; horariosTexto?: string };

const COR_STATUS: Record<string, string> = {
  ENVIADO: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
  SIMULADO: 'bg-gray-100 text-gray-700 dark:bg-zinc-700 dark:text-gray-200',
  GERANDO: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200',
  ERRO: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
};
const entrada = 'mt-1 w-full rounded border border-gray-300 px-2 py-1 text-sm dark:border-zinc-600 dark:bg-zinc-800';
const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB` : `${Math.ceil(n / 1024)} KB`);

function paraForm(a: Agenda): Form {
  return {
    id: a.id, nome: a.nome, ativo: a.ativo, dias: a.dias.map(Number), horarios: a.horarios,
    horariosTexto: a.horarios.join(', '), destinatarios: a.destinatarios.join('\n'), copia: a.copia.join('\n'),
    arquivos: a.arquivos, recalcular: a.recalcular, assunto: a.assunto || '', frequencia: a.frequencia || 'SEMANAL',
  };
}

export default function EnvioEmail({ aberto, verTodos, onFechar }: { aberto: boolean; verTodos: boolean; onFechar: () => void }) {
  const [dados, setDados] = useState<{ agendas: Agenda[]; historico: Envio[]; ligado: boolean; podeAlterar: boolean } | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [emailTeste, setEmailTeste] = useState('');
  const [testando, setTestando] = useState(false);
  const { pedirConfirmacao, ConfirmacaoSalvarModal } = useConfirmarSalvar();

  const carregar = useCallback(async (manterId?: number) => {
    try {
      const d = await api<NonNullable<typeof dados>>('/api/compras/reposicao/agenda');
      setDados(d);
      const alvo = d.agendas.find((a) => a.id === manterId) || d.agendas[0];
      setForm((f) => (manterId === undefined && f ? f : alvo ? paraForm(alvo) : { ...NOVA, horariosTexto: '19:00' }));
    } catch (e: any) {
      toast.error(e.message);
    }
  }, []);

  useEffect(() => {
    if (aberto) {
      setForm(null);
      carregar(-1);
    }
  }, [aberto, carregar]);

  const pode = !!dados?.podeAlterar;
  const set = (m: Partial<Form>) => setForm((f) => (f ? { ...f, ...m } : f));
  const alternar = <T,>(lista: T[], v: T) => (lista.includes(v) ? lista.filter((x) => x !== v) : [...lista, v]);

  const corpo = () => ({
    ...form,
    horarios: String(form?.horariosTexto ?? form?.horarios.join(',') ?? '')
      .split(/[\s,;]+/)
      .map((h) => h.trim())
      .filter(Boolean)
      .map((h) => (/^\d:\d\d$/.test(h) ? `0${h}` : h)),
  });

  const salvar = async () => {
    if (!form) return;
    setSalvando(true);
    try {
      const r = await api<{ agenda: Agenda }>('/api/compras/reposicao/agenda', { method: 'POST', body: JSON.stringify(corpo()) });
      toast.success(r.agenda.ativo ? 'Agendamento gravado e ligado.' : 'Agendamento gravado (desligado).');
      await carregar(r.agenda.id);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSalvando(false);
    }
  };

  const excluir = () =>
    form?.id &&
    pedirConfirmacao(
      async () => {
        try {
          await api(`/api/compras/reposicao/agenda?id=${form.id}`, { method: 'DELETE' });
          toast.success('Agendamento excluído.');
          setForm(null);
          await carregar(-1);
        } catch (e: any) {
          toast.error(e.message);
        }
      },
      { title: 'Excluir agendamento', message: `Excluir o agendamento "${form.nome}"? O histórico dos envios continua.`, type: 'danger', confirmText: 'Sim, excluir', cancelText: 'Cancelar' },
    );

  const testar = () => {
    if (!form?.id) return toast.warning('Grave o agendamento antes de testar.');
    if (!emailTeste.trim()) return toast.warning('Informe o e-mail que vai receber o teste.');
    pedirConfirmacao(
      async () => {
        setTestando(true);
        try {
          await api('/api/compras/reposicao/agenda/teste', { method: 'POST', body: JSON.stringify({ agendaId: form.id, email: emailTeste.trim() }) });
          toast.success(`Teste enviado para ${emailTeste.trim()}.`);
        } catch (e: any) {
          toast.error(`Teste não enviado: ${e.message}`);
        } finally {
          setTestando(false);
          carregar(form.id);
        }
      },
      {
        title: 'Enviar teste',
        message: `Gerar os arquivos com a posição atual e enviar só para ${emailTeste.trim()}? Os destinatários do agendamento não recebem.`,
        type: 'warning', confirmText: 'Sim, enviar teste', cancelText: 'Cancelar',
      },
    );
  };

  const pegarAnexo = async (id: number, nome: string) => {
    try {
      await baixar(`/api/compras/reposicao/agenda/arquivo?id=${id}`, nome);
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  return (
    <Dialog open={aberto} onOpenChange={(o) => !o && onFechar()}>
      <DialogContent className="max-h-[92vh] max-w-6xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Mail className="h-5 w-5" /> Envio por e-mail
          </DialogTitle>
          <DialogDescription>
            O e-mail sai na frequência e nos horários escolhidos (hora de Manaus), com a reposição recalculada, os arquivos no formato do SAV e,
            se marcada, a planilha de discrepância do período.
          </DialogDescription>
        </DialogHeader>

        {dados && !dados.ligado && (
          <div className="flex items-start gap-2 rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            Neste ambiente o envio agendado está desligado: nos horários marcados os arquivos são gerados e ficam no histórico
            (status Simulado), mas nenhum e-mail sai. O envio de teste funciona e vai só para o endereço digitado.
          </div>
        )}

        {!dados || !form ? (
          <div className="flex items-center gap-2 p-6 text-sm text-gray-500">
            <Loader2 className="h-4 w-4 animate-spin" /> carregando…
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[220px_1fr]">
            {/* agendamentos */}
            <div className="space-y-1">
              <div className="text-xs font-semibold text-gray-500">Agendamentos</div>
              {dados.agendas.map((a) => (
                <button
                  key={a.id}
                  onClick={() => setForm(paraForm(a))}
                  className={`w-full rounded border px-2 py-1.5 text-left text-sm ${form.id === a.id ? 'border-blue-500 bg-blue-50 dark:bg-zinc-800' : 'border-gray-200 hover:bg-gray-50 dark:border-zinc-700 dark:hover:bg-zinc-800'}`}
                >
                  <div className="font-medium">{a.nome}</div>
                  <div className="text-xs text-gray-500">
                    {a.ativo ? <span className="text-green-700 dark:text-green-400">Ligado</span> : 'Desligado'} ·{' '}
                    {a.frequencia && a.frequencia !== 'SEMANAL'
                      ? FREQ[a.frequencia]?.nome
                      : a.dias.map((d) => DIAS[d]).join(', ')}{' '}
                    · {a.horarios.join(', ')}
                  </div>
                </button>
              ))}
              {!dados.agendas.length && <div className="text-xs text-gray-400">Nenhum agendamento ainda.</div>}
              {pode && (
                <button className={`${secundario} w-full justify-center`} onClick={() => setForm({ ...NOVA, horariosTexto: '19:00' })}>
                  <Plus className="h-4 w-4" /> Novo agendamento
                </button>
              )}
            </div>

            {/* formulário */}
            <fieldset disabled={!pode} className="space-y-3">
              {!pode && <div className="text-xs text-gray-500">Só consulta: alterar o envio pede a função de parâmetros da reposição (RPPA).</div>}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_auto]">
                <label className="text-sm">
                  <div className="font-medium">Nome</div>
                  <input className={entrada} value={form.nome} onChange={(e) => set({ nome: e.target.value })} maxLength={80} />
                </label>
                <label className="mt-6 inline-flex items-center gap-2 text-sm font-medium">
                  <input type="checkbox" checked={form.ativo} onChange={(e) => set({ ativo: e.target.checked })} />
                  Envio ligado
                </label>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <label className="text-sm">
                  <div className="font-medium">Frequência</div>
                  <select className={entrada} value={form.frequencia} onChange={(e) => set({ frequencia: e.target.value })}>
                    {Object.entries(FREQ).map(([k, f]) => (
                      <option key={k} value={k}>
                        {f.nome}
                      </option>
                    ))}
                  </select>
                  <div className="text-xs text-gray-500">{FREQ[form.frequencia]?.ajuda}</div>
                </label>
                <div className="text-sm">
                  <div className="font-medium">Dias da semana</div>
                  {form.frequencia === 'SEMANAL' ? (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {DIAS.map((d, i) => (
                        <button
                          type="button"
                          key={d}
                          onClick={() => set({ dias: alternar(form.dias, i).sort() })}
                          className={`rounded border px-2 py-1 text-xs ${form.dias.includes(i) ? 'border-blue-600 bg-blue-600 text-white' : 'border-gray-300 dark:border-zinc-600'}`}
                        >
                          {d}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="mt-2 text-xs text-gray-500">Não se aplica: {FREQ[form.frequencia]?.ajuda.split('.')[0].toLowerCase()}.</div>
                  )}
                </div>
                <label className="text-sm">
                  <div className="font-medium">Horários (hora de Manaus)</div>
                  <input
                    className={entrada}
                    value={form.horariosTexto ?? form.horarios.join(', ')}
                    onChange={(e) => set({ horariosTexto: e.target.value })}
                    placeholder="ex.: 07:00, 19:00"
                  />
                  <div className="text-xs text-gray-500">Até 6 horários, separados por vírgula.</div>
                </label>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <label className="text-sm">
                  <div className="font-medium">Para</div>
                  <textarea className={`${entrada} h-20`} value={form.destinatarios} onChange={(e) => set({ destinatarios: e.target.value })} placeholder="um e-mail por linha" />
                </label>
                <label className="text-sm">
                  <div className="font-medium">Cópia</div>
                  <textarea className={`${entrada} h-20`} value={form.copia} onChange={(e) => set({ copia: e.target.value })} placeholder="um e-mail por linha" />
                </label>
              </div>
              <div className="text-sm">
                <div className="font-medium">Arquivos do e-mail</div>
                <div className="mt-1 grid grid-cols-1 gap-1 sm:grid-cols-2">
                  {ARQUIVOS.map((a) => (
                    <label key={a.tipo} className="inline-flex items-start gap-2 text-sm">
                      <input type="checkbox" className="mt-1" checked={form.arquivos.includes(a.tipo)} onChange={() => set({ arquivos: alternar(form.arquivos, a.tipo) })} />
                      <span>
                        {a.nome} <span className="text-xs text-gray-500">({a.ajuda})</span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <label className="text-sm">
                  <div className="font-medium">Assunto</div>
                  <input className={entrada} value={form.assunto} onChange={(e) => set({ assunto: e.target.value })} placeholder="[Reposição] Produtos Faltando e Sobrando (MANAUS)" maxLength={200} />
                </label>
                <label className="mt-6 inline-flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={form.recalcular} onChange={(e) => set({ recalcular: e.target.checked })} />
                  Recalcular a reposição antes de enviar
                </label>
              </div>
              <div className="flex flex-wrap items-end justify-between gap-2 border-t border-gray-100 pt-3 dark:border-zinc-700">
                <div className="flex items-end gap-2">
                  <label className="text-sm">
                    <div className="font-medium">Enviar teste para</div>
                    <input className={`${entrada} w-64`} type="email" value={emailTeste} onChange={(e) => setEmailTeste(e.target.value)} placeholder="seu e-mail" />
                  </label>
                  <button type="button" className={secundario} onClick={testar} disabled={testando || !form.id}>
                    {testando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Enviar teste
                  </button>
                </div>
                <div className="flex gap-2">
                  {!!form.id && (
                    <button type="button" className={secundario} onClick={excluir}>
                      <Trash2 className="h-4 w-4" /> Excluir
                    </button>
                  )}
                  <button type="button" className={primario} onClick={salvar} disabled={salvando}>
                    {salvando && <Loader2 className="h-4 w-4 animate-spin" />} Gravar
                  </button>
                </div>
              </div>
              {form.id ? (
                <div className="text-xs text-gray-400">
                  Criado em {dados.agendas.find((a) => a.id === form.id)?.criado_em}
                  {dados.agendas.find((a) => a.id === form.id)?.alterado_em
                    ? ` · alterado em ${dados.agendas.find((a) => a.id === form.id)?.alterado_em} por ${dados.agendas.find((a) => a.id === form.id)?.alterado_por}`
                    : ''}
                  . Um horário que já passou quando o envio é ligado não dispara.
                </div>
              ) : null}
            </fieldset>
          </div>
        )}

        {/* histórico */}
        {dados && (
          <div className="mt-2">
            <div className="mb-1 text-xs font-semibold text-gray-500">Últimos envios</div>
            <div className="max-h-64 overflow-y-auto rounded border border-gray-200 dark:border-zinc-700">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-gray-50 text-left dark:bg-zinc-800">
                  <tr>
                    <th className="px-2 py-1">Quando</th>
                    <th className="px-2">Tipo</th>
                    <th className="px-2">Situação</th>
                    <th className="px-2">Para</th>
                    <th className="px-2">Cálculo</th>
                    <th className="px-2">Anexos</th>
                  </tr>
                </thead>
                <tbody>
                  {dados.historico.map((h) => (
                    <tr key={h.id} className="border-t border-gray-100 align-top dark:border-zinc-800">
                      <td className="whitespace-nowrap px-2 py-1">
                        {h.previsto_para || h.criado_em}
                        {h.agenda ? <div className="text-gray-400">{h.agenda}</div> : null}
                      </td>
                      <td className="px-2">{h.tipo === 'AGENDADO' ? 'Agendado' : h.tipo === 'TESTE' ? `Teste (${h.usuario})` : h.tipo}</td>
                      <td className="px-2">
                        <span className={`rounded px-1.5 py-0.5 ${COR_STATUS[h.status] || ''}`}>
                          {{ ENVIADO: 'Enviado', SIMULADO: 'Simulado', GERANDO: 'Gerando', ERRO: 'Erro' }[h.status] || h.status}
                        </span>
                        {h.mensagem && <div className="mt-0.5 max-w-xs text-gray-500">{h.mensagem}</div>}
                      </td>
                      <td className="max-w-[220px] px-2">{[...h.destinatarios, ...h.copia].join(', ') || '—'}</td>
                      <td className="whitespace-nowrap px-2">{h.instante_calculo || '—'}</td>
                      <td className="px-2">
                        {h.arquivos_gerados.map((a) =>
                          verTodos ? (
                            <button key={a.id} className="mr-2 inline-flex items-center gap-0.5 text-blue-600 hover:underline" onClick={() => pegarAnexo(a.id, a.nome)} title={`${kb(a.tamanho)}${a.linhas ? ` · ${a.linhas} produtos` : ''}`}>
                              <Download className="h-3 w-3" /> {a.nome}
                            </button>
                          ) : (
                            <span key={a.id} className="mr-2 text-gray-500">{a.nome}</span>
                          ),
                        )}
                      </td>
                    </tr>
                  ))}
                  {!dados.historico.length && (
                    <tr>
                      <td colSpan={6} className="px-2 py-3 text-center text-gray-400">
                        Nenhum envio ainda.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {ConfirmacaoSalvarModal}
      </DialogContent>
    </Dialog>
  );
}
