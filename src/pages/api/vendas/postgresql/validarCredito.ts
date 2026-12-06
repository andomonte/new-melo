// API equivalente à REGRAS_VENDAS.SUBMETER_REGRA do Oracle
// Replica a lógica exata: STATUS_CLIENTE + SEM_LIMITE_FINANCEIRO
import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPoolFilial } from '@/lib/pg';
import { avaliarCreditoNaVenda, creditoVigente } from '@/lib/vendas/creditoTemporario';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { codcli, valorSolicitado, formaPagamento } = req.body;

  if (!codcli) {
    return res.status(400).json({ error: 'codcli obrigatório' });
  }

  const pool = await getPgPoolFilial(req);
  const client = await pool.connect();

  try {
    // 1. INICIALIZAR — carregar dados do cliente
    const cliRes = await client.query(
      `SELECT codcli, status, limite, debito, claspgto, atraso, tipo, uf, cpfcgc
       FROM dbclien WHERE codcli = $1`,
      [codcli],
    );

    if (cliRes.rowCount === 0) {
      return res.status(200).json({ passou: 'NOK', mensagem: 'CLIENTE NÃO ENCONTRADO' });
    }

    const cli = cliRes.rows[0];
    const claspgto = String(cli.claspgto || '').trim().toUpperCase();
    const limite = Number(cli.limite || 0);
    const debito = Number(cli.debito || 0);
    const tipo = String(cli.tipo || '').trim().toUpperCase(); // F=Física, J=Jurídica
    const ufCliente = String(cli.uf || '').trim().toUpperCase();
    const valor = Number(valorSolicitado || 0);
    const fp = String(formaPagamento || '').toUpperCase();

    // UF da empresa
    const empRes = await client.query('SELECT uf FROM dadosempresa LIMIT 1');
    const ufEmpresa = String(empRes.rows[0]?.uf || 'AM').trim().toUpperCase();

    // Crédito temporário (lib/vendas/creditoTemporario): vale até o fim do dia do vencimento.
    // TOTAL (Delphi): o crédito sozinho cobre a venda → libera atraso e falta de saldo.
    // DIFERENCA: saldo normal + crédito cobrem a venda e o atraso fica liberado.
    const cred = await creditoVigente(client, String(codcli));
    const creditoTemp = cred?.disponivel || 0;
    const avCredito = avaliarCreditoNaVenda(cred, limite - debito, valor);

    // Formas de pagamento que isentam verificação de crédito
    const fpNorm = fp.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const isCartao = fpNorm.substring(0, 17) === 'CARTAO DE CREDITO' || fpNorm.includes('CARTAO') && fpNorm.includes('CREDITO');
    const isAvista = fpNorm.includes('A VISTA') || fpNorm === 'PIX' || fpNorm.includes('DINHEIRO') || fpNorm.includes('DEBITO');
    const isentaCredito = isCartao || isAvista;

    // ========================================
    // 2. STATUS_CLIENTE — verificações de bloqueio
    // ========================================

    // claspgto = 'I' → CLIENTE INATIVO
    if (claspgto === 'I') {
      return res.status(200).json({
        passou: 'NOK',
        mensagem: 'CLIENTE INATIVO',
        status: 'Inativo',
      });
    }

    // claspgto = 'Z' → CLIENTE EM COBRANÇA JUDICIAL
    if (claspgto === 'Z') {
      // Mesmo sendo judicial, se tem crédito temporário suficiente, desbloqueia
      if (creditoTemp >= valor && valor > 0) {
        // Passa — crédito temporário cobre
      } else if (valor > 0 && creditoTemp > 0) {
        return res.status(200).json({
          passou: 'NOK',
          mensagem: `CLIENTE COM CREDITO TEMPORARIO INSUFICIENTE. DISPONÍVEL: R$ ${creditoTemp.toFixed(2)}`,
          status: 'Cobrança Judicial',
        });
      } else {
        return res.status(200).json({
          passou: 'NOK',
          mensagem: 'CLIENTE EM COBRANÇA JUDICIAL',
          status: 'Cobrança Judicial',
        });
      }
    }

    // claspgto = 'B' → CLIENTE BLOQUEADO
    if (claspgto === 'B') {
      return res.status(200).json({
        passou: 'NOK',
        mensagem: 'CLIENTE BLOQUEADO — CONSULTE O SETOR DE COBRANÇA',
        status: 'Bloqueado',
        claspgto,
      });
    }

    // Pessoa física de outro estado
    if (tipo === 'F' && ufCliente && ufCliente !== ufEmpresa) {
      return res.status(200).json({
        passou: 'NOK',
        mensagem: 'CLIENTE PESSOA FÍSICA DE OUTRO ESTADO',
        status: 'Bloqueado',
      });
    }

    // Classe V/D = à vista obrigatório — não verifica crédito
    if (claspgto === 'V' || claspgto === 'D') {
      return res.status(200).json({
        passou: 'OK',
        mensagem: '',
        status: 'Somente à vista',
        claspgto,
      });
    }

    // ========================================
    // 3. SEM_LIMITE_FINANCEIRO — verificação de crédito
    // ========================================

    // Títulos atrasados (CLIENTE.VER_CONTASR_ATRASO)
    const atrasoRes = await client.query(
      `SELECT COUNT(*) as qtd,
              MAX(EXTRACT(DAY FROM NOW() - dt_venc))::int as dias_atraso
       FROM dbreceb
       WHERE codcli = $1
         AND dt_venc < NOW()
         AND COALESCE(rec, 'N') != 'S'
         AND COALESCE(cancel, 'N') != 'S'`,
      [codcli],
    );
    const temTituloAtrasado = Number(atrasoRes.rows[0]?.qtd || 0) > 0;
    const diasAtraso = Number(atrasoRes.rows[0]?.dias_atraso || 0);

    if (temTituloAtrasado && !isentaCredito) {
      // Títulos atrasados bloqueiam venda a prazo, mas à vista/cartão pode vender
      if (avCredito.liberaAtraso) {
        // Passa — crédito temporário liberado pelo Financeiro
      } else {
        return res.status(200).json({
          passou: 'NOK',
          mensagem: `CLIENTE COM TÍTULO(S) EM ATRASO HÁ ${diasAtraso} DIA(S). Solicite regularização ao setor de cobrança ou crédito temporário.`,
          status: 'Títulos Atrasados',
          diasAtraso,
          claspgto,
        });
      }
    }

    // Crédito insuficiente (limite - debito < valor)
    // Só verifica se NÃO é à vista, cartão ou depósito
    const saldoDisponivel = avCredito.saldoEfetivo;

    // Crédito insuficiente para venda a prazo
    if (!isentaCredito && valor > 0 && saldoDisponivel < valor) {
      const falta = valor - saldoDisponivel;
      return res.status(200).json({
        passou: 'NOK',
        mensagem: `${cred?.modo === 'TOTAL' && creditoTemp > 0 ? `CRÉDITO TEMPORÁRIO (R$ ${creditoTemp.toFixed(2)}) NÃO COBRE A VENDA. ` : ''}CRÉDITO INSUFICIENTE PARA VENDA A PRAZO. Limite disponível: R$ ${saldoDisponivel.toFixed(2)} | Total da venda: R$ ${valor.toFixed(2)} | Faltam: R$ ${falta.toFixed(2)}`,
        status: 'Sem Crédito',
        saldoDisponivel,
        creditoTemp,
      });
    }

    // ========================================
    // 4. TUDO OK — montar status como Delphi (LbStatus.Caption)
    // ========================================
    let statusLabel = `Liberado — Disponível: R$ ${saldoDisponivel.toFixed(2)}`;
    if (claspgto === 'V' || claspgto === 'D') statusLabel = 'Liberado (À Vista)';
    else if (isentaCredito) statusLabel = 'Liberado';
    else if (saldoDisponivel <= 0) statusLabel = 'Sem saldo — somente À Vista ou Cartão';

    return res.status(200).json({
      passou: 'OK',
      mensagem: '',
      status: statusLabel,
      saldoDisponivel,
      creditoTemp,
      creditoModo: cred?.modo || null,
      diasAtraso,
      claspgto,
    });
  } catch (err: any) {
    console.error('[validarCredito] Erro:', err.message);
    return res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
}
