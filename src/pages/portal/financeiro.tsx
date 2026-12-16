import Casca from '@/components/portal/Casca';
import Financeiro from '@/components/portal/Financeiro';
import { temaClaro } from '@/components/portal/pagina';

const Pagina = () => <Casca titulo="Financeiro"><Financeiro /></Casca>;
export default temaClaro(Pagina);
