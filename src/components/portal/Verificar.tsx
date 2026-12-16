// Portal do Cliente — verificação em duas etapas (código de 6 dígitos por e-mail).
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Base, Logo } from './Casca';
import { destinoSeguro } from './Entrar';
import s from './portal.module.css';
import { api } from './util';

const VAZIO = ['', '', '', '', '', ''];

export default function Verificar() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [falta, setFalta] = useState(0);
  const [dig, setDig] = useState(VAZIO);
  const [confiar, setConfiar] = useState(true);
  const [ajuda, setAjuda] = useState(false);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [venceu, setVenceu] = useState(false);
  const [indo, setIndo] = useState(false);
  const caixas = useRef<(HTMLInputElement | null)[]>([]);

  const falhou = useCallback((x: any) => {
    setErro(x.message);
    if (x.status === 401 && /venceu/.test(x.message)) setVenceu(true);
    if (x.dados?.reenviarEm) setFalta(x.dados.reenviarEm);
  }, []);

  useEffect(() => {
    api('verificar', { publica: true })
      .then((d) => {
        setEmail(d.email);
        setFalta(d.reenviarEm);
        caixas.current[0]?.focus();
      })
      .catch(falhou);
  }, [falhou]);

  useEffect(() => {
    if (falta <= 0) return;
    const t = setTimeout(() => setFalta((f) => f - 1), 1000);
    return () => clearTimeout(t);
  }, [falta]);

  const digitar = (i: number, v: string) => {
    const nums = v.replace(/\D/g, '');
    if (!nums && v) return;
    const n = [...dig];
    if (!nums) n[i] = '';
    else nums.slice(0, 6 - i).split('').forEach((c, k) => { n[i + k] = c; }); // aceita colar o código inteiro
    setDig(n);
    if (nums) caixas.current[Math.min(5, i + nums.length)]?.focus();
  };

  const confirmar = async () => {
    setErro('');
    setAviso('');
    setIndo(true);
    try {
      await api('verificar', { metodo: 'POST', corpo: { codigo: dig.join(''), confiar }, publica: true });
      await router.push(destinoSeguro(router.query.volta));
    } catch (x: any) {
      falhou(x);
      setDig(VAZIO);
      setIndo(false);
      caixas.current[0]?.focus();
    }
  };
  const reenviar = async () => {
    setErro('');
    try {
      const d = await api('verificar', { metodo: 'PUT', publica: true });
      setFalta(d.reenviarEm);
      setDig(VAZIO);
      setAviso('Enviamos um código novo. O anterior não vale mais.');
    } catch (x: any) {
      falhou(x);
    }
  };

  return (
    <Base titulo="Verificação">
      <header className={s.barraTopo}><div><Logo /><span>Portal do Cliente</span></div></header>
      <div className={s.centro}>
        <form
          className={`${s.cartao} ${s.caixa}`}
          style={{ maxWidth: 530 }}
          onSubmit={(e) => { e.preventDefault(); if (dig.every(Boolean)) confirmar(); }}
        >
          <div>
            <h1 style={{ fontSize: 24 }}>Confirme que é você</h1>
            <p className={s.sub}>Falta o código de verificação.</p>
          </div>
          {venceu ? (
            <>
              <div className={s.aviso} role="alert">{erro}</div>
              <Link href="/portal/entrar" className={s.botao}>Voltar para entrar</Link>
            </>
          ) : (
            <>
              <fieldset style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
                <legend style={{ padding: 0 }}>Digite o código de 6 dígitos enviado para <b>{email || 'o seu e-mail'}</b></legend>
                <div className={s.digitos}>
                  {dig.map((d, i) => (
                    <input
                      key={i}
                      ref={(el) => { caixas.current[i] = el; }}
                      type="text"
                      inputMode="numeric"
                      autoComplete={i === 0 ? 'one-time-code' : 'off'}
                      aria-label={`Dígito ${i + 1}`}
                      value={d}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => digitar(i, e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Backspace' && !d && i > 0) caixas.current[i - 1]?.focus(); }}
                    />
                  ))}
                </div>
                <span className={s.mini}>
                  Não chegou?{' '}
                  {falta > 0
                    ? `Reenviar em ${Math.floor(falta / 60)}:${String(falta % 60).padStart(2, '0')}`
                    : <button type="button" className={s.elo} onClick={reenviar}>Reenviar código</button>}
                  {' '}· veja também a caixa de spam
                </span>
              </fieldset>
              {aviso && <div className={s.sucesso} role="status">{aviso}</div>}
              {erro && <div className={s.erro} role="alert">{erro}</div>}
              <label className={s.marcar}><input type="checkbox" checked={confiar} onChange={(e) => setConfiar(e.target.checked)} /> Confiar neste computador por 30 dias (não pede o código de novo aqui)</label>
              <button type="submit" className={s.botao} disabled={indo || !dig.every(Boolean)}>{indo ? 'Conferindo…' : 'Confirmar e entrar'}</button>
              <div className={s.entre}>
                <Link href="/portal/entrar">Voltar</Link>
                <button type="button" className={s.elo} onClick={() => setAjuda(!ajuda)} aria-expanded={ajuda}>Não consigo receber o código</button>
              </div>
              {ajuda && <div className={s.info}>Confira a caixa de spam e espere alguns minutos. Se o e-mail mudou ou você não tem mais acesso a ele, fale com o seu vendedor: a Melo confirma os dados e envia um novo convite.</div>}
              <p className={s.mini}>O código vale 10 minutos e só uma vez. Depois de 5 códigos errados o acesso fica bloqueado por 15 minutos e a Melo é avisada.</p>
            </>
          )}
        </form>
      </div>
    </Base>
  );
}
