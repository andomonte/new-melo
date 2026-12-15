# Correção: venda com desconto ICMS SUFRAMA (CFOP 6110 e ICMS desonerado)

Feita em 14/12/2026 numa outra sessão do Claude Code, direto nesta pasta (`C:\Projetos\SysMelo-novo`). Não foi commitada.
Este documento explica a mudança para quem for continuar o trabalho. O patch completo está no fim.

## Por que mudou

Comparei NF-e autorizadas do Delphi (Oracle: `DBFATURA`, `DBPRODFAT` e o XML em `DBFAT_NFE.XMLREMESSA`) com o cálculo do sistema novo (`calcular_imposto_item` em `db_manaus`). Usei o mesmo produto, cliente, quantidade, preço e as marcações da fatura (zerar IPI, ICMS e ST, SUFRAMA).

- **Dentro do AM:** 24 notas de novembro (5102 e 5405) bateram item a item em ICMS, ST, IPI, PIS, COFINS e CFOP. A única diferença foi o dígito de origem do CST, por mudança de cadastro do produto.
- **Fora do AM:** 7 notas (SP 12%, SP importado 4%, RO e RR) bateram, menos as que têm **desconto SUFRAMA** (RR, NF 1485487 e 1482050).

Na venda com desconto SUFRAMA, o Delphi (Oracle `FATURAMENTOS`, trecho "Desconto de ICMS SUFRAMA") faz isto quando a flag está marcada e a origem do produto (`substr(strib,1,1)`) não é 1, 2, 6 nem 7:
- `TotalicmsDesconto = round(qtd × prunit × ICMS / 100, 2)`;
- base e valor do ICMS zerados;
- **CFOP = '6110'**.

No XML isso vira `ICMS40` com `vICMSDeson` e `motDesICMS=7`, e `vNF = vProd − vICMSDeson`.

O sistema novo, antes da correção:
1. já zerava o ICMS e reduzia o `totalproduto` (isso a função PG faz);
2. mas mantinha o CFOP 6102;
3. e gravava `totalicmsdesconto` copiado da venda (`dbitvenda`), que nunca vem preenchido (0 linhas no banco). A nota sairia sem `vICMSDeson`;
4. e a montagem do XML (`normalizarPayloadNFe`) só enviava desonerado na devolução de compra (modo espelho).

Achado no caminho: na tela de faturamento, se o operador marcava SUFRAMA, zerar IPI ou zerar ST e clicava "Emitir e salvar" sem abrir a aba Produtos, o XML e o total da cobrança saíam com os impostos da venda. A `dbprodfat` era gravada recalculada, então nota e fatura ficavam diferentes.

## O que mudou (5 arquivos)

| Arquivo | Mudança |
|---|---|
| `src/lib/faturamento/suframa.ts` (novo) | `suframaAplica(flag, strib)` (mesma condição do Oracle) e `ajusteSuframa(r, qtd, prunit, flag, strib, desonAtual)`. Quando o desconto se aplica, devolve CFOP `6110` e o desonerado = `round(qtd×prunit,2) − totalproduto` (o total da função PG). Assim total cheio − desonerado = totalproduto, ao centavo. Quando não se aplica, devolve o CFOP da função e o desonerado de antes. |
| `src/pages/api/faturamento/salvar.ts` | `gravarItensFatRecalculado` busca `strib` do produto (`prod_strib`) e grava `cfop` e `totalicmsdesconto` vindos de `ajusteSuframa`. O `cfop1` do cabeçalho segue os itens (`gravarCfopsCabecalho`). |
| `src/pages/api/faturamento/recalcular-preview.ts` | Mesmo ajuste na prévia (itens que a tela usa para mostrar os valores e emitir). |
| `src/utils/normalizarPayloadNFe.ts` | Também na venda (fora do modo espelho), o item leva `icms.vICMSDeson` e `motDesICMS` (padrão 7) quando `totalicmsdesconto > 0`. `totalICMSDeson` passa a somar os itens sempre e já era abatido do `totalNF`. `gerarXml.ts` já montava `ICMS40`/`ICMS30` com desonerado; não mudou. |
| `.../modalFaturamentonota/FaturamentoNota.tsx` | (a) Estado `itensRecalculados`, que zera ao carregar os itens da venda. (b) `ajusteFiscalNF`: com itens recalculados, o total da NF/cobrança = `totalGeral` da venda − IPI da venda + IPI recalculado − Σ desonerado. (c) Em `handleProcessoCompleto`: se houver ajuste fiscal pendente (`impostoDirtyRef`) ou recálculo em andamento, recalcula, avisa "confira e clique em Emitir novamente" e não emite. Isso evita emitir com total e XML desatualizados. (d) `recalcularImpostos` passa a devolver `Promise<boolean>`. |

## Como foi verificado

- Simulação só de leitura, sem emitir nota, da NF 1485487 (produto 438962, cliente 15992, 400 × 78,50, SUFRAMA) pelo código corrigido. Saiu CFOP 6110, CST 40, `vICMSDeson` 3768,00, `motDesICMS` 7, vProd 31.400,00 e **vNF 27.632,00**. É igual ao XML do Delphi.
- A mesma venda sem SUFRAMA continua com CFOP 6102 e ICMS de 12% (3.768,00).
- `tsc --noEmit`: nenhum erro nos arquivos alterados. Os 287 erros que aparecem são de outros arquivos e já existiam.
- **Não foi testado:** a tela no navegador e a emissão em homologação.

Teste sugerido: cliente de RR com SUFRAMA, marcar "Desconto ICMS Suframa" e emitir em homologação. O item deve sair com CFOP 6110 e o total deve ser o valor dos produtos menos o ICMS.

## Reemissão pela Consulta de Faturas (corrigida depois, 14/12/2026)

`src/pages/api/faturamento/emitir-faturado.ts` montava a nota com os itens da venda (`dbitvenda`). Ao reemitir uma fatura com SUFRAMA, a nota sairia com CFOP 6102 e ICMS cheio, diferente da fatura e da cobrança.

O que mudou:
- **Itens da fatura:** a reemissão lê os itens de `dbprodfat` (`qtde AS qtd`, ordem `codvenda, nritem`). Assim pega CFOP, desonerado e os outros ajustes fiscais gravados no faturamento. Também passa a incluir todas as vendas de uma fatura agrupada; antes só entrava a primeira. Se a fatura não tiver itens gravados, usa `dbitvenda` como antes.
- **Nome e NCM:** cada item leva `dbprod: { descr, clasfiscal }`. Antes o XML da reemissão saía com "Produto N" e NCM padrão.
- **Desconto da NF:** `dbprodfat` grava base e valor de ICMS já líquidos do desconto da NF. O payload marca `icmsLiquidoDoDesconto: true`, e `normalizarPayloadNFe` não aplica o desconto de novo.

Verificação: a reemissão foi montada sem emitir, só lendo o banco, para 6 faturas gravadas pelo web, sendo 2 agrupadas com 2 vendas cada. O vNF bateu ao centavo com `dbfatura.totalnf` em todas. Nenhuma fatura do web com desconto na NF existia para o teste. Faturas importadas do Oracle não servem de comparação, porque o total delas inclui ST.

## Pendências conhecidas (não corrigidas)

- **ICMS-ST no total:** em `gerarXml.ts`, `ICMSTot.vBCST` e `vST` estão fixos em `'0.00'`. O `totalGeral` da venda (`detalhes-venda.ts`) não soma ST. Não pesa para 5405 dentro do AM, mas pesa para venda para fora com ST cobrado.

## Scripts do teste (pasta temporária, só leitura)

`C:\Users\User\AppData\Local\Temp\claude\s\132271522358\scratchpad\melo\`:
- `cmp.js <codfat...>`: compara a fatura do Delphi com `calcular_imposto_item`;
- `resultado.json`: resultado item a item;
- `t\sim.js`: simulação da correção.

A pasta temporária pode ser apagada; este documento traz o patch completo.

## Patch completo

Gerado com `git diff` contra o HEAD `f1bf91dd`. Se esta pasta já tem as mudanças, não reaplique. Para aplicar em outra cópia do repositório: salvar o bloco abaixo como `suframa.patch` e rodar `git apply suframa.patch`.

```diff
diff --git a/src/components/corpo/faturamento/novoFaturamento/modalFaturamentonota/FaturamentoNota.tsx b/src/components/corpo/faturamento/novoFaturamento/modalFaturamentonota/FaturamentoNota.tsx
index d4c9d9cd..e1c54309 100644
--- a/src/components/corpo/faturamento/novoFaturamento/modalFaturamentonota/FaturamentoNota.tsx
+++ b/src/components/corpo/faturamento/novoFaturamento/modalFaturamentonota/FaturamentoNota.tsx
@@ -391,6 +391,8 @@ export default function FaturamentoNota({
   // Recálculo de imposto (preview) na aba Produtos: só recalcula se mudou algo fiscal.
   const impostoDirtyRef = useRef(false);
   const [recalculandoImposto, setRecalculandoImposto] = useState(false);
+  // true quando itensVenda veio do recalcular-preview (ajustes fiscais aplicados).
+  const [itensRecalculados, setItensRecalculados] = useState(false);
   const [modalcliente, setModalcliente] = useState(false);
   const [especie, setEspecie] = useState('');
   const [marca, setMarca] = useState('');
@@ -930,7 +932,18 @@ export default function FaturamentoNota({
   // produtos), ignorando desconto e frete.
   const descAplicadoNF = informarDescontoCorpo ? Number(desconto) || 0 : 0;
   const acreAplicadoNF = informarAcrescimoCorpo ? Number(acrescimo) || 0 : 0;
-  const baseTotalNF = Number(dadosResumoFinanceiro?.totalGeral ?? totalProdutos) || 0;
+  // Ajustes fiscais do faturamento (zerar IPI, desconto SUFRAMA...) mudam o total: o
+  // resumo da VENDA traz o IPI da venda e nenhum ICMS desonerado. Com os itens
+  // recalculados, troca o IPI da venda pelo recalculado e abate o ICMS desonerado
+  // (vNF = vProd + IPI − vICMSDeson, igual ao XML e ao Delphi).
+  const ajusteFiscalNF = (() => {
+    if (!itensRecalculados || agrupandoFaturas) return 0;
+    const soma = (k: string) =>
+      (itensVenda || []).reduce((s: number, it: any) => s + (Number(it?.[k]) || 0), 0);
+    const ipiVenda = Number(dadosResumoFinanceiro?.totalIPI ?? 0) || 0;
+    return Math.round((soma('totalipi') - ipiVenda - soma('totalicmsdesconto')) * 100) / 100;
+  })();
+  const baseTotalNF = (Number(dadosResumoFinanceiro?.totalGeral ?? totalProdutos) || 0) + ajusteFiscalNF;
   const totalNF = agrupandoFaturas
     ? totalFaturasAgrupadas
     : Math.round((baseTotalNF - descAplicadoNF + acreAplicadoNF + (Number(frete) || 0)) * 100) / 100;
@@ -1430,6 +1443,22 @@ export default function FaturamentoNota({
   };
 
   const handleProcessoCompleto = async (faturasAgrupadasParam?: any[]) => {
+    // Ajuste fiscal marcado (zerar IPI/ICMS/ST, SUFRAMA, CFOP...) e itens ainda não
+    // recalculados: recalcula agora e pede nova confirmação, para que total da fatura,
+    // cobrança e XML saiam com os mesmos impostos que serão gravados na dbprodfat.
+    if (!agrupandoFaturas && (impostoDirtyRef.current || recalculandoImposto)) {
+      if (recalculandoImposto) {
+        avisoErro('Aguarde: os impostos estão sendo recalculados com os ajustes fiscais.');
+        return;
+      }
+      const ok = await recalcularImpostos();
+      avisoErro(
+        ok
+          ? 'Impostos recalculados com os ajustes fiscais marcados. Confira os valores e clique em Emitir novamente.'
+          : 'Não foi possível recalcular os impostos com os ajustes fiscais. Tente novamente.',
+      );
+      return;
+    }
     // GUARD (fiel ao Delphi): no GP agrupado, cobrança exige ao menos uma parcela — senão
     // criaria um GP com cobranca='S' e ZERO títulos. Avisa ANTES de abrir o progresso.
     if (agrupandoFaturas && statusVenda?.cobranca === 'S' && parcelas.length === 0) {
@@ -3233,6 +3262,7 @@ Este é o retorno literal da SEFAZ. Confira a associação série ↔ Inscriçã
                 (item) => item.dbitvenda || [],
               );
               setItensVenda(todosItens);
+              setItensRecalculados(false);
 
               console.log('✅ Campos preenchidos com:', {
                 pedido: primeiroItem.dbvenda.nrovenda,
@@ -3337,6 +3367,7 @@ Este é o retorno literal da SEFAZ. Confira a associação série ↔ Inscriçã
             // Consolidar todos os itens das vendas
             const todosItens = vendasArray.flatMap((v) => v.dbitvenda || []);
             setItensVenda(todosItens);
+            setItensRecalculados(false);
             
             // 🆕 Usar dados do resumoFinanceiro da API se disponível, senão usar fallback
             const resumoFinanceiroConsolidado = vendasArray.reduce((acc, v) => {
@@ -3916,13 +3947,13 @@ Este é o retorno literal da SEFAZ. Confira a associação série ↔ Inscriçã
   // Recálculo de imposto (PREVIEW) — chamado ao abrir a aba Produtos. Só recalcula se houve
   // mudança fiscal (impostoDirtyRef). NÃO salva: só troca os itens em memória p/ mostrar
   // como o imposto vai ficar (o Emitir/Salvar refaz a mesma conta a partir do dbitvenda).
-  const recalcularImpostos = async () => {
-    if (!impostoDirtyRef.current) return;
+  const recalcularImpostos = async (): Promise<boolean> => {
+    if (!impostoDirtyRef.current) return true;
     const codvendas = Array.from(
       new Set((itensVenda || []).map((it: any) => it.codvenda).filter(Boolean)),
     );
     const codcliRecalc = cliente?.codcli;
-    if (!codvendas.length || !codcliRecalc) return;
+    if (!codvendas.length || !codcliRecalc) return false;
     setRecalculandoImposto(true);
     try {
       const { data } = await axios.post('/api/faturamento/recalcular-preview', {
@@ -3941,10 +3972,13 @@ Este é o retorno literal da SEFAZ. Confira a associação série ↔ Inscriçã
       });
       if (Array.isArray(data?.itens) && data.itens.length) {
         setItensVenda(data.itens);
+        setItensRecalculados(true);
       }
       impostoDirtyRef.current = false;
+      return true;
     } catch (e) {
       console.error('Erro ao recalcular impostos (preview):', e);
+      return false;
     } finally {
       setRecalculandoImposto(false);
     }
diff --git a/src/lib/faturamento/suframa.ts b/src/lib/faturamento/suframa.ts
new file mode 100644
index 00000000..2f228213
--- /dev/null
+++ b/src/lib/faturamento/suframa.ts
@@ -0,0 +1,48 @@
+// src/lib/faturamento/suframa.ts
+//
+// Desconto de ICMS SUFRAMA no faturamento, fiel ao Oracle FATURAMENTOS (package body,
+// trecho "Desconto de ICMS SUFRAMA"):
+//
+//   if (vDescontoSuframa = 'S') and (substr(strib,1,1) not in ('1','2','6','7')) then
+//     TotalicmsDesconto := round(qtd * prunit * Validar_ICMS / 100, 2);
+//     baseicms := 0; totalicms := 0;
+//     CFOP := '6110';
+//
+// A função PG calcular_imposto_item já zera o ICMS e reduz o totalproduto quando o
+// desconto se aplica, mas não devolve o CFOP 6110 nem o valor desonerado. Este ajuste
+// completa o item com os dois, para a fatura (dbprodfat) e para o XML (vICMSDeson).
+
+const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
+
+export const CFOP_SUFRAMA = '6110';
+
+/** Mesma condição do Oracle: flag marcada e origem do produto fora de 1, 2, 6 e 7.
+ *  strib nulo/vazio = condição falsa (no Oracle, NOT IN com nulo não é verdadeiro). */
+export function suframaAplica(flagSuframa: string | null | undefined, strib: string | null | undefined): boolean {
+  if (String(flagSuframa ?? 'N').toUpperCase() !== 'S') return false;
+  const origem = String(strib ?? '').trim().charAt(0);
+  if (!origem) return false;
+  return !['1', '2', '6', '7'].includes(origem);
+}
+
+/**
+ * Devolve o CFOP e o ICMS desonerado do item já calculado por calcular_imposto_item.
+ * O desonerado é a diferença entre o total cheio (qtd × prunit) e o total reduzido que
+ * a função devolveu, para que total cheio − desonerado = totalproduto, ao centavo.
+ * Quando o desconto não se aplica, devolve o CFOP da função e o desonerado informado.
+ */
+export function ajusteSuframa(
+  r: { cfop?: any; totalproduto?: any },
+  qtd: number,
+  prunit: number,
+  flagSuframa: string | null | undefined,
+  strib: string | null | undefined,
+  desoneradoAtual = 0,
+): { cfop: string; totalicmsdesconto: number } {
+  if (!suframaAplica(flagSuframa, strib)) {
+    return { cfop: r.cfop, totalicmsdesconto: Number(desoneradoAtual) || 0 };
+  }
+  const cheio = r2(Number(qtd) * Number(prunit));
+  const reduzido = Number(r.totalproduto ?? cheio);
+  return { cfop: CFOP_SUFRAMA, totalicmsdesconto: Math.max(0, r2(cheio - reduzido)) };
+}
diff --git a/src/pages/api/faturamento/recalcular-preview.ts b/src/pages/api/faturamento/recalcular-preview.ts
index fd82f259..89920723 100644
--- a/src/pages/api/faturamento/recalcular-preview.ts
+++ b/src/pages/api/faturamento/recalcular-preview.ts
@@ -1,5 +1,6 @@
 import { NextApiRequest, NextApiResponse } from 'next';
 import { getPgPoolFilial } from '@/lib/pg';
+import { ajusteSuframa } from '@/lib/faturamento/suframa';
 
 // PREVIEW do recálculo de imposto do faturamento — NÃO salva nada.
 // Usa a MESMA função PG calcular_imposto_item que o salvar.ts usa em
@@ -55,7 +56,8 @@ export default async function handler(req: NextApiRequest, res: NextApiResponse)
           `SELECT codprod, qtd, prunit, descr, ref, codint, nrequis, nritem, cfop, ncm,
                   icms, aliquota_icms, baseicms, totalicms, csticms, mva, basesubst_trib, totalsubst_trib,
                   ipi, aliquota_ipi, baseipi, totalipi, cstipi, pis, valorpis, cofins, valorcofins,
-                  totalproduto, totalicmsdesconto, aliquota_ibs, aliquota_cbs, ibs_e, ibs_m, valor_ibs, valor_cbs
+                  totalproduto, totalicmsdesconto, aliquota_ibs, aliquota_cbs, ibs_e, ibs_m, valor_ibs, valor_cbs,
+                  (SELECT p.strib FROM dbprod p WHERE p.codprod = dbitvenda.codprod) AS prod_strib
              FROM dbitvenda WHERE codvenda = $1 ORDER BY nritem`,
           [codvenda],
         )
@@ -84,6 +86,8 @@ export default async function handler(req: NextApiRequest, res: NextApiResponse)
           );
           const r = rows[0];
           if (!r) throw new Error('sem retorno da função de imposto');
+          // Desconto SUFRAMA (Oracle FATURAMENTOS): CFOP 6110 + ICMS desonerado do item.
+          const sfr = ajusteSuframa(r, num(it.qtd), num(it.prunit), suframa, it.prod_strib, num(it.totalicmsdesconto));
           // Convenção dbitvenda: `icms`/`ipi` = VALOR; `aliquota_*` = alíquota.
           out.push({
             codvenda,
@@ -96,7 +100,7 @@ export default async function handler(req: NextApiRequest, res: NextApiResponse)
             qtd: num(it.qtd),
             qtde: num(it.qtd),
             prunit: num(it.prunit),
-            cfop: r.cfop,
+            cfop: sfr.cfop,
             ncm: r.ncm,
             icms: num(r.totalicms),
             aliquota_icms: num(r.icms),
@@ -116,7 +120,7 @@ export default async function handler(req: NextApiRequest, res: NextApiResponse)
             cofins: num(r.cofins),
             valorcofins: num(r.valorcofins),
             totalproduto: num(r.totalproduto),
-            totalicmsdesconto: num(it.totalicmsdesconto),
+            totalicmsdesconto: sfr.totalicmsdesconto,
             aliquota_ibs: num(r.ibs_e) + num(r.ibs_m),
             aliquota_cbs: num(r.cbs_aliquota),
             ibs_e: num(r.ibs_e),
diff --git a/src/pages/api/faturamento/salvar.ts b/src/pages/api/faturamento/salvar.ts
index 62e00af6..a7f3fea8 100644
--- a/src/pages/api/faturamento/salvar.ts
+++ b/src/pages/api/faturamento/salvar.ts
@@ -8,6 +8,7 @@ import { resolverFiscalArmazem, determinarSeriePorIE } from '@/lib/faturamento/f
 import { inserirCobranca } from '@/lib/faturamento/inserirCobranca';
 import { resolverCodusrDelphi, MSG_SEM_CODIGO_DELPHI } from '@/lib/usuario/codusrDelphi';
 import { ehFag, gravarCfopsCabecalho, tipoDestinoFatura } from '@/lib/faturamento/classificacaoFatura';
+import { ajusteSuframa } from '@/lib/faturamento/suframa';
 
 /**
  * Resolve a operação fiscal do faturamento a partir de Movimentação (SAIDA/ENTRADA)
@@ -49,7 +50,8 @@ async function gravarItensFatRecalculado(
       `SELECT codprod, qtd, prunit, descr, ref, codint, nrequis, nritem,
               totalicmsdesconto, fretebase, acrescimo, freteicms, desconto,
               fcp, base_fcp, valor_fcp, fcp_subst, basefcp_subst, valorfcp_subst,
-              ftp_st, fcp_substret, basefcp_substret, valorfcp_substret
+              ftp_st, fcp_substret, basefcp_substret, valorfcp_substret,
+              (SELECT p.strib FROM dbprod p WHERE p.codprod = dbitvenda.codprod) AS prod_strib
          FROM dbitvenda WHERE codvenda = $1`,
       [codvenda],
     )
@@ -109,6 +111,8 @@ async function gravarItensFatRecalculado(
         `Recálculo fiscal: produto ${it.codprod} / cliente ${codcli} não encontrado.`,
       );
     }
+    // Desconto SUFRAMA (Oracle FATURAMENTOS): CFOP 6110 + ICMS desonerado do item.
+    const sfr = ajusteSuframa(r, num(it.qtd), num(it.prunit), f.suframa, it.prod_strib, num(it.totalicmsdesconto));
 
     // Mesma convenção de dbitvenda: coluna `icms` = VALOR; `aliquota_icms` = alíquota.
     const cols: Record<string, any> = {
@@ -150,11 +154,11 @@ async function gravarItensFatRecalculado(
       valorcofins: num(r.valorcofins),
       cstcofins: r.cstcofins ?? '',
       // CFOP/NCM/total
-      cfop: r.cfop,
+      cfop: sfr.cfop,
       tipocfop: '',
       ncm: r.ncm,
       totalproduto: num(r.totalproduto),
-      totalicmsdesconto: num(it.totalicmsdesconto),
+      totalicmsdesconto: sfr.totalicmsdesconto,
       // IBS/CBS (migration 007 — hoje ficavam NULL no snapshot)
       aliquota_ibs: num(r.ibs_e) + num(r.ibs_m),
       aliquota_cbs: num(r.cbs_aliquota),
diff --git a/src/utils/normalizarPayloadNFe.ts b/src/utils/normalizarPayloadNFe.ts
index a0b37ba4..a46a305f 100644
--- a/src/utils/normalizarPayloadNFe.ts
+++ b/src/utils/normalizarPayloadNFe.ts
@@ -145,6 +145,10 @@ export async function normalizarPayloadNFe(payload: any) {
       };
     }
 
+    // ICMS desonerado (desconto SUFRAMA, motDesICMS 7): gravado por item no faturamento
+    // (dbprodfat/preview.totalicmsdesconto). Vai no grupo ICMS40 e é deduzido do vNF,
+    // como o Delphi (vProd cheio − vICMSDeson = total da nota).
+    const vDesonVenda = Math.round(Number(item.totalicmsdesconto ?? 0) * 100) / 100;
     return {
       codprod: item.codprod ?? `P${index + 1}`,
       nome: prod.descr?.trim() || `Produto ${index + 1}`,
@@ -152,12 +156,14 @@ export async function normalizarPayloadNFe(payload: any) {
       preco,
       ncm: /^[0-9]{8}$/.test(prod.clasfiscal) ? prod.clasfiscal : '87089990',
       vProd,
+      vICMSDeson: vDesonVenda,
       // IMPOSTOS REAIS DO BANCO
       icms: {
         pICMS,
         vICMS,
         baseICMS: Math.round(Number(item.baseicms ?? vProd) * 100) / 100,
         cstICMS: (item.csticms ?? '00').toString().padStart(2, '0').slice(-2),
+        ...(vDesonVenda > 0 ? { vICMSDeson: vDesonVenda, motDesICMS: String(item.motdesicms ?? '7') } : {}),
       },
       ipi: {
         pIPI,
@@ -259,8 +265,9 @@ export async function normalizarPayloadNFe(payload: any) {
   const somaItens = (f: (p: any) => number) => produtos.reduce((a: number, p: any) => r2n(a + (f(p) || 0)), 0);
   const descontoNum = modoEspelho ? somaItens((p) => p.vDesc) : descTotalAlvo;   // = Σ p.vDesc
   const acrescimoNum = modoEspelho ? somaItens((p) => p.vOutro) : acreTotalAlvo;  // = Σ p.vOutro
-  // ICMS desonerado deduzido do total (indDeduzDeson=1) — só existe no modo espelho.
-  const totalICMSDeson = modoEspelho ? somaItens((p) => p.vICMSDeson) : 0;
+  // ICMS desonerado deduzido do total (indDeduzDeson=1): devolução em modo espelho e
+  // venda com desconto SUFRAMA (vICMSDeson por item, vindo do faturamento).
+  const totalICMSDeson = somaItens((p) => p.vICMSDeson);
 
   // CALCULAR TOTAIS DE IMPOSTOS (aritmética de centavos) — já com a base de ICMS líquida
   const totalICMS = produtos.reduce((acc: number, p: any) => {
```
