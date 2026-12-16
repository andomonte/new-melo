# Portal do Cliente

Escrito em 15/12/2026 para quem mantém ou publica o SysMelo.

O cliente da Melo entra em `/portal`, compra, acompanha pedidos e baixa boletos e notas. A Melo convida e libera acessos em **Portal Clientes** no menu do SysMelo. As funções vêm do protótipo original e o visual, de [ENVIAR-AO-CLAUDE.md](ENVIAR-AO-CLAUDE.md), com o logo da Melo e o azul dele (`#2f4972`) no lugar do verde.

## Telas

| Tela | Endereço |
|---|---|
| Entrar e Esqueci a senha | `/portal/entrar` |
| Verificação (código por e-mail) | `/portal/verificar` |
| Ativar convite | `/portal/convite/{token}` |
| Criar nova senha | `/portal/senha/{token}` |
| Início | `/portal` |
| Comprar | `/portal/comprar` |
| Meus pedidos | `/portal/pedidos` |
| Financeiro | `/portal/financeiro` |
| Pedidos do Portal (Melo) | `/portal-clientes/pedidos` |
| Acessos e Convites (Melo) | `/portal-clientes/acessos` |

## Como funciona

1. A Melo convida pelo cadastro do cliente. O link vale 7 dias e funciona uma vez.
2. O cliente cria a senha. O acesso fica em "Aguardando liberação".
3. A Melo confere e aprova. O cliente recebe o e-mail de liberação.
4. A cada entrada o cliente informa senha e código de 6 dígitos, enviado por e-mail. Ele pode confiar no computador por 30 dias.

Cinco erros de senha ou de código bloqueiam o acesso por 15 minutos.

### Pedido

- O pedido vira uma venda normal, pelas mesmas rotas da Nova Venda (`validarCredito` e `finalizarVenda`). Reserva estoque e entra na fila de impressão; se ficar bloqueado, só entra na fila quando o Financeiro liberar.
- O vendedor e a comissão são do vendedor do cadastro do cliente. Cliente sem vendedor não compra.
- Com título vencido, a compra a prazo entra **bloqueada** e espera o Financeiro. Acima do limite, o envio é recusado.
- O preço é recalculado no servidor. Se mudou, o cliente confere antes de enviar.
- Reenviar o mesmo pedido não cria outra venda.
- A observação da venda começa com `PORTAL P-000000`.

### Promoções

- Aparecem as vigentes, com estoque e que valem para o cliente (vínculo do cadastro da promoção).
- Abaixo da quantidade mínima, o item sai pelo preço da tabela.
- "Qtd Tot" e "Qtd/Cli" limitam a promoção inteira, somando os itens dela. O limite por cliente conta também as compras anteriores. Acima do limite o pedido não pode ser enviado.
- Cancelar ou recusar a venda devolve a quantidade à promoção.
- Quando o saldo é menor que a quantidade mínima, a promoção some para o cliente e o item volta ao preço da tabela.

### Hora de repor

Usa os últimos 12 meses: intervalo médio entre compras e quantidade média. Entra o item comprado em pelo menos 3 dias diferentes que acaba em até 7 dias. Sai o item parado há mais de 3 intervalos e há mais de 60 dias. Item em falta aparece com um equivalente. As vagas que sobram (até 8) são completadas com o que o cliente já comprou nos últimos 12 meses; sem nenhum item com ritmo, o quadro se chama "Peça novamente".

## Publicar

1. Aplicar `migrations/139_portal_cliente.sql`. No PG de homologação ela já foi aplicada em 15/12/2026.
2. Definir `PORTAL_URL` com o endereço público, por exemplo `https://portal.empresa.com.br`. Os links dos e-mails usam esse valor.
3. Ter um SMTP ativo em Configurações. Sem e-mail ninguém entra, porque o código não chega.
4. Usar HTTPS. Sem ele o cookie de sessão não é marcado como seguro e o navegador não copia a linha digitável sozinho.

### O domínio público só pode mostrar o portal

**Não publique o SysMelo inteiro na internet.** Muitas rotas internas em `/api` não conferem login, e a identificação interna usa um cookie que qualquer pessoa consegue montar. No domínio do portal, o nginx deve liberar só isto:

```nginx
location = /portal           { proxy_pass http://sysmelo; }
location ^~ /portal/         { proxy_pass http://sysmelo; }
location ^~ /api/portal/     { proxy_pass http://sysmelo; }
location ^~ /_next/static/   { proxy_pass http://sysmelo; }
location ^~ /images/         { proxy_pass http://sysmelo; }
location = /                 { return 302 /portal; }
location /                   { return 404; }

proxy_set_header Host              $host;
proxy_set_header X-Real-IP         $remote_addr;
proxy_set_header X-Forwarded-Proto $scheme;
```

A barra no final importa: `/portal-clientes` e `/api/portal-interno` são internos e não podem passar.

## Testar sem enviar e-mail

Defina `PORTAL_EMAIL_PASTA` com o caminho de uma pasta. Os e-mails são gravados nela em vez de enviados. Nunca use essa variável em produção.

## Diferenças para o protótipo

| Protótipo | Como ficou | Motivo |
|---|---|---|
| Código por WhatsApp ou aplicativo | Só e-mail | Decisão de 13/12 |
| 2ª via com juros e multa recalculados | Valor original, com as instruções do banco | O boleto já registrado não muda de valor |
| Etapa "Entregue" | Aparece, mas nunca é marcada | O sistema não registra a entrega |
| DANFE e XML em todas as notas | Só nas notas emitidas pelo web | As antigas não têm arquivo no PG |
| Dashboard e Relatórios no menu interno | Não entraram | No protótipo eram só links sem tela |

Dois acréscimos pequenos: no celular, um botão fixo com o total leva ao "Seu pedido"; na busca, itens de uso e consumo e brindes não aparecem.

## Onde está o código

- Regras: `src/lib/portal/`
- API do cliente: `src/pages/api/portal/`
- API da Melo: `src/pages/api/portal-interno/`
- Telas do cliente: `src/components/portal/` e `src/pages/portal/`
- Telas da Melo: `src/components/corpo/portalClientes/`
