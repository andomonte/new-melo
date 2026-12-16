// Portal do Cliente — Entrar e "Esqueci a senha".
import { useRouter } from 'next/router';
import { useState, type FormEvent } from 'react';
import { Base, Logo } from './Casca';
import s from './portal.module.css';
import { api } from './util';

/** Só volta para dentro do portal: nunca para um endereço de fora. */
export const destinoSeguro = (v: unknown) =>
  typeof v === 'string' && /^\/portal(\/(comprar|pedidos|financeiro))?(\?[^#\\]*)?$/.test(v) ? v : '/portal';

export default function Entrar() {
  const router = useRouter();
  const [usuario, setUsuario] = useState('');
  const [senha, setSenha] = useState('');
  const [manter, setManter] = useState(false);
  const [esqueci, setEsqueci] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const [erro, setErro] = useState('');
  const [indo, setIndo] = useState(false);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setErro('');
    setIndo(true);
    try {
      if (esqueci) {
        await api('senha', { metodo: 'POST', corpo: { usuario }, publica: true });
        setEnviado(true);
      } else {
        const r = await api('entrar', { metodo: 'POST', corpo: { usuario, senha, manter }, publica: true });
        const volta = destinoSeguro(router.query.volta);
        await router.push(r.entrou ? volta : { pathname: '/portal/verificar', query: { volta } });
        return;
      }
    } catch (x: any) {
      setErro(x.message);
    }
    setIndo(false);
  };
  const trocar = (v: boolean) => {
    setEsqueci(v);
    setEnviado(false);
    setErro('');
  };

  return (
    <Base titulo="Entrar">
      <div className={s.entrada}>
        <section className={s.painel}>
          <div className={s.painelMarca}><Logo branco />Portal do Cliente</div>
          <h1>Compre, acompanhe pedidos e baixe seus boletos sem depender de ligação.</h1>
          <p>Acesso liberado pela Melo para clientes cadastrados. Os preços, prazos e limites são os mesmos combinados com o seu vendedor.</p>
          <ul>
            <li>Pedidos com a sua tabela de preço e as suas condições de pagamento</li>
            <li>Situação de cada pedido: recebido, liberado, em separação, faturado</li>
            <li>Boletos em aberto, segunda via, notas fiscais e XML</li>
          </ul>
        </section>
        <section className={s.lado}>
          <form className={`${s.cartao} ${s.caixa}`} onSubmit={enviar}>
            <h2>{esqueci ? 'Esqueci a senha' : 'Entrar'}</h2>
            <p className={s.sub}>
              {esqueci ? 'Enviamos um link para o e-mail do seu acesso.' : 'Use o CNPJ ou CPF da sua empresa (ou o seu e-mail) e a senha que você criou.'}
            </p>
            {enviado ? (
              <div className={s.sucesso} role="status">
                Se houver um acesso com estes dados, o link chega em alguns minutos. Ele vale 1 hora. Veja também a caixa de spam.
              </div>
            ) : (
              <>
                <label className={s.campo}>CNPJ / CPF ou e-mail
                  <input type="text" name="usuario" autoComplete="username" value={usuario} onChange={(e) => setUsuario(e.target.value)} required maxLength={120} />
                </label>
                {!esqueci && (
                  <>
                    <label className={s.campo}>Senha
                      <input type="password" name="senha" autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} required maxLength={72} />
                    </label>
                    <div className={s.entre}>
                      <label className={s.marcar}><input type="checkbox" checked={manter} onChange={(e) => setManter(e.target.checked)} /> Manter conectado</label>
                      <button type="button" className={s.elo} onClick={() => trocar(true)}>Esqueci a senha</button>
                    </div>
                  </>
                )}
                {erro && <div className={s.erro} role="alert">{erro}</div>}
                <button type="submit" className={s.botao} disabled={indo}>{indo ? 'Aguarde…' : esqueci ? 'Enviar link' : 'Entrar'}</button>
              </>
            )}
            {esqueci ? (
              <button type="button" className={s.elo} onClick={() => trocar(false)}>Voltar para entrar</button>
            ) : (
              <>
                <div className={s.info}><b>Ainda não tem acesso?</b> O portal é por convite: a Melo envia um link para o e-mail da sua empresa. Fale com o seu vendedor.</div>
                <p className={s.mini}>Depois de 5 tentativas erradas o acesso fica bloqueado por 15 minutos.</p>
              </>
            )}
          </form>
        </section>
      </div>
    </Base>
  );
}
