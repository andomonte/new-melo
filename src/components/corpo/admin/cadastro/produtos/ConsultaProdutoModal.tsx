import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Loader2, Search } from 'lucide-react';

/**
 * Consultas do menu do botão direito da tela de Produtos (paridade com o Delphi):
 * Pedidos na Fábrica, Entradas do Produto, Saída para cliente, Reservas,
 * Pendência do produto e Pendência de cliente. Dados: GET /api/produtos/consultas.
 */
export type TipoConsultaProduto =
  | 'pedidos-fabrica'
  | 'entradas'
  | 'saidas-cliente'
  | 'reservas'
  | 'pendencias-produto'
  | 'pendencias-cliente';

type Formato = 'texto' | 'qtd' | 'valor';
interface Coluna {
  campo: string;
  titulo: string;
  formato?: Formato;
}

interface Config {
  titulo: string;
  descricao: string;
  colunas: Coluna[];
  filtro?: 'periodo' | 'cliente';
  /** Coluna somada no rodapé. */
  total?: { campo: string; rotulo: string };
  vazio: string;
}

const CONFIG: Record<TipoConsultaProduto, Config> = {
  'pedidos-fabrica': {
    titulo: 'Pedidos (Ordens de Compra) na Fábrica',
    descricao: 'A - Aberto, P - Pendente (atendido em parte), T - Em trânsito (NF associada, entrada não gerada).',
    colunas: [
      { campo: 'codreq', titulo: 'Ordem Compra' },
      { campo: 'data', titulo: 'Data' },
      { campo: 'previsao', titulo: 'Previsão Cheg.' },
      { campo: 'quant', titulo: 'Qtde.', formato: 'qtd' },
      { campo: 'quantprev', titulo: 'Qtde. Pedida', formato: 'qtd' },
      { campo: 'status', titulo: 'Status' },
      { campo: 'locentrega', titulo: 'Local Entrega' },
      { campo: 'dest', titulo: 'Destino' },
      { campo: 'nf', titulo: 'NF' },
    ],
    total: { campo: 'quant', rotulo: 'Total na fábrica' },
    vazio: 'Nenhum pedido em aberto para este produto.',
  },
  entradas: {
    titulo: 'Entradas do Produto',
    descricao: 'Entradas no período (todas as origens, exceto canceladas).',
    colunas: [
      { campo: 'codent', titulo: 'Nro. Ent.' },
      { campo: 'dtent', titulo: 'Dt. Ent.' },
      { campo: 'nroform', titulo: 'Nro. N. Fiscal' },
      { campo: 'nrodi', titulo: 'Nro. DI' },
      { campo: 'status', titulo: 'Status' },
      { campo: 'quant', titulo: 'Quant.', formato: 'qtd' },
      { campo: 'prunit', titulo: 'Pr. Unit.', formato: 'valor' },
      { campo: 'prunitnf', titulo: 'Pr. Unit. NF', formato: 'valor' },
      { campo: 'obs', titulo: 'Obs.' },
      { campo: 'nrocon', titulo: 'No. Conhec.' },
    ],
    filtro: 'periodo',
    vazio: 'Nenhuma entrada foi localizada.',
  },
  'saidas-cliente': {
    titulo: 'Venda(s) para o Cliente',
    descricao: 'Saídas do produto para o cliente: vendas, notas fiscais (NF) e faturas sem nota (F).',
    colunas: [
      { campo: 'coddoc', titulo: 'No. Documento' },
      { campo: 'data', titulo: 'Data' },
      { campo: 'qtd', titulo: 'Qtde', formato: 'qtd' },
      { campo: 'prunit', titulo: 'Pç. Unit.', formato: 'valor' },
      { campo: 'total', titulo: 'Total', formato: 'valor' },
    ],
    filtro: 'cliente',
    vazio: 'Nenhuma venda foi localizada.',
  },
  reservas: {
    titulo: 'Produtos Reservados',
    descricao:
      'Quantidade reservada por armazém (entradas aguardando alocação). A reserva por pré-nota de balcão do Delphi não é mais usada.',
    colunas: [
      { campo: 'armazem', titulo: 'Armazém' },
      { campo: 'descricao', titulo: 'Descrição' },
      { campo: 'qtest', titulo: 'Est. Físico', formato: 'qtd' },
      { campo: 'reservada', titulo: 'Reservado', formato: 'qtd' },
      { campo: 'disponivel', titulo: 'Disponível', formato: 'qtd' },
    ],
    total: { campo: 'reservada', rotulo: 'Total Reservado' },
    vazio: 'Não há reserva para este produto.',
  },
  'pendencias-produto': {
    titulo: 'Pendências do Produto',
    descricao: 'Clientes com pendência deste produto.',
    colunas: [
      { campo: 'codvenda', titulo: 'Cód. Venda' },
      { campo: 'nrovenda', titulo: 'Nº Venda' },
      { campo: 'data', titulo: 'Data' },
      { campo: 'tipo', titulo: 'Tipo' },
      { campo: 'qtd', titulo: 'Quant.', formato: 'qtd' },
      { campo: 'nome', titulo: 'Cliente' },
    ],
    vazio: 'Não existe pendência para este produto.',
  },
  'pendencias-cliente': {
    titulo: 'Pendências de Cliente',
    descricao: 'Produtos pendentes para o cliente informado.',
    colunas: [
      { campo: 'codvenda', titulo: 'Cód. Venda' },
      { campo: 'nrovenda', titulo: 'Nº Venda' },
      { campo: 'tipo', titulo: 'Tipo' },
      { campo: 'data', titulo: 'Data' },
      { campo: 'ref', titulo: 'Referência' },
      { campo: 'marca', titulo: 'Marca' },
      { campo: 'qtd', titulo: 'Quant.', formato: 'qtd' },
    ],
    filtro: 'cliente',
    vazio: 'Nenhuma pendência para este cliente.',
  },
};

const fmtNum = (v: unknown, casas: number) => {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  return n.toLocaleString('pt-BR', {
    minimumFractionDigits: casas === 2 ? 2 : 0,
    maximumFractionDigits: casas,
  });
};

const formatar = (v: unknown, f?: Formato) =>
  f === 'qtd' ? fmtNum(v, 4) : f === 'valor' ? fmtNum(v, 2) : v === null || v === undefined ? '' : String(v);

// Datas locais em YYYY-MM-DD (sem passar por UTC).
const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

interface Props {
  isOpen: boolean;
  onClose: () => void;
  tipo: TipoConsultaProduto | null;
  produto: { codprod: string; ref?: string; marca?: string; descr?: string } | null;
}

export const ConsultaProdutoModal: React.FC<Props> = ({ isOpen, onClose, tipo, produto }) => {
  const cfg = tipo ? CONFIG[tipo] : null;
  const [rows, setRows] = useState<any[]>([]);
  const [cab, setCab] = useState<any>(null);
  const [cliente, setCliente] = useState<{ codcli: string; nome: string } | null>(null);
  const [codcli, setCodcli] = useState('');
  const [dtini, setDtini] = useState('');
  const [dtfim, setDtfim] = useState('');
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState('');
  const [consultou, setConsultou] = useState(false);
  const clienteRef = useRef<HTMLInputElement>(null);

  const consultar = useCallback(
    async (params: { codcli?: string; dtini?: string; dtfim?: string } = {}) => {
      if (!tipo) return;
      const qs = new URLSearchParams({ tipo });
      if (produto?.codprod && tipo !== 'pendencias-cliente') qs.set('codprod', produto.codprod);
      if (params.codcli) qs.set('codcli', params.codcli);
      if (params.dtini) qs.set('dtini', params.dtini);
      if (params.dtfim) qs.set('dtfim', params.dtfim);
      setLoading(true);
      setErro('');
      try {
        const r = await fetch(`/api/produtos/consultas?${qs.toString()}`);
        const j = await r.json();
        if (!r.ok) {
          setRows([]);
          setCliente(null);
          setErro(j.error || 'Erro ao consultar');
        } else {
          setRows(j.rows || []);
          if (j.produto) setCab(j.produto);
          setCliente(j.cliente || null);
        }
        setConsultou(true);
      } catch {
        setErro('Erro ao consultar');
      } finally {
        setLoading(false);
      }
    },
    [tipo, produto?.codprod],
  );

  // Ao abrir: limpa e, quando não há filtro a informar, já consulta.
  useEffect(() => {
    if (!isOpen || !cfg) return;
    setRows([]);
    setCab(null);
    setCliente(null);
    setErro('');
    setConsultou(false);
    setCodcli('');
    if (cfg.filtro === 'periodo') {
      // Padrão do Delphi: dia 1 do mês atual até amanhã.
      const hoje = new Date();
      const ini = ymd(new Date(hoje.getFullYear(), hoje.getMonth(), 1));
      const fim = ymd(new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + 1));
      setDtini(ini);
      setDtfim(fim);
      consultar({ dtini: ini, dtfim: fim });
    } else if (cfg.filtro === 'cliente') {
      setTimeout(() => clienteRef.current?.focus(), 50);
    } else {
      consultar();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, tipo, produto?.codprod]);

  const visualizar = () => {
    if (cfg?.filtro === 'periodo') consultar({ dtini, dtfim });
    else if (cfg?.filtro === 'cliente') {
      if (!codcli.trim()) {
        setErro('Informe o código do cliente.');
        clienteRef.current?.focus();
        return;
      }
      consultar({ codcli: codcli.trim() });
    } else consultar();
  };

  if (!cfg) return null;

  const total = cfg.total ? rows.reduce((s, r) => s + (Number(r[cfg.total!.campo]) || 0), 0) : 0;
  const ref = cab?.ref ?? produto?.ref;
  const marca = cab?.marca ?? produto?.marca;
  const mostraProduto = tipo !== 'pendencias-cliente';

  return (
    <Dialog open={isOpen} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-5xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="text-[#347AB6] dark:text-blue-300 uppercase">{cfg.titulo}</DialogTitle>
          <DialogDescription>{cfg.descricao}</DialogDescription>
        </DialogHeader>

        {mostraProduto && (
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm border rounded-md px-3 py-2 bg-gray-50 dark:bg-zinc-800">
            <span>
              <b>Referência:</b> {ref || '-'}
            </span>
            <span>
              <b>Marca:</b> {marca || '-'}
            </span>
            {tipo === 'reservas' && cab && (
              <>
                <span>
                  <b>Est. Físico:</b> {fmtNum(cab.qtest, 4)}
                </span>
                <span>
                  <b>Est. Reservado:</b> {fmtNum(cab.qtdreservada, 4)}
                </span>
                <span>
                  <b>Est. Disponível:</b> {fmtNum(cab.qtdisponivel, 4)}
                </span>
              </>
            )}
          </div>
        )}

        {cfg.filtro && (
          <form
            className="flex flex-wrap items-end gap-3 text-sm"
            onSubmit={(e) => {
              e.preventDefault();
              visualizar();
            }}
          >
            {cfg.filtro === 'periodo' ? (
              <>
                <label className="flex flex-col">
                  <span className="text-xs text-gray-500">De</span>
                  <input
                    type="date"
                    value={dtini}
                    onChange={(e) => setDtini(e.target.value)}
                    className="border rounded px-2 py-1 dark:bg-zinc-800"
                  />
                </label>
                <label className="flex flex-col">
                  <span className="text-xs text-gray-500">Até</span>
                  <input
                    type="date"
                    value={dtfim}
                    onChange={(e) => setDtfim(e.target.value)}
                    className="border rounded px-2 py-1 dark:bg-zinc-800"
                  />
                </label>
              </>
            ) : (
              <label className="flex flex-col">
                <span className="text-xs text-gray-500">Informe o cliente (código)</span>
                <input
                  ref={clienteRef}
                  value={codcli}
                  maxLength={5}
                  onChange={(e) => setCodcli(e.target.value.replace(/\D/g, ''))}
                  className="border rounded px-2 py-1 w-28 dark:bg-zinc-800"
                />
              </label>
            )}
            <Button type="submit" size="sm" disabled={loading}>
              {loading ? <Loader2 className="size-4 animate-spin mr-1" /> : <Search className="size-4 mr-1" />}
              Visualizar
            </Button>
            {cliente && (
              <span className="text-sm">
                <b>Cliente:</b> {cliente.codcli} - {cliente.nome}
              </span>
            )}
          </form>
        )}

        {erro && <div className="text-sm text-red-600">{erro}</div>}

        <div className="flex-1 min-h-[200px] overflow-auto border rounded-md">
          {loading ? (
            <div className="flex items-center justify-center h-40 text-gray-500">
              <Loader2 className="size-5 animate-spin mr-2" /> Consultando...
            </div>
          ) : rows.length === 0 ? (
            <div className="flex items-center justify-center h-40 text-sm text-gray-500">
              {consultou && !erro ? cfg.vazio : cfg.filtro === 'cliente' ? 'Informe o cliente e clique em Visualizar.' : ''}
            </div>
          ) : (
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-[#347AB6] text-white">
                <tr>
                  {cfg.colunas.map((c) => (
                    <th
                      key={c.campo}
                      className={`px-2 py-1.5 font-semibold whitespace-nowrap ${c.formato ? 'text-right' : 'text-left'}`}
                    >
                      {c.titulo}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className="border-b odd:bg-white even:bg-gray-50 dark:odd:bg-zinc-900 dark:even:bg-zinc-800">
                    {cfg.colunas.map((c) => (
                      <td
                        key={c.campo}
                        className={`px-2 py-1 whitespace-nowrap ${c.formato ? 'text-right tabular-nums' : ''}`}
                      >
                        {formatar(r[c.campo], c.formato)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="flex items-center justify-between text-sm">
          <span className="text-gray-500">
            {rows.length} registro(s)
            {cfg.total && rows.length > 0 && (
              <>
                {' · '}
                <b className="text-gray-800 dark:text-gray-100">
                  {cfg.total.rotulo}: {fmtNum(total, 4)}
                </b>
              </>
            )}
          </span>
          <Button variant="outline" onClick={onClose}>
            Voltar
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default ConsultaProdutoModal;
