/** Foto do produto no portal: a mesma rota das fotos do cadastro, dentro de /api/portal. */
import arquivo from '@/pages/api/produtos/imagens/arquivo';

export const config = { api: { responseLimit: false } };
export default arquivo;
