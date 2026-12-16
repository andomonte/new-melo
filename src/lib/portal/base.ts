/**
 * Portal do Cliente — peças comuns do servidor (docs/PORTAL-CLIENTE.md, migration 139).
 * As tabelas portal_* ficam sempre no schema central; os dados do cliente vêm da filial dele.
 */
import crypto from 'crypto';
import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPool, getPgPoolPorNomeFilial } from '@/lib/pg';

export const MAX_ERROS = 5;
export const BLOQUEIO_MIN = 15;
export const CODIGO_MIN = 10;
export const REENVIO_SEG = 60;
export const CONVITE_DIAS = 7;
export const CONFIAR_DIAS = 30;
export const SESSAO_HORAS = 12;
export const MANTER_DIAS = 30;
export const SENHA_LINK_MIN = 60;

export type PerfilPortal = 'COMPLETO' | 'COMPRADOR' | 'FINANCEIRO';
export const PERFIS: PerfilPortal[] = ['COMPLETO', 'COMPRADOR', 'FINANCEIRO'];
export const perfilValido = (p: unknown): PerfilPortal =>
  PERFIS.includes(p as PerfilPortal) ? (p as PerfilPortal) : 'COMPLETO';

/** Erro de regra: a mensagem vai para a tela. */
export class ErroPortal extends Error {
  constructor(
    message: string,
    public status = 400,
    public extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export const central = () => getPgPool();
export const poolFilial = (filial: string) => getPgPoolPorNomeFilial(filial);

export const hash = (v: string) => crypto.createHash('sha256').update(v).digest('hex');
export const novoToken = () => crypto.randomBytes(32).toString('base64url');
export const novoCodigo = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');

/** CPF/CNPJ só com letras e números (o CNPJ novo pode ter letras). */
export const limparDoc = (v: unknown) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
/** A mesma limpeza no SQL. */
export const SQL_DOC = (col: string) => `regexp_replace(upper(coalesce(${col}, '')), '[^A-Z0-9]', '', 'g')`;

export const emailValido = (v: unknown) => {
  const e = String(v ?? '').trim().toLowerCase();
  return e.length <= 120 && /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]{2,}$/.test(e) ? e : null;
};

export function mascararEmail(e: string) {
  const [u, d] = e.split('@');
  return `${u.slice(0, 2)}•••••@${d}`;
}

export function mascararDoc(v: string) {
  const d = limparDoc(v);
  if (d.length === 14) return `${d.slice(0, 2)}.${d.slice(2, 5)}.•••/${d.slice(8, 12)}-${d.slice(12)}`;
  if (d.length === 11) return `${d.slice(0, 3)}.•••.•••-${d.slice(9)}`;
  return '•••';
}

export function ipDe(req: NextApiRequest): string {
  const real = String(req.headers['x-real-ip'] || '').trim();
  const xff = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
  return (real || xff[xff.length - 1] || req.socket?.remoteAddress || '').slice(0, 60);
}

/** Endereço do portal: PORTAL_URL (obrigatório em produção) ou o da própria requisição interna. */
export function urlBase(req: NextApiRequest): string {
  const env = process.env.PORTAL_URL?.trim();
  if (env) return env.replace(/\/+$/, '');
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  return `${proto}://${req.headers.host}`;
}

// ───────────────────────────── cookies

export const COOKIE_SESSAO = 'portal_sessao';
export const COOKIE_DESAFIO = 'portal_desafio';
export const COOKIE_DISPOSITIVO = 'portal_dispositivo';

export function porCookie(
  req: NextApiRequest,
  res: NextApiResponse,
  nome: string,
  valor: string,
  segundos: number | null, // null = some ao fechar o navegador; 0 = apagar
) {
  const https = String(req.headers['x-forwarded-proto'] || '').startsWith('https');
  const partes = [`${nome}=${encodeURIComponent(valor)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (https) partes.push('Secure');
  if (segundos !== null) partes.push(`Max-Age=${segundos}`);
  const atual = res.getHeader('Set-Cookie');
  const lista = Array.isArray(atual) ? atual : atual ? [String(atual)] : [];
  res.setHeader('Set-Cookie', [...lista, partes.join('; ')]);
}

// ───────────────────────────── auditoria

export async function auditar(a: {
  evento: string;
  filial?: string | null;
  codcli?: string | null;
  usuarioId?: number | null;
  detalhe?: string | null;
  autor?: string | null;
  ip?: string | null;
}) {
  try {
    await central().query(
      `INSERT INTO db_manaus.portal_auditoria (filial, codcli, usuario_id, evento, detalhe, autor, ip)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [a.filial ?? null, a.codcli ?? null, a.usuarioId ?? null, a.evento.slice(0, 40),
        a.detalhe?.slice(0, 500) ?? null, a.autor?.slice(0, 120) ?? null, a.ip?.slice(0, 60) ?? null],
    );
  } catch (e) {
    console.error('portal: falha ao gravar auditoria', a.evento, e);
  }
}

// ───────────────────────────── rotas

type Metodos = Partial<Record<'GET' | 'POST' | 'PUT' | 'DELETE', (req: NextApiRequest, res: NextApiResponse) => Promise<unknown>>>;

/** Rota do portal: escolhe o método, responde os erros de regra e esconde os técnicos. */
export function rota(m: Metodos) {
  return async function handler(req: NextApiRequest, res: NextApiResponse) {
    const fn = m[req.method as keyof Metodos];
    if (!fn) {
      res.setHeader('Allow', Object.keys(m));
      return res.status(405).json({ error: 'Método não permitido.' });
    }
    res.setHeader('Cache-Control', 'private, no-store');
    try {
      await fn(req, res);
    } catch (e: any) {
      if (e instanceof ErroPortal) return res.status(e.status).json({ error: e.message, ...e.extra });
      console.error(`Erro em ${req.url?.split('?')[0]}:`, e);
      if (!res.headersSent) return res.status(500).json({ error: 'Não foi possível concluir agora. Tente de novo em instantes.' });
    }
  };
}
