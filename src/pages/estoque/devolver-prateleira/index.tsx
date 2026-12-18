// A devolução passou para a Estação de Devolução (18/12/2026). Este endereço só leva até lá.
import type { GetServerSideProps } from 'next';

export const getServerSideProps: GetServerSideProps = async () => ({
  redirect: { destination: '/devolucao-estacao', permanent: false },
});

export default function DevolverPrateleiraRedirect() {
  return null;
}
