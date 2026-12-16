import Casca from '@/components/portal/Casca';
import Pedidos from '@/components/portal/Pedidos';
import { temaClaro } from '@/components/portal/pagina';

const Pagina = () => <Casca titulo="Meus pedidos"><Pedidos /></Casca>;
export default temaClaro(Pagina);
