// Portal Clientes › Acessos e Convites — formulário de convite.
import React, { useEffect, useState } from 'react';
import { mostrarAlerta } from '@/components/common/AlertaCentralGlobal';
import { BOTAO, CAMPO, CARTAO, chamar, MUDO, ROTULO, Tag } from './comum';

export const API = '/api/portal-interno/acessos';
export const PERFIS: Record<string, string> = {
  COMPLETO: 'Completo: compra e financeiro',
  COMPRADOR: 'Comprador: só pedidos',
  FINANCEIRO: 'Financeiro: boletos e notas',
};
export const falhou = (e: any) => mostrarAlerta({ tipo: 'danger', titulo: 'Não foi possível', mensagem: e.message });

export const SelPerfil = ({ valor, mudar, travado }: { valor: string; mudar: (v: string) => void; travado?: boolean }) => (
  <select className={CAMPO} value={valor} onChange={(e) => mudar(e.target.value)} disabled={travado}>
    {Object.entries(PERFIS).map(([k, n]) => (
      <option key={k} value={k}>{n}</option>
    ))}
  </select>
);

interface Cliente { codcli: string; nome: string; documento: string; inativo: boolean; emails: string[] }
interface Pronto { url: string; venceEm: string; emailEnviado: boolean; semVendedor: boolean }

export default function Convidar({ fechar, feito }: { fechar: () => void; feito: () => void }) {
  const [termo, setTermo] = useState('');
  const [achados, setAchados] = useState<Cliente[] | null>(null);
  const [cli, setCli] = useState<Cliente | null>(null);
  const [email, setEmail] = useState('');
  const [perfil, setPerfil] = useState('COMPLETO');
  const [indo, setIndo] = useState(false);
  const [pronto, setPronto] = useState<Pronto | null>(null);

  useEffect(() => {
    if (cli || termo.trim().length < 2) {
      setAchados(null);
      return;
    }
    let vivo = true;
    const t = setTimeout(() => {
      chamar<{ clientes: Cliente[] }>(`${API}?cliente=${encodeURIComponent(termo)}`)
        .then((d) => vivo && setAchados(d.clientes))
        .catch((e) => vivo && falhou(e));
    }, 350);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [termo, cli]);

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cli) return;
    setIndo(true);
    try {
      setPronto(await chamar<Pronto>(API, 'POST', { codcli: cli.codcli, email, perfil }));
      feito();
    } catch (x) {
      falhou(x);
    }
    setIndo(false);
  };

  return (
    <form onSubmit={enviar} className={`${CARTAO} mb-5 space-y-4 p-5`}>
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold">Convidar cliente</h2>
        <button type="button" className={`text-sm hover:underline ${MUDO}`} onClick={fechar}>Fechar</button>
      </div>
      {pronto ? (
        <div className="space-y-2 text-sm" role="status">
          <p className="font-semibold">
            {pronto.emailEnviado
              ? `Convite enviado para ${email}. Vale até ${pronto.venceEm}.`
              : 'O convite foi criado, mas o e-mail não saiu. Envie o link abaixo ao cliente.'}
          </p>
          <input className={CAMPO} readOnly value={pronto.url} aria-label="Link do convite" onFocus={(e) => e.target.select()} />
          <p className={MUDO}>O link é só deste cliente e funciona uma vez. Ele não aparece de novo depois que você fechar.</p>
          {pronto.semVendedor && (
            <p className="text-amber-700 dark:text-amber-400">Este cliente está sem vendedor no cadastro. Sem vendedor ele não consegue comprar pelo portal.</p>
          )}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <div className={`${ROTULO} relative`}>
            <label htmlFor="pc-cliente">Cliente (código, nome ou CNPJ)</label>
            {cli ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-gray-300 px-3 py-2 text-sm dark:border-zinc-600">
                <span>{cli.codcli} · {cli.nome}</span>
                <button type="button" className="text-[#2f4972] hover:underline dark:text-blue-400" onClick={() => { setCli(null); setEmail(''); }}>Trocar</button>
              </div>
            ) : (
              <input id="pc-cliente" className={CAMPO} value={termo} onChange={(e) => setTermo(e.target.value)} autoComplete="off" autoFocus />
            )}
            {achados && (
              <ul className="absolute top-full z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-gray-300 bg-white text-sm font-normal shadow-lg dark:border-zinc-600 dark:bg-zinc-800">
                {!achados.length && <li className={`px-3 py-2 ${MUDO}`}>Nenhum cliente encontrado.</li>}
                {achados.map((c) => (
                  <li key={c.codcli}>
                    <button
                      type="button"
                      className="w-full px-3 py-2 text-left hover:bg-[#e9eef6] dark:hover:bg-zinc-700"
                      onClick={() => { setCli(c); setEmail(c.emails[0] ?? ''); }}
                    >
                      {c.codcli} · {c.nome} {c.inativo && <Tag cor="vermelho">Inativo</Tag>}
                      <span className={`block text-xs ${MUDO}`}>{c.documento}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <label className={ROTULO}>
            E-mail de quem vai usar
            <input type="email" className={CAMPO} list="pc-emails" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
            <datalist id="pc-emails">{cli?.emails.map((e) => <option key={e} value={e} />)}</datalist>
          </label>
          <label className={ROTULO}>
            O que pode fazer
            <SelPerfil valor={perfil} mudar={setPerfil} />
          </label>
          <div className="flex items-end">
            <button type="submit" className={BOTAO} disabled={!cli || !email || indo}>{indo ? 'Enviando…' : 'Enviar convite'}</button>
          </div>
          <p className={`text-xs md:col-span-2 ${MUDO}`}>O cliente recebe um link válido por 7 dias e cria a senha. Depois o acesso aparece aqui para você liberar.</p>
        </div>
      )}
    </form>
  );
}
