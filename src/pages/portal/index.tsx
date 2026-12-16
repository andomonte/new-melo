import Casca from '@/components/portal/Casca';
import Inicio from '@/components/portal/Inicio';
import { temaClaro } from '@/components/portal/pagina';

const Pagina = () => <Casca titulo="Início"><Inicio /></Casca>;
export default temaClaro(Pagina);
