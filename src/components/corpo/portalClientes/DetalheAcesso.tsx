// Portal Clientes › Acessos e Convites — conferência, permissões, decisão e usuários de um cliente.
import React, { useCallback, useEffect, useState } from 'react';
import { mostrarAlerta } from '@/components/common/AlertaCentralGlobal';
import { useConfirmarSalvar } from '@/hooks/useConfirmarSalvar';
import { usePode } from '@/hooks/usePode';
import { BOTAO, BOTAO_CLARO, BOTAO_PERIGO, CAMPO, CARTAO, chamar, MUDO, ROTULO, Tag, type Cor } from './comum';
import { API, falhou, PERFIS, SelPerfil } from './Convidar';

type Nivel = 'ok' | 'aviso' | 'erro';
interface Config { pedidoMinimo: number; boleto: boolean; pix: boolean; horarioComercial: boolean }
interface Usuario { id: number; nome: string; email: string; perfil: string; situacao: string; ultimo: string | null; travado: boolean }
interface Detalhe {
  codcli: string; documento: string; nome: string; telefone: string; email: string; perfil: string; situacao: string; motivo: string | null;
  empresa: string; documentoTexto: string; vendedor: string | null; config: Config; usuarios: Usuario[];
  checks: { titulo: string; texto: string; nivel: Nivel }[];
  auditoria: { quando: string; evento: string; detalhe: string | null; autor: string | null }[];
}

export const SITUACAO: Record<string, { nome: string; cor: Cor }> = {
  AGUARDANDO: { nome: 'Aguardando', cor: 'ambar' },
  CONVITE: { nome: 'Convite', cor: 'azul' },
  APROVADO: { nome: 'Aprovado', cor: 'verde' },
  BLOQUEADO: { nome: 'Bloqueado', cor: 'vermelho' },
  RECUSADO: { nome: 'Recusado', cor: 'cinza' },
};
export const TagSituacao = ({ s }: { s: string }) => <Tag cor={SITUACAO[s]?.cor ?? 'cinza'}>{SITUACAO[s]?.nome ?? s}</Tag>;

const EVENTOS: Record<string, string> = {
  PERMISSOES: 'Permissões alteradas',
  PEDIU_INFORMACOES: 'Pediu mais informações',
  VERIFICACAO_REINICIADA: 'Verificação reiniciada',
  REIMPRESSAO: 'Pré-pedido reimpresso',
};
const nomeEvento = (e: string) => EVENTOS[e] ?? e.charAt(0) + e.slice(1).toLowerCase().replace(/_/g, ' ');
const MARCA: Record<Nivel, [string, string]> = {
  ok: ['✓', 'text-green-700 dark:text-green-400'],
  aviso: ['!', 'text-amber-700 dark:text-amber-400'],
  erro: ['×', 'text-red-700 dark:text-red-400'],
};
const OPCOES = [
  ['boleto', 'Pode comprar no boleto, com os prazos da tabela da Melo'],
  ['pix', 'Pode pagar com PIX'],
  ['horarioComercial', 'Só enviar pedidos em horário comercial'],
] as const;

export default function DetalheAcesso({ id, mudou }: { id: number; mudou: () => void }) {
  const podeAprovar = usePode('/portal-clientes/acessos')('aprovar');
  const [d, setD] = useState<Detalhe | null>(null);
  const [cfg, setCfg] = useState<Config & { perfil: string }>({ pedidoMinimo: 30, boleto: true, pix: true, horarioComercial: false, perfil: 'COMPLETO' });
  const [receita, setReceita] = useState<{ nivel: Nivel; texto: string } | null>(null);
  const [motivo, setMotivo] = useState<{ acao: 'informacoes' | 'recusar'; texto: string } | null>(null);
  const [indo, setIndo] = useState(false);
  const { pedirConfirmacao, ConfirmacaoSalvarModal } = useConfirmarSalvar();

  const carregar = useCallback(async () => {
    try {
      const x = await chamar<Detalhe>(`${API}?id=${id}`);
      setD(x);
      setCfg({ ...x.config, perfil: x.perfil });
    } catch (e) {
      falhou(e);
    }
  }, [id]);
  useEffect(() => {
    carregar();
  }, [carregar]);

  // a situação na Receita só interessa antes de liberar
  const cnpj = d?.situacao === 'AGUARDANDO' && /^\d{14}$/.test(d.documento) ? d.documento : '';
  useEffect(() => {
    if (!cnpj) return;
    let vivo = true;
    chamar(`/api/cnpj/${cnpj}`)
      .then((r) => {
        if (!vivo) return;
        const sit = String(r.descricao_situacao_cadastral || '').toUpperCase();
        if (sit === 'ATIVA') setReceita({ nivel: 'ok', texto: `Ativa: ${r.razao_social}` });
        else if (sit) setReceita({ nivel: 'erro', texto: `Situação ${sit}: ${r.razao_social}` });
        else setReceita({ nivel: 'aviso', texto: 'A Receita não informou a situação.' });
      })
      .catch(() => vivo && setReceita({ nivel: 'aviso', texto: 'Não foi possível consultar agora.' }));
    return () => {
      vivo = false;
    };
  }, [cnpj]);

  if (!d) return <p className={`${CARTAO} p-8 text-center text-sm ${MUDO}`}>Carregando…</p>;

  const decidir = async (corpo: Record<string, unknown>, ok: string) => {
    setIndo(true);
    try {
      const r = await chamar<{ emailEnviado?: boolean }>(API, 'PUT', { id, ...corpo });
      mostrarAlerta({ titulo: 'Pronto', mensagem: r.emailEnviado === false ? `${ok} O e-mail de aviso não saiu: avise o cliente por outro meio.` : ok });
      setMotivo(null);
      await carregar();
      mudou();
    } catch (e) {
      falhou(e);
    }
    setIndo(false);
  };

  const confirmarUsuario = (u: Usuario, acao: 'bloquear' | 'desbloquear' | 'reiniciar') => {
    const [title, message, confirmText, ok] = {
      bloquear: ['Bloquear acesso', `${u.nome} sai do portal agora e só volta a entrar se você desbloquear.`, 'Bloquear', 'Acesso bloqueado.'],
      desbloquear: ['Desbloquear acesso', `${u.nome} volta a entrar com a mesma senha.`, 'Desbloquear', 'Acesso desbloqueado.'],
      reiniciar: ['Reiniciar verificação', `${u.nome} sai de todos os computadores e recebe um código novo no próximo acesso.`, 'Reiniciar', 'Verificação reiniciada.'],
    }[acao];
    pedirConfirmacao(() => decidir({ id: u.id, acao }, ok), { title, message, confirmText, type: acao === 'bloquear' ? 'warning' : 'info' });
  };

  const aguardando = d.situacao === 'AGUARDANDO';
  const editavel = podeAprovar && (aguardando || d.situacao === 'APROVADO');
  const checks = receita ? [...d.checks, { titulo: 'CNPJ na Receita', ...receita }] : d.checks;
  const pendencia = checks.some((c) => c.nivel === 'erro');
  const aprovar = () =>
    pedirConfirmacao(() => decidir({ acao: 'aprovar', ...cfg }, 'Acesso liberado.'), {
      title: 'Aprovar acesso',
      message: pendencia
        ? `A conferência de ${d.empresa} tem pendência em vermelho. Liberar mesmo assim?`
        : `Liberar o portal para ${d.nome}, de ${d.empresa}?`,
      confirmText: 'Aprovar',
      type: pendencia ? 'warning' : 'info',
    });

  return (
    <section className={`${CARTAO} space-y-6 p-5`}>
      {ConfirmacaoSalvarModal}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold">{d.empresa}</h2>
          <p className={`text-sm ${MUDO}`}>{[d.documentoTexto, d.nome, d.telefone, d.email].filter(Boolean).join(' · ')}</p>
          {d.motivo && <p className="mt-1 text-sm text-amber-800 dark:text-amber-300">{d.motivo}</p>}
        </div>
        <TagSituacao s={d.situacao} />
      </div>

      <div>
        <h3 className="mb-2 text-sm font-bold">Conferência automática</h3>
        <ul className="space-y-1.5 text-sm">
          {checks.map((c) => (
            <li key={c.titulo} className="flex gap-2">
              <b className={`w-4 flex-none text-center ${MARCA[c.nivel][1]}`}>{MARCA[c.nivel][0]}</b>
              <span><b>{c.titulo}:</b> {c.texto}</span>
            </li>
          ))}
        </ul>
      </div>

      <div>
        <h3 className="mb-2 text-sm font-bold">O que este acesso pode fazer</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className={ROTULO}>Cliente<span className="text-sm font-normal">{d.codcli} · {d.empresa}</span></div>
          <div className={ROTULO}>Vendedor (do cadastro)<span className="text-sm font-normal">{d.vendedor ?? 'Sem vendedor'}</span></div>
          <label className={ROTULO}>
            Perfil deste usuário
            <SelPerfil valor={cfg.perfil} mudar={(perfil) => setCfg({ ...cfg, perfil })} travado={!editavel} />
          </label>
          <label className={ROTULO}>
            Pedido mínimo (R$)
            <input
              type="number" min={30} max={100000} step="0.01" className={CAMPO} disabled={!editavel}
              value={cfg.pedidoMinimo || ''} onChange={(e) => setCfg({ ...cfg, pedidoMinimo: Number(e.target.value) })}
            />
          </label>
          <div className="space-y-1.5 text-sm sm:col-span-2">
            {OPCOES.map(([k, n]) => (
              <label key={k} className="flex items-center gap-2">
                <input type="checkbox" className="accent-[#2f4972]" checked={cfg[k]} disabled={!editavel} onChange={(e) => setCfg({ ...cfg, [k]: e.target.checked })} /> {n}
              </label>
            ))}
            <label className={`flex items-center gap-2 ${MUDO}`}>
              <input type="checkbox" checked readOnly disabled /> Verificação em duas etapas por e-mail (sempre obrigatória)
            </label>
            <p className={`text-xs ${MUDO}`}>Pedido mínimo, pagamento e horário valem para todos os usuários deste cliente.</p>
          </div>
        </div>
      </div>

      {editavel && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {aguardando ? (
              <>
                <button type="button" className={BOTAO} disabled={indo} onClick={aprovar}>Aprovar e enviar e-mail de liberação</button>
                <button type="button" className={BOTAO_CLARO} disabled={indo} onClick={() => setMotivo({ acao: 'informacoes', texto: '' })}>Pedir mais informações</button>
                <button type="button" className={BOTAO_PERIGO} disabled={indo} onClick={() => setMotivo({ acao: 'recusar', texto: '' })}>Recusar com motivo</button>
              </>
            ) : (
              <button type="button" className={BOTAO} disabled={indo} onClick={() => decidir({ acao: 'permissoes', ...cfg }, 'Permissões salvas.')}>Salvar permissões</button>
            )}
          </div>
          {motivo && (
            <div className="space-y-2">
              <label className={ROTULO}>
                {motivo.acao === 'recusar' ? 'Motivo da recusa (vai no e-mail ao cliente)' : 'O que falta informar (vai no e-mail ao cliente)'}
                <textarea className={CAMPO} rows={3} maxLength={300} autoFocus value={motivo.texto} onChange={(e) => setMotivo({ ...motivo, texto: e.target.value })} />
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  className={motivo.acao === 'recusar' ? BOTAO_PERIGO : BOTAO}
                  disabled={indo || motivo.texto.trim().length < 5}
                  onClick={() => decidir({ acao: motivo.acao, motivo: motivo.texto }, motivo.acao === 'recusar' ? 'Acesso recusado.' : 'Pedido de informações registrado.')}
                >
                  {motivo.acao === 'recusar' ? 'Recusar acesso' : 'Enviar ao cliente'}
                </button>
                <button type="button" className={BOTAO_CLARO} onClick={() => setMotivo(null)}>Voltar</button>
              </div>
            </div>
          )}
        </div>
      )}
      {!podeAprovar && <p className={`text-sm ${MUDO}`}>Você pode consultar. Liberar, recusar ou bloquear exige a permissão Aprovar.</p>}

      <div className="overflow-x-auto">
        <h3 className="mb-2 text-sm font-bold">Usuários deste cliente</h3>
        <table className="w-full min-w-[480px] text-sm">
          <thead>
            <tr className={`text-left text-xs ${MUDO}`}>
              <th className="py-2 pr-3">Usuário</th>
              <th className="py-2 pr-3">Último acesso</th>
              <th className="py-2 pr-3">Situação</th>
              <th className="py-2"><span className="sr-only">Ações</span></th>
            </tr>
          </thead>
          <tbody>
            {d.usuarios.map((u) => (
              <tr key={u.id} className="border-t border-gray-100 align-top dark:border-zinc-700">
                <td className="py-2 pr-3">
                  {u.nome}
                  <span className={`block text-xs ${MUDO}`}>{u.email} · {(PERFIS[u.perfil] ?? u.perfil).split(':')[0]}</span>
                </td>
                <td className="py-2 pr-3">{u.ultimo ?? 'Nunca'}</td>
                <td className="py-2 pr-3">
                  <TagSituacao s={u.situacao} />
                  {u.travado && <span className="block text-xs text-red-700 dark:text-red-400">Senha ou código errado 5 vezes</span>}
                </td>
                <td className="space-x-3 whitespace-nowrap py-2 text-right">
                  {podeAprovar && u.situacao === 'APROVADO' && (
                    <>
                      <button type="button" className="text-[#2f4972] hover:underline dark:text-blue-400" onClick={() => confirmarUsuario(u, 'reiniciar')}>Reiniciar verificação</button>
                      <button type="button" className="text-red-700 hover:underline dark:text-red-400" onClick={() => confirmarUsuario(u, 'bloquear')}>Bloquear</button>
                    </>
                  )}
                  {podeAprovar && u.situacao === 'BLOQUEADO' && (
                    <button type="button" className="text-[#2f4972] hover:underline dark:text-blue-400" onClick={() => confirmarUsuario(u, 'desbloquear')}>Desbloquear</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div>
        <h3 className="mb-2 text-sm font-bold">Histórico</h3>
        <ul className={`space-y-1 text-xs ${MUDO}`}>
          {d.auditoria.map((a, i) => (
            <li key={i}>{[a.quando, nomeEvento(a.evento), a.detalhe, a.autor].filter(Boolean).join(' · ')}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}
