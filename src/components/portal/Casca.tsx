// Portal do Cliente — moldura: fontes, menu lateral (cabeçalho no celular) e barra do topo.
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { createContext, useContext, type ReactNode } from 'react';
import logoAzul from '../../../public/images/logo1.webp';
import logoBranco from '../../../public/images/logo1Branco.webp';
import s from './portal.module.css';
import { api, limparCarrinho, useDados } from './util';

export interface Sessao { nome: string; email: string; perfil: 'COMPLETO' | 'COMPRADOR' | 'FINANCEIRO'; empresa: string }
const Ctx = createContext<Sessao | null>(null);
/** Sessão do portal; só existe dentro de <Casca>. */
export const useSessao = () => useContext(Ctx)!;

/** Logo da Melo, o mesmo do SysMelo; `branco` para fundo escuro. */
export function Logo({ branco }: { branco?: boolean }) {
  const l = branco ? logoBranco : logoAzul;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={l.src} width={l.width} height={l.height} alt="Melo Distribuidora de Peças" />;
}

export function Base({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className={s.portal}>
      <Head>
        <title>{`${titulo} — Portal do Cliente Melo`}</title>
        <meta name="robots" content="noindex" />
        <meta name="referrer" content="same-origin" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Manrope:wght@700;800&display=swap" />
      </Head>
      {children}
    </div>
  );
}

const LINKS = [
  { href: '/portal', nome: 'Início', icone: '◫', perfis: ['COMPLETO', 'COMPRADOR', 'FINANCEIRO'] },
  { href: '/portal/comprar', nome: 'Comprar', icone: '⊞', perfis: ['COMPLETO', 'COMPRADOR'] },
  { href: '/portal/pedidos', nome: 'Meus pedidos', icone: '▣', perfis: ['COMPLETO', 'COMPRADOR', 'FINANCEIRO'] },
  { href: '/portal/financeiro', nome: 'Financeiro', icone: '▤', perfis: ['COMPLETO', 'FINANCEIRO'] },
];

export default function Casca({ titulo, children }: { titulo: string; children: ReactNode }) {
  const router = useRouter();
  const { dados: sessao, erro } = useDados<Sessao>('sessao');

  const sair = async () => {
    await api('sair', { metodo: 'POST', publica: true }).catch(() => undefined);
    limparCarrinho();
    window.location.href = '/portal/entrar';
  };

  return (
    <Base titulo={titulo}>
      <header className={s.lateral}>
        <div className={s.marca}><Logo /><span>Portal do Cliente</span></div>
        <div className={s.quem}>
          <b title={sessao?.empresa}>{sessao?.empresa || ' '}</b>
          <button type="button" onClick={sair}>Sair</button>
        </div>
        <nav className={s.nav} aria-label="Portal do Cliente">
          {LINKS.filter((l) => sessao && l.perfis.includes(sessao.perfil)).map((l) => (
            <Link key={l.href} href={l.href} aria-current={router.pathname === l.href ? 'page' : undefined}>
              <i aria-hidden="true">{l.icone}</i>{l.nome}
            </Link>
          ))}
        </nav>
        <div className={s.rodape}>SysMelo · Melo Distribuidora</div>
      </header>
      <div className={s.conteudo}>
        <div className={s.topo}>Portal do cliente / {titulo}</div>
        <main className={s.main}>
          {erro && <div className={s.erro} role="alert">{erro}</div>}
          {sessao ? <Ctx.Provider value={sessao}>{children}</Ctx.Provider> : !erro && <div className={s.carregando}>Carregando…</div>}
        </main>
      </div>
    </Base>
  );
}
