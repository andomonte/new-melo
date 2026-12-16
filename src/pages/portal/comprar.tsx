import Casca from '@/components/portal/Casca';
import Comprar from '@/components/portal/Comprar';
import { temaClaro } from '@/components/portal/pagina';

const Pagina = () => <Casca titulo="Comprar"><Comprar /></Casca>;
export default temaClaro(Pagina);
