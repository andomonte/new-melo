// Portal do Cliente — ativar o convite (criar a senha) e criar nova senha pelo link do e-mail.
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useEffect, useState, type FormEvent } from 'react';
import { Base, Logo } from './Casca';
import s from './portal.module.css';
import { api } from './util';

type Dados = { valido: boolean; empresa: string; documento: string; codcli: string; email: string; venceEm: string };
const Topo = () => (
  <header className={s.barraTopo}><div><Logo /><span>Portal do Cliente</span></div><Link href="/portal/entrar">Ir para entrar</Link></header>
);

const Termos = () => (
  <div className={s.termos} tabIndex={0} aria-label="Termos de uso e privacidade">
    <p><b>Uso do portal.</b> O acesso é pessoal e foi dado a você para agir em nome da empresa do convite. Não compartilhe a senha nem o código de verificação. Pedidos enviados com o seu acesso valem como pedidos da empresa.</p>
    <p><b>Pedidos.</b> Preços, prazos, limites e promoções são os do seu cadastro na Melo no momento do envio. O pedido está sujeito à disponibilidade de estoque e à liberação do Financeiro.</p>
    <p><b>Dados pessoais (LGPD).</b> Usamos o seu nome, telefone e e-mail para criar o acesso, confirmar a sua identidade, atender os pedidos e avisar sobre eles. Registramos data, endereço de internet e ações no portal para segurança. Os dados ficam guardados enquanto o acesso existir e pelo prazo que a lei exigir, e não são vendidos a terceiros.</p>
    <p><b>Seus direitos.</b> Você pode pedir para ver, corrigir ou apagar os seus dados, ou encerrar o acesso, falando com a Melo.</p>
  </div>
);

export default function Convite() {
  const router = useRouter();
  const token = typeof router.query.token === 'string' ? router.query.token : '';
  const [dados, setDados] = useState<Dados | null>(null);
  const [f, setF] = useState({ nome: '', telefone: '', senha: '', senha2: '', termos: false });
  const [verTermos, setVerTermos] = useState(false);
  const [enviado, setEnviado] = useState('');
  const [erro, setErro] = useState('');
  const [indo, setIndo] = useState(false);
  const campo = (k: 'nome' | 'telefone' | 'senha' | 'senha2') => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }) });

  useEffect(() => {
    if (!token) return;
    api<Dados>('convite', { metodo: 'POST', corpo: { token }, publica: true }).then(setDados).catch((x) => setErro(x.message));
  }, [token]);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setErro('');
    setIndo(true);
    try {
      const r = await api('convite', { metodo: 'PUT', corpo: { token, ...f }, publica: true });
      setEnviado(r.email);
    } catch (x: any) {
      setErro(x.message);
      if (x.status === 410) setDados({ valido: false } as Dados);
    }
    setIndo(false);
  };

  return (
    <Base titulo="Ativar convite">
      <Topo />
      <div className={s.convite}>
        <div>
          {enviado ? (
            <div className={s.sucesso} role="status">
              <b style={{ fontSize: 18, display: 'block' }}>Senha criada. Agora é com a Melo.</b>
              Avisaremos em {enviado} quando o acesso for liberado. Depois é só entrar com o e-mail (ou CNPJ) e a senha.
            </div>
          ) : !dados ? (
            erro ? <div className={s.erro} role="alert">{erro}</div> : <div className={s.carregando}>Conferindo o convite…</div>
          ) : !dados.valido ? (
            <div className={s.aviso} role="alert">
              <b style={{ fontSize: 18, display: 'block' }}>Este link não vale mais</b>
              O convite venceu ou já foi usado. Peça um novo convite ao seu vendedor ou à Melo. Se você já criou a senha, é só <Link href="/portal/entrar">entrar</Link>.
            </div>
          ) : (
            <form className={`${s.cartao} ${s.form}`} onSubmit={enviar}>
              <div>
                <span className={`${s.tag} ${s.tagVerde}`}>Convite da Melo · válido até {dados.venceEm}</span>
                <h1 style={{ margin: '12px 0 6px' }}>Ative o acesso da sua empresa</h1>
                <p className={s.sub}>Confira os dados e crie a sua senha. Depois a Melo libera o acesso e avisa por e-mail.</p>
              </div>
              <div className={`${s.dados} ${s.grade2}`}>
                <div><span>Empresa</span><br /><b>{dados.empresa}</b></div>
                <div><span>CNPJ / CPF</span><br /><b>{dados.documento}</b></div>
                <div><span>Código de cliente</span><br /><b>{dados.codcli}</b></div>
                <span className={s.inteira}>Dados do seu cadastro na Melo. Algo errado? Fale com o seu vendedor antes de continuar.</span>
              </div>
              <div className={s.grade2}>
                <h3 className={s.inteira}>Quem vai usar o portal</h3>
                <label className={s.campo}>Seu nome *<input type="text" autoComplete="name" required maxLength={80} {...campo('nome')} /></label>
                <label className={s.campo}>Telefone / WhatsApp *<input type="tel" autoComplete="tel" required maxLength={20} {...campo('telefone')} /></label>
                <label className={`${s.campo} ${s.inteira}`}>E-mail (o que recebeu o convite, confirmado pelo link)<input type="email" value={dados.email} readOnly autoComplete="username" /></label>
                <label className={s.campo}>Crie sua senha *<input type="password" autoComplete="new-password" required minLength={8} maxLength={72} {...campo('senha')} /></label>
                <label className={s.campo}>Repita a senha *<input type="password" autoComplete="new-password" required minLength={8} maxLength={72} {...campo('senha2')} /></label>
                <span className={`${s.mini} ${s.inteira}`}>Mínimo de 8 caracteres, com letras e números. Ela só passa a funcionar quando a Melo liberar o acesso. O código de verificação do login chega neste e-mail.</span>
              </div>
              <div style={{ display: 'grid', gap: 10 }}>
                <label className={s.marcar}><input type="checkbox" checked={f.termos} onChange={(e) => setF({ ...f, termos: e.target.checked })} /> Li e aceito os termos de uso do portal e o tratamento dos dados conforme a LGPD.</label>
                <button type="button" className={s.elo} onClick={() => setVerTermos(!verTermos)} aria-expanded={verTermos}>{verTermos ? 'Fechar os termos' : 'Ler os termos'}</button>
                {verTermos && <Termos />}
              </div>
              {erro && <div className={s.erro} role="alert">{erro}</div>}
              <div className={s.acoes} style={{ alignItems: 'center' }}>
                <button type="submit" className={s.botao} disabled={indo}>{indo ? 'Criando…' : 'Criar senha e pedir liberação'}</button>
                <span className={s.mini}>O link funciona uma vez só.</span>
              </div>
            </form>
          )}
        </div>
        <aside className={s.cartao}>
          <h2 style={{ fontSize: 17 }}>Como funciona</h2>
          <div className={s.passo}><i>1</i><div><b>A Melo convida</b><br /><span className={s.mini}>Você recebe por e-mail um link só seu, válido por 7 dias.</span></div></div>
          <div className={s.passo}><i>2</i><div><b>Você cria a senha</b><br /><span className={s.mini}>Os dados da empresa já vêm do seu cadastro.</span></div></div>
          <div className={s.passo}><i>3</i><div><b>A Melo libera</b><br /><span className={s.mini}>Você recebe o aviso e já pode comprar, acompanhar pedidos e baixar boletos.</span></div></div>
        </aside>
      </div>
    </Base>
  );
}

/** Link de "Esqueci a senha". */
export function NovaSenha() {
  const router = useRouter();
  const [senha, setSenha] = useState('');
  const [senha2, setSenha2] = useState('');
  const [erro, setErro] = useState('');
  const [pronto, setPronto] = useState(false);
  const [indo, setIndo] = useState(false);
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setErro('');
    setIndo(true);
    try {
      await api('senha', { metodo: 'PUT', corpo: { token: router.query.token, senha, senha2 }, publica: true });
      setPronto(true);
    } catch (x: any) {
      setErro(x.message);
    }
    setIndo(false);
  };
  return (
    <Base titulo="Nova senha">
      <Topo />
      <div className={s.centro}>
        <form className={`${s.cartao} ${s.caixa}`} onSubmit={enviar}>
          <h1 style={{ fontSize: 24 }}>Crie a nova senha</h1>
          {pronto ? (
            <>
              <div className={s.sucesso} role="status">Senha trocada. Nos outros computadores será preciso entrar de novo.</div>
              <Link href="/portal/entrar" className={s.botao}>Entrar</Link>
            </>
          ) : (
            <>
              <label className={s.campo}>Nova senha<input type="password" autoComplete="new-password" required minLength={8} maxLength={72} value={senha} onChange={(e) => setSenha(e.target.value)} /></label>
              <label className={s.campo}>Repita a senha<input type="password" autoComplete="new-password" required minLength={8} maxLength={72} value={senha2} onChange={(e) => setSenha2(e.target.value)} /></label>
              <span className={s.mini}>Mínimo de 8 caracteres, com letras e números.</span>
              {erro && <div className={s.erro} role="alert">{erro}</div>}
              <button type="submit" className={s.botao} disabled={indo}>{indo ? 'Salvando…' : 'Salvar nova senha'}</button>
            </>
          )}
        </form>
      </div>
    </Base>
  );
}
