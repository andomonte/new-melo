import React, { useCallback, useEffect, useRef, useState } from 'react';
import FilialGate from '@/components/common/FilialGate';

/**
 * ESTAÇÃO DE DEVOLUÇÃO — tela standalone (fora do menu), no padrão das Estações de Separação e
 * de Conferência. Peças já separadas que ficaram livres na expedição (venda cancelada ou
 * reduzida, nota cancelada com a peça na loja) voltam para a prateleira.
 *
 * - Iniciar: matrícula + código + pedido de origem → mostra as peças a guardar
 * - Finalizar: matrícula + código → confere quantidade e localização → volta ao estoque
 * - Primeiro acesso (código == matrícula): força criar código pessoal
 * - Painel ao vivo: aguardando devolução + em devolução + devolvidas hoje (colapsável)
 *
 * Backend: /api/estoque/devolucao-estacao/{identificar,iniciar,finalizar,lista}; filiais e
 * criar-codigo são os da Conferência (mesmo cadastro, dbfunc_estoque).
 * Regras: src/lib/estoque/devolucaoEstacao.ts.
 */

type Func = { matricula: string; nome: string };
type Peca = {
  id: string; codprod: string; ref: string | null; descr: string | null; marca: string | null; qtd: number;
  motivo: string | null; armazem: string | null; reservada_por: string | null; locais: string[];
};
type Ativa = { id: string; codvenda: string; pedido: string; inicio: number; itens: Peca[] };
type Aguardando = { codvenda: string; pedido: string; pecas: number; motivo: string | null; dias: number; atrasada: boolean };
type Linha = { id: string; pedido: string; nome: string; pecas: number; inicio: number; fim: number };

const API = '/api/estoque/devolucao-estacao';
const API_FUNC = '/api/conferencia/estacao';

function two(n: number) { return (n < 10 ? '0' : '') + n; }
function hhmm(t: number) { const d = new Date(t); return two(d.getHours()) + ':' + two(d.getMinutes()); }
const num = (v: number) => Number(v || 0).toLocaleString('pt-BR');
function durTxt(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000)), m = Math.floor(s / 60), h = Math.floor(m / 60);
  return h > 0 ? h + 'h ' + two(m % 60) + 'm' : m + 'm ' + two(s % 60) + 's';
}

const noUpper = { textTransform: 'none' as const };

/** codigoFilial: link fixo por filial (/devolucao-estacao/1 = MANAUS); sem ele, escolhe no gate. */
export default function DevolucaoEstacao({ codigoFilial }: { codigoFilial?: number } = {}) {
  // Cada link fixo guarda a liberação à parte, para um não destravar o outro.
  const gateKey = codigoFilial !== undefined ? `gate_dev_filial_${codigoFilial}` : 'gate_dev_filial';
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [now, setNow] = useState(Date.now());

  const [filial, setFilial] = useState('MANAUS');
  const [locked, setLocked] = useState(true);
  const onUnlockFilial = (f: string) => {
    setFilial(f);
    try { sessionStorage.setItem(gateKey, f); } catch { /* ignore */ }
    setLocked(false);
  };
  const trocarFilial = () => {
    try { sessionStorage.removeItem(gateKey); } catch { /* ignore */ }
    setLocked(true);
  };

  // iniciar
  const [matIni, setMatIni] = useState('');
  const [codIni, setCodIni] = useState('');
  const [pedIni, setPedIni] = useState('');
  const [busyIni, setBusyIni] = useState(false);

  // finalizar
  const [matFin, setMatFin] = useState('');
  const [codFin, setCodFin] = useState('');
  const [busca, setBusca] = useState<{ nome: string; ativa: Ativa } | null>(null);
  // o que o funcionário conferiu: quantidade e localização por peça
  const [conf, setConf] = useState<Record<string, { qtd: string; local: string }>>({});
  const [buscaMsg, setBuscaMsg] = useState('');
  const [busyFin, setBusyFin] = useState(false);

  // listas
  const [aguardando, setAguardando] = useState<Aguardando[]>([]);
  const [emDev, setEmDev] = useState<Linha[]>([]);
  const [finalizadas, setFinalizadas] = useState<Linha[]>([]);
  const [diasAlerta, setDiasAlerta] = useState(3);
  const [doneOpen, setDoneOpen] = useState(false);

  // modal primeiro acesso
  const [modal, setModal] = useState<null | (Func & { novo: string; conf: string; msg: string })>(null);

  // peças do pedido que acabou de ser iniciado
  const [iniciada, setIniciada] = useState<Ativa | null>(null);

  // toast
  const [toast, setToast] = useState<{ msg: string; err?: boolean } | null>(null);
  const toastT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback((msg: string, err = false) => {
    setToast({ msg, err });
    if (toastT.current) clearTimeout(toastT.current);
    toastT.current = setTimeout(() => setToast(null), 2800);
  }, []);

  useEffect(() => {
    try {
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) setTheme('dark');
    } catch { /* ignore */ }
    try {
      const f = sessionStorage.getItem(gateKey);
      if (f) { setFilial(f); setLocked(false); }
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const carregarLista = useCallback(async () => {
    try {
      const r = await fetch(`${API}/lista?filial=${encodeURIComponent(filial)}`, { cache: 'no-store' });
      if (!r.ok) return;
      const d = await r.json();
      setAguardando(d.aguardando || []);
      setEmDev(d.emDevolucao || []);
      setDiasAlerta(d.diasAlerta || 3);
      setFinalizadas(d.finalizadas || []);
    } catch { /* silencioso */ }
  }, [filial]);
  useEffect(() => {
    if (locked) return;
    carregarLista();
    const t = setInterval(carregarLista, 4000);
    return () => clearInterval(t);
  }, [carregarLista, locked]);

  async function onIniciar() {
    const matricula = matIni.trim(), codigo = codIni.trim(), nroPedido = pedIni.trim();
    if (!matricula) { showToast('Informe a matrícula.', true); return; }
    if (!codigo) { showToast('Informe o código de acesso.', true); return; }
    if (!nroPedido) { showToast('Informe o número do pedido.', true); return; }
    setBusyIni(true);
    try {
      const r = await fetch(`${API}/iniciar`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ matricula, codigo, nroPedido, filial }),
      });
      const d = await r.json();
      if (d.code === 'PRIMEIRO_ACESSO') { abrirModal(d); return; }
      if (!r.ok) { showToast(d.error || 'Não foi possível iniciar.', true); return; }
      showToast(`${String(d.nome).split(' ')[0]} iniciou a devolução do pedido ${d.data.pedido}`);
      setIniciada(d.data);
      setMatIni(''); setCodIni(''); setPedIni('');
      carregarLista();
    } catch { showToast('Falha de conexão.', true); }
    finally { setBusyIni(false); }
  }

  async function onBuscar() {
    const matricula = matFin.trim(), codigo = codFin.trim();
    setBusca(null); setBuscaMsg('');
    if (!matricula) { setBuscaMsg('Informe a matrícula.'); return; }
    setBusyFin(true);
    try {
      const r = await fetch(`${API}/identificar`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ matricula, codigo, filial }),
      });
      const d = await r.json();
      if (d.code === 'PRIMEIRO_ACESSO') { abrirModal(d); return; }
      if (!r.ok) { setBuscaMsg(d.error || 'Não foi possível identificar.'); return; }
      if (!d.data) { setBuscaMsg(`Nenhuma devolução em aberto para ${String(d.nome).split(' ')[0]}.`); return; }
      const ativa = d.data as Ativa;
      setConf(Object.fromEntries(ativa.itens.map((p) => [p.id, { qtd: String(p.qtd), local: p.locais[0] || '' }])));
      setBusca({ nome: d.nome, ativa });
    } catch { setBuscaMsg('Falha de conexão.'); }
    finally { setBusyFin(false); }
  }

  const totalConf = busca ? busca.ativa.itens.reduce((s, p) => s + (Number(conf[p.id]?.qtd) || 0), 0) : 0;
  const mudarConf = (id: string, c: Partial<{ qtd: string; local: string }>) =>
    setConf((a) => ({ ...a, [id]: { ...a[id], ...c } }));

  async function onFinalizar() {
    if (!busca) return;
    const ruim = busca.ativa.itens.find((p) => conf[p.id]?.qtd === '' || Number(conf[p.id]?.qtd) > p.qtd);
    if (ruim) { showToast(`${ruim.ref || ruim.codprod}: informe de 0 a ${num(ruim.qtd)}.`, true); return; }
    setBusyFin(true);
    try {
      const r = await fetch(`${API}/finalizar`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          matricula: matFin.trim(), codigo: codFin.trim(), filial, devolucaoId: busca.ativa.id,
          itens: busca.ativa.itens.map((p) => ({ id: p.id, qtd: Number(conf[p.id].qtd), local: conf[p.id].local })),
        }),
      });
      const d = await r.json();
      if (d.code === 'PRIMEIRO_ACESSO') { abrirModal(d); return; }
      if (!r.ok) { showToast(d.error || 'Não foi possível finalizar.', true); return; }
      const nome = String(d.nome).split(' ')[0];
      showToast(d.data.pecas > 0
        ? `${nome} devolveu ${num(d.data.pecas)} peça(s) do pedido ${d.data.pedido} (${durTxt(d.data.fim - d.data.inicio)})`
        : `Devolução do pedido ${d.data.pedido} encerrada sem devolver peças.`);
      setMatFin(''); setCodFin(''); setBusca(null); setBuscaMsg('');
      carregarLista();
    } catch { showToast('Falha de conexão.', true); }
    finally { setBusyFin(false); }
  }

  function abrirModal(f: Func) { setModal({ matricula: f.matricula, nome: f.nome, novo: '', conf: '', msg: '' }); }
  async function salvarCodigo() {
    if (!modal) return;
    const novo = modal.novo.trim(), conf = modal.conf.trim();
    if (novo.length < 4) { setModal({ ...modal, msg: 'O código deve ter ao menos 4 dígitos.' }); return; }
    if (novo === modal.matricula) { setModal({ ...modal, msg: 'O código não pode ser igual à matrícula.' }); return; }
    if (novo !== conf) { setModal({ ...modal, msg: 'Os códigos não conferem.' }); return; }
    try {
      const r = await fetch(`${API_FUNC}/criar-codigo`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ matricula: modal.matricula, novoCodigo: novo, filial }),
      });
      const d = await r.json();
      if (!r.ok) { setModal({ ...modal, msg: d.error || 'Não foi possível salvar.' }); return; }
      const nome = String(modal.nome).split(' ')[0];
      setModal(null);
      setCodIni(''); setCodFin(''); setBusca(null); setBuscaMsg('');
      showToast(`Código de acesso criado para ${nome}. Agora digite o novo código.`);
    } catch { setModal({ ...modal, msg: 'Falha de conexão.' }); }
  }

  return (
    <div className="sepk" data-theme={theme}>
      <div className="wrap">
        <header className="bar">
          <div className="brand">
            <svg className="logo" viewBox="0 0 48 48" aria-hidden="true">
              <path d="M24 5 L43 40 H5 Z" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinejoin="round" />
              <path d="M24 17 L33 34 H15 Z" fill="currentColor" />
            </svg>
            <div>
              <div className="t1">MELO</div>
              <div className="t2">Distribuidora de Peças</div>
            </div>
          </div>
          <div className="htitle">Devolução à Prateleira</div>
          <div className="spacer" />
          <span className="chip"><span className="dot" />{filial}</span>
          {codigoFilial === undefined && (
            <button className="trocar-filial" onClick={trocarFilial} title="Trocar filial (pede o código)">Trocar filial</button>
          )}
          <span className="clock">{new Date(now).toLocaleTimeString('pt-BR')}</span>
          <button className="iconbtn" title="Alternar tema" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>◐</button>
        </header>

        <div className="grid">
          {/* INICIAR */}
          <div className="card start a-iniciar">
            <h2><span className="badge-n">1</span>Iniciar Devolução</h2>
            <p className="sub">Informe sua matrícula, o código de acesso e o número do pedido com peças a devolver.</p>
            <label className="fld">
              <span className="lbl">Matrícula</span>
              <input className="inp" style={noUpper} inputMode="numeric" autoComplete="off"
                id="matIni" placeholder="000000" maxLength={10} value={matIni}
                onChange={(e) => setMatIni(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') (document.getElementById('codIni') as HTMLInputElement)?.focus(); }} />
            </label>
            <label className="fld">
              <span className="lbl">Código de acesso</span>
              <input id="codIni" className="inp" style={noUpper} type="password" inputMode="numeric" autoComplete="off"
                placeholder="••••" maxLength={8} value={codIni}
                onChange={(e) => setCodIni(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') (document.getElementById('pedIni') as HTMLInputElement)?.focus(); }} />
            </label>
            <label className="fld">
              <span className="lbl">Número do pedido</span>
              <input id="pedIni" className="inp" style={noUpper} inputMode="numeric" autoComplete="off"
                placeholder="000000" maxLength={9} value={pedIni}
                onChange={(e) => setPedIni(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') onIniciar(); }} />
            </label>
            <button className="btn green" disabled={busyIni} onClick={onIniciar}>▶ {busyIni ? 'Iniciando…' : 'Iniciar Devolução'}</button>
          </div>

          {/* FINALIZAR */}
          <div className="card finish a-finalizar">
            <h2><span className="badge-n">2</span>Finalizar Devolução</h2>
            <p className="sub">Guardou as peças? Informe matrícula e código para ver sua devolução em aberto.</p>
            <label className="fld">
              <span className="lbl">Matrícula</span>
              <input className="inp" style={noUpper} inputMode="numeric" autoComplete="off"
                placeholder="000000" maxLength={10} value={matFin}
                onChange={(e) => { setMatFin(e.target.value); setBusca(null); setBuscaMsg(''); }}
                onKeyDown={(e) => { if (e.key === 'Enter') (document.getElementById('codFin') as HTMLInputElement)?.focus(); }} />
            </label>
            <label className="fld">
              <span className="lbl">Código de acesso</span>
              <input id="codFin" className="inp" style={noUpper} type="password" inputMode="numeric" autoComplete="off"
                placeholder="••••" maxLength={8} value={codFin}
                onChange={(e) => { setCodFin(e.target.value); setBusca(null); setBuscaMsg(''); }}
                onKeyDown={(e) => { if (e.key === 'Enter') onBuscar(); }} />
            </label>
            <button className="btn blue" disabled={busyFin} onClick={onBuscar}>🔍 {busyFin ? 'Buscando…' : 'Buscar minha devolução'}</button>
            <div className="results">
              {buscaMsg && <div className="res-empty">{buscaMsg}</div>}
              {busca && (
                <>
                  <div className="res-row">
                    <div>
                      <div className="ped mono">{busca.ativa.pedido}</div>
                      <div className="meta">Início {hhmm(busca.ativa.inicio)} · {durTxt(now - busca.ativa.inicio)}</div>
                    </div>
                    <div className="grow" />
                    <button className="btn-fin" disabled={busyFin} onClick={onFinalizar}>✓ Finalizar</button>
                  </div>
                  {busca.ativa.itens.length === 0 && (
                    <div className="res-empty">As peças deste pedido não estão mais livres. Finalize para encerrar.</div>
                  )}
                  {busca.ativa.itens.map((p) => (
                    <div className="peca" key={p.id}>
                      <div className="peca-top">
                        <div className="peca-desc">
                          <b>{p.ref || p.codprod}</b> <span className="meta">{p.codprod} · {p.marca} · {p.armazem}</span>
                          <div>{p.descr}</div>
                          {p.reservada_por && <div className="peca-res">Reservada pelo pedido {p.reservada_por}: a reserva continua, agora na prateleira.</div>}
                        </div>
                        <label>
                          <span className="lbl">Qtd (de {num(p.qtd)})</span>
                          <input className="inp min" inputMode="numeric" maxLength={6} value={conf[p.id]?.qtd ?? ''}
                            onChange={(e) => mudarConf(p.id, { qtd: e.target.value.replace(/\D/g, '') })} />
                        </label>
                      </div>
                      <label>
                        <span className="lbl">Localização onde guardou</span>
                        <input className="inp min loc" maxLength={15} autoComplete="off" placeholder="Sem localização"
                          value={conf[p.id]?.local ?? ''}
                          onChange={(e) => mudarConf(p.id, { local: e.target.value.toUpperCase() })} />
                      </label>
                      {p.locais.length > 1 && (
                        <div className="locais">
                          {p.locais.slice(0, 8).map((l, i) => (
                            <button key={`${l}-${i}`} type="button" className={l === conf[p.id]?.local ? 'on' : ''}
                              onClick={() => mudarConf(p.id, { local: l })}>{l}</button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                  {busca.ativa.itens.length > 0 && (
                    <div className="meta">{num(totalConf)} peça(s) voltam para a prateleira. Use 0 para deixar a peça na expedição.</div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* AGUARDANDO + EM DEVOLUÇÃO · 3ª coluna, toda a vertical */}
          <div className="card panelcard a-emsep">
            <div className="panel-head">
              <h2>Aguardando devolução</h2>
              <span className="count-pill">{aguardando.length}</span>
            </div>
            {aguardando.some((a) => a.atrasada) && (
              <div className="alerta" role="status">
                {aguardando.filter((a) => a.atrasada).length} pedido(s) com peça parada há mais de {diasAlerta} dias.
              </div>
            )}
            <div className="tablewrap">
              <table>
                <thead><tr><th>Pedido</th><th>Peças</th><th>Motivo</th><th>Parada há</th></tr></thead>
                <tbody>
                  {aguardando.length === 0 ? (
                    <tr className="empty-row"><td colSpan={4}>Nenhuma peça para devolver.</td></tr>
                  ) : aguardando.map((a) => (
                    <tr key={a.codvenda} className={a.atrasada ? 'atrasada' : ''}>
                      <td className="ped-cell">
                        <button type="button" className="ped-link" title="Usar este pedido em Iniciar Devolução"
                          onClick={() => { setPedIni(a.pedido); document.getElementById('matIni')?.focus(); }}>{a.pedido}</button>
                      </td>
                      <td className="t-num">{num(a.pecas)}</td>
                      <td>{a.motivo || '—'}</td>
                      <td className="t-num">{a.dias ? `${a.dias} dia(s)` : 'hoje'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="panel-head sep2">
              <h2>Em devolução agora</h2>
              <span className="count-pill">{emDev.length}</span>
            </div>
            <div className="tablewrap">
              <table>
                <thead><tr><th>Funcionário</th><th>Pedido</th><th>Início</th><th>Tempo</th><th>Status</th></tr></thead>
                <tbody>
                  {emDev.length === 0 ? (
                    <tr className="empty-row"><td colSpan={5}>Nenhuma devolução em andamento.</td></tr>
                  ) : emDev.map((r) => (
                    <tr className="prog" key={r.id}>
                      <td className="sep-name">{r.nome}</td>
                      <td className="ped-cell">{r.pedido}</td>
                      <td className="t-num">{hhmm(r.inicio)}</td>
                      <td className="t-num">{durTxt(now - r.inicio)}</td>
                      <td><span className="stdot"><span className="dot" />EM DEVOLUÇÃO</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* DEVOLVIDAS HOJE · abaixo das duas colunas, colapsada */}
          <div className={'done-block a-done' + (doneOpen ? ' open' : '')}>
            <button className="done-toggle" onClick={() => setDoneOpen(!doneOpen)}>
              Devolvidas hoje <span className="count-pill done">{finalizadas.length}</span>
              <span className="caret">▼</span>
            </button>
            <div className="done-panel">
              <div className="tablewrap">
                <table>
                  <thead><tr><th>Funcionário</th><th>Pedido</th><th>Peças</th><th>Início</th><th>Fim</th><th>Duração</th><th>Status</th></tr></thead>
                  <tbody>
                    {finalizadas.length === 0 ? (
                      <tr className="empty-row"><td colSpan={7}>Nenhuma devolução hoje.</td></tr>
                    ) : finalizadas.map((r) => (
                      <tr key={r.id}>
                        <td className="sep-name">{r.nome}</td>
                        <td className="ped-cell">{r.pedido}</td>
                        <td className="t-num">{num(r.pecas)}</td>
                        <td className="t-num">{hhmm(r.inicio)}</td>
                        <td className="t-num">{hhmm(r.fim)}</td>
                        <td className="t-num">{durTxt(r.fim - r.inicio)}</td>
                        <td><span className="st-done">✓ Devolvida</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* MODAL primeiro acesso */}
      {modal && (
        <div className="modal-bg open" onClick={(e) => { if (e.target === e.currentTarget) setModal(null); }}>
          <div className="modal">
            <div className="lock">🔒</div>
            <h3>Primeiro acesso</h3>
            <p>Olá, <b>{String(modal.nome).split(' ')[0]}</b>. Seu código ainda é igual à sua matrícula. Por segurança, crie um código pessoal para continuar.</p>
            <label className="fld"><span className="lbl">Novo código de acesso</span>
              <input className="inp" style={noUpper} type="password" inputMode="numeric" autoComplete="off" placeholder="••••" maxLength={8}
                value={modal.novo} onChange={(e) => setModal({ ...modal, novo: e.target.value, msg: '' })} /></label>
            <label className="fld"><span className="lbl">Confirmar código</span>
              <input className="inp" style={noUpper} type="password" inputMode="numeric" autoComplete="off" placeholder="••••" maxLength={8}
                value={modal.conf} onChange={(e) => setModal({ ...modal, conf: e.target.value, msg: '' })}
                onKeyDown={(e) => { if (e.key === 'Enter') salvarCodigo(); }} /></label>
            <div className="mc-msg">{modal.msg}</div>
            <div className="mc-actions">
              <button className="btn ghost" onClick={() => setModal(null)}>Cancelar</button>
              <button className="btn green" onClick={salvarCodigo}>Salvar e continuar</button>
            </div>
          </div>
        </div>
      )}

      {/* Peças do pedido iniciado: o que pegar na área de livres e onde guardar */}
      {iniciada && (
        <div className="modal-bg open">
          <div className="modal largo" role="dialog" aria-label="Peças a devolver">
            <h3>Pedido {iniciada.pedido}: peças a devolver</h3>
            <p>Pegue na área de livres da expedição, guarde na prateleira e depois use <b>Finalizar Devolução</b>.</p>
            <div className="tablewrap lista">
              <table>
                <thead><tr><th>Produto</th><th>Qtd</th><th>Localização</th></tr></thead>
                <tbody>
                  {iniciada.itens.map((p) => (
                    <tr key={p.id}>
                      <td className="quebra"><b>{p.ref || p.codprod}</b> <span className="t-num">{p.codprod}</span><div>{p.descr}</div></td>
                      <td className="ped-cell">{num(p.qtd)}</td>
                      <td className="quebra">{p.locais.join(' / ') || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mc-actions"><button className="btn green" autoFocus onClick={() => setIniciada(null)}>Entendi</button></div>
          </div>
        </div>
      )}

      {toast && <div className={'toast show' + (toast.err ? ' err' : '')}>{toast.msg}</div>}

      {locked && (
        <FilialGate
          filiaisUrl="/api/conferencia/estacao/filiais"
          initialFilial={filial}
          titulo="Estação de Devolução"
          onUnlock={onUnlockFilial}
          codigoFilialFixo={codigoFilial}
        />
      )}

      <style jsx global>{`
        .sepk{ --bg:#e9eef3; --panel:#f7f9fb; --surface:#fff; --ink:#16222e; --muted:#5c6b7a; --faint:#8595a4;
          --line:#d3dce4; --line-strong:#bcc9d4; --primary:#2b558d; --primary-600:#1f4272; --primary-tint:#e8eff8;
          --start:#1d7a4d; --start-600:#166139; --start-tint:#e2f2ea; --amber:#b5730b; --amber-tint:#fbefdb;
          --danger:#b5321f; --shadow:0 1px 2px rgba(20,34,46,.06),0 6px 20px rgba(20,34,46,.06); --radius:14px;
          min-height:100vh; background:var(--bg); color:var(--ink);
          font-family:"Barlow","Segoe UI",system-ui,sans-serif; }
        .sepk[data-theme="dark"]{ --bg:#0e151c; --panel:#141d26; --surface:#18232e; --ink:#e7eef4; --muted:#9fb0bf;
          --faint:#6f8291; --line:#26333f; --line-strong:#33444f; --primary:#5b93d6; --primary-600:#7aabe6;
          --primary-tint:#17293c; --start:#3fb37a; --start-600:#5ac492; --start-tint:#123024; --amber:#e6a94b;
          --amber-tint:#33280f; --danger:#e0664f; --shadow:0 1px 2px rgba(0,0,0,.3),0 8px 26px rgba(0,0,0,.35); }
        .sepk *{ box-sizing:border-box; }
        .sepk .mono,.sepk .ped-cell,.sepk .inp,.sepk .clock,.sepk .t-num{ font-family:"IBM Plex Mono",ui-monospace,monospace; font-variant-numeric:tabular-nums; }
        .sepk .wrap{ max-width:1720px; margin:0 auto; padding:16px 22px 40px; }
        .sepk .bar{ display:flex; align-items:center; gap:16px; flex-wrap:wrap; padding:14px 20px;
          background:var(--surface); border:1px solid var(--line); border-radius:var(--radius); box-shadow:var(--shadow); }
        .sepk .brand{ display:flex; align-items:center; gap:11px; }
        .sepk .logo{ width:38px; height:38px; color:var(--primary); }
        .sepk .t1{ font-weight:700; font-size:15px; letter-spacing:.14em; line-height:1; color:var(--primary); }
        .sepk .t2{ font-size:12px; color:var(--muted); }
        .sepk .htitle{ font-size:26px; font-weight:700; margin-left:4px; }
        .sepk .spacer{ flex:1; }
        .sepk .chip{ display:inline-flex; align-items:center; gap:7px; padding:7px 12px; border-radius:999px;
          background:var(--primary-tint); color:var(--primary-600); font-weight:600; font-size:13px; letter-spacing:.03em; }
        .sepk .chip .dot{ width:7px; height:7px; border-radius:50%; background:var(--primary); }
        .sepk .filsel{ display:inline-flex; align-items:center; gap:8px; padding:6px 10px 6px 12px; border-radius:999px;
          background:var(--primary-tint); border:1px solid transparent; }
        .sepk .filsel .dot{ width:7px; height:7px; border-radius:50%; background:var(--primary); }
        .sepk .filsel select{ border:none; background:transparent; color:var(--primary-600); font-weight:700; font-size:14px;
          letter-spacing:.03em; cursor:pointer; outline:none; font-family:inherit; padding-right:2px; }
        .sepk .filsel select option{ color:#16222e; }
        .sepk .trocar-filial{ height:34px; padding:0 12px; border-radius:9px; border:1px solid var(--line-strong);
          background:transparent; color:var(--muted); font-weight:600; font-size:13px; cursor:pointer;
          font-family:"Barlow Semi Condensed",sans-serif; letter-spacing:.02em; }
        .sepk .trocar-filial:hover{ color:var(--ink); border-color:var(--primary); }
        .sepk .clock{ font-size:20px; font-weight:600; }
        .sepk .iconbtn{ width:40px; height:40px; border-radius:10px; border:1px solid var(--line-strong);
          background:var(--surface); color:var(--muted); cursor:pointer; font-size:18px; }
        .sepk .iconbtn:hover{ color:var(--ink); border-color:var(--primary); }
        .sepk .grid{ display:grid; grid-template-columns:minmax(300px,1fr) minmax(300px,1fr) minmax(420px,1.3fr);
          grid-template-areas:"iniciar finalizar emsep" "done done emsep"; gap:18px; margin-top:18px; align-items:start; }
        .sepk .a-iniciar{ grid-area:iniciar; } .sepk .a-finalizar{ grid-area:finalizar; }
        .sepk .a-done{ grid-area:done; align-self:start; } .sepk .a-emsep{ grid-area:emsep; align-self:stretch; }
        @media (max-width:1080px){ .sepk .grid{ grid-template-columns:minmax(0,1fr); grid-template-areas:"iniciar" "finalizar" "emsep" "done"; } }
        .sepk .card{ background:var(--surface); border:1px solid var(--line); border-radius:var(--radius); box-shadow:var(--shadow); padding:20px 20px 22px; }
        .sepk .card.start{ border-top:3px solid var(--start); } .sepk .card.finish{ border-top:3px solid var(--primary); }
        .sepk .card h2{ margin:0 0 3px; font-size:20px; font-weight:700; display:flex; align-items:center; gap:9px; }
        .sepk .card .sub{ margin:0 0 18px; color:var(--muted); font-size:13.5px; }
        .sepk .badge-n{ width:26px; height:26px; border-radius:8px; display:grid; place-items:center; font-size:14px; font-weight:700; color:#fff; }
        .sepk .start .badge-n{ background:var(--start); } .sepk .finish .badge-n{ background:var(--primary); }
        .sepk label.fld{ display:block; margin-bottom:15px; }
        .sepk .lbl{ display:block; font-size:12px; font-weight:600; letter-spacing:.06em; text-transform:uppercase; color:var(--muted); margin-bottom:6px; }
        .sepk .inp{ width:100%; height:56px; padding:0 15px; border-radius:11px; border:1.5px solid var(--line-strong);
          background:var(--panel); color:var(--ink); font-size:23px; font-weight:600; letter-spacing:.18em; outline:none; }
        .sepk .inp::placeholder{ color:var(--faint); font-weight:500; letter-spacing:.02em; }
        .sepk .inp:focus{ border-color:var(--primary); background:var(--surface); box-shadow:0 0 0 4px var(--primary-tint); }
        .sepk .btn{ width:100%; height:58px; border-radius:12px; border:none; cursor:pointer; font-size:20px; font-weight:700;
          letter-spacing:.02em; color:#fff; display:flex; align-items:center; justify-content:center; gap:9px; }
        .sepk .btn:disabled{ opacity:.6; cursor:default; }
        .sepk .btn.green{ background:var(--start); } .sepk .btn.blue{ background:var(--primary); }
        .sepk .results{ margin-top:14px; display:flex; flex-direction:column; gap:9px; }
        .sepk .res-empty{ font-size:14px; color:var(--muted); padding:13px; border:1px dashed var(--line-strong); border-radius:10px; text-align:center; }
        .sepk .res-row{ display:flex; align-items:center; gap:12px; padding:12px 14px; border:1px solid var(--line); border-radius:11px; background:var(--panel); }
        .sepk .res-row .ped{ font-size:20px; font-weight:600; } .sepk .res-row .meta{ font-size:12.5px; color:var(--muted); } .sepk .res-row .grow{ flex:1; }
        .sepk .btn-fin{ height:44px; padding:0 18px; border-radius:9px; border:none; cursor:pointer; background:var(--primary); color:#fff; font-weight:700; font-size:15px; }
        .sepk .meta{ font-size:12.5px; color:var(--muted); font-weight:400; }
        .sepk .peca{ border:1px solid var(--line); border-radius:11px; padding:12px 14px; font-size:14px; }
        .sepk .peca-top{ display:flex; gap:12px; justify-content:space-between; margin-bottom:10px; }
        .sepk .peca-desc{ min-width:0; overflow-wrap:anywhere; }
        .sepk .peca-res{ margin-top:4px; font-size:12.5px; font-weight:600; color:var(--primary-600); }
        .sepk .inp.min{ height:44px; width:96px; font-size:18px; padding:0 10px; letter-spacing:.04em; }
        .sepk .inp.min.loc{ width:100%; }
        .sepk .locais{ display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; }
        .sepk .locais button{ min-height:32px; padding:0 10px; border-radius:8px; border:1px solid var(--line-strong);
          background:transparent; color:var(--ink); font-size:13px; cursor:pointer; }
        .sepk .locais button.on{ background:var(--primary); border-color:var(--primary); color:#fff; }
        .sepk .alerta{ margin:-4px 0 12px; padding:9px 12px; border-radius:9px; font-size:13.5px; font-weight:600;
          color:var(--amber); background:var(--amber-tint); }
        .sepk .ped-link{ border:none; background:none; padding:0; font:inherit; color:var(--primary); cursor:pointer; text-decoration:underline; }
        .sepk tbody tr.atrasada td:first-child{ border-left:3px solid var(--danger); }
        .sepk tbody tr.atrasada td:last-child{ color:var(--danger); font-weight:700; }
        .sepk .panel-head.sep2{ margin-top:18px; padding-top:18px; border-top:1px solid var(--line); }
        .sepk .modal.largo{ width:680px; } .sepk .modal .lista{ max-height:55vh; overflow:auto; margin-bottom:16px; }
        .sepk td.quebra{ white-space:normal; }
        .sepk .panelcard{ display:flex; flex-direction:column; height:100%; min-height:520px; }
        .sepk .panelcard .tablewrap{ flex:1; overflow:auto; }
        .sepk .panel-head{ display:flex; align-items:center; gap:10px; margin-bottom:14px; }
        .sepk .panel-head h2{ margin:0; font-size:20px; font-weight:700; }
        .sepk .count-pill{ font-size:13px; font-weight:700; color:var(--amber); background:var(--amber-tint); padding:3px 10px; border-radius:999px; }
        .sepk .count-pill.done{ color:var(--start-600); background:var(--start-tint); }
        .sepk .tablewrap{ overflow-x:auto; }
        .sepk table{ width:100%; border-collapse:collapse; }
        .sepk thead th{ text-align:left; font-size:11px; font-weight:700; letter-spacing:.06em; text-transform:uppercase; color:var(--faint); padding:8px 10px; border-bottom:1px solid var(--line); white-space:nowrap; }
        .sepk tbody td{ padding:11px 10px; border-bottom:1px solid var(--line); font-size:14px; white-space:nowrap; }
        .sepk tbody tr:last-child td{ border-bottom:none; }
        .sepk tbody tr.prog td:first-child{ border-left:3px solid var(--amber); }
        .sepk .sep-name{ font-weight:600; }
        .sepk .ped-cell{ font-weight:600; font-size:15.5px; }
        .sepk .t-num{ color:var(--muted); }
        .sepk .stdot{ display:inline-flex; align-items:center; gap:6px; font-weight:700; font-size:11.5px; color:var(--amber); }
        .sepk .stdot .dot{ width:8px; height:8px; border-radius:50%; background:var(--amber); animation:sepkpulse 1.4s infinite; }
        @keyframes sepkpulse{ 0%,100%{opacity:1} 50%{opacity:.3} }
        .sepk .empty-row td{ color:var(--muted); text-align:center; padding:24px; font-size:14px; border:none; }
        .sepk .done-block .done-toggle{ display:flex; align-items:center; gap:12px; width:100%; cursor:pointer;
          background:var(--surface); border:1px solid var(--line); border-radius:var(--radius); box-shadow:var(--shadow);
          padding:15px 20px; color:var(--ink); font-size:19px; font-weight:700; }
        .sepk .done-block .done-toggle:hover{ border-color:var(--primary); }
        .sepk .done-block .caret{ margin-left:auto; color:var(--muted); font-size:14px; transition:.2s; }
        .sepk .done-block.open .caret{ transform:rotate(180deg); }
        .sepk .done-panel{ display:none; margin-top:12px; background:var(--surface); border:1px solid var(--line); border-radius:var(--radius); box-shadow:var(--shadow); }
        .sepk .done-block.open .done-panel{ display:block; }
        .sepk .done-panel thead th{ padding:14px 16px; } .sepk .done-panel tbody td{ padding:13px 16px; font-size:15px; }
        .sepk .st-done{ display:inline-flex; align-items:center; gap:6px; font-weight:700; font-size:12.5px; color:var(--start-600); background:var(--start-tint); padding:5px 11px; border-radius:999px; }
        .sepk .modal-bg{ position:fixed; inset:0; background:rgba(8,14,20,.58); display:flex; align-items:center; justify-content:center; z-index:60; padding:20px; }
        .sepk .modal{ background:var(--surface); border:1px solid var(--line); border-radius:16px; box-shadow:var(--shadow); padding:26px; width:430px; max-width:100%; }
        .sepk .modal .lock{ width:44px; height:44px; border-radius:12px; background:var(--start-tint); color:var(--start-600); display:grid; place-items:center; font-size:22px; margin-bottom:12px; }
        .sepk .modal h3{ margin:0 0 6px; font-size:22px; font-weight:700; }
        .sepk .modal p{ margin:0 0 18px; color:var(--muted); font-size:14px; } .sepk .modal p b{ color:var(--ink); }
        .sepk .mc-msg{ min-height:20px; color:var(--danger); font-weight:600; font-size:13px; margin:2px 0 10px; }
        .sepk .mc-actions{ display:flex; gap:10px; } .sepk .mc-actions .btn{ height:52px; font-size:17px; }
        .sepk .btn.ghost{ background:transparent; color:var(--muted); border:1.5px solid var(--line-strong); }
        .sepk .toast{ position:fixed; left:50%; bottom:26px; transform:translateX(-50%); background:var(--ink); color:var(--bg);
          padding:13px 20px; border-radius:11px; font-weight:600; font-size:15px; box-shadow:var(--shadow); z-index:70; max-width:90vw; text-align:center; }
        .sepk .toast.err{ background:var(--danger); color:#fff; }
      `}</style>
    </div>
  );
}
