import s from './portal.module.css';

const COR: Record<number, string> = { [-1]: '', 0: s.tagAzul, 1: s.tagRoxo, 2: s.tagAmbar, 3: s.tagVerde, 4: s.tagVerde };

export const TagPedido = ({ p }: { p: { etapa: number; situacao: string } }) => <span className={`${s.tag} ${COR[p.etapa] ?? ''}`}>{p.situacao}</span>;
