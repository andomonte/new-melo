-- 104_embarque_xml.sql  (28/11/2026)
-- Entrada por XML de Embarque (Delphi: Operação de compra › Entrada por XML › Entrada por XML de
-- Embarque, TFrmPedidoEmbarque, package EMBARQUE) e o lado da origem (Operação de compra ›
-- Embarque, TFrmEmbarque).
--
-- Destino (quem recebe a transferência):
--   dbxml_embarque           lote recebido de outra filial (EXEC 'N' pendente / 'S' entradas geradas)
--   dbxml_embarque_fatura    NFs de transferência do lote
--   dbxml_embarque_itfatura  itens de cada NF (codunico liga ao produto local)
--   dbxml_embarque_pedido    dados do pedido/ordem EM, custo e conhecimento informados na tela
--   dbxml_embarque_entradas  entrada (dbent) gerada por NF
-- Origem (quem envia):
--   dbembarque               NFs (faturas) incluídas em cada embarque
--   dbembarque_transp        dados de transporte e envio de cada embarque
--
-- Colunas e chaves iguais às do Oracle (o histórico é importado de lá). Idempotente.

DO $mig$
DECLARE
  s text;
BEGIN
  FOR s IN
    SELECT table_schema FROM information_schema.tables
     WHERE table_name = 'dbent' AND table_schema LIKE 'db\_%' ORDER BY 1
  LOOP
    EXECUTE format($f$
      CREATE TABLE IF NOT EXISTS %I.dbxml_embarque (
        emb_id        numeric      NOT NULL,
        codemb        numeric,
        nome_destino  varchar(60),
        cnpj_destino  varchar(20),
        uf_destino    varchar(2),
        nome_origem   varchar(60),
        cnpj_origem   varchar(20),
        uf_origem     varchar(2),
        melo          numeric      NOT NULL,   -- filial de origem (cad_unidade_melo)
        data          timestamp,
        exec          varchar(1),              -- N pendente | S entradas geradas
        nome_transp   varchar(60),
        cnpj_transp   varchar(20),
        CONSTRAINT pkxml_embarque_emb_id PRIMARY KEY (emb_id, melo)
      )$f$, s);

    EXECUTE format($f$
      CREATE TABLE IF NOT EXISTS %I.dbxml_embarque_fatura (
        emb_id     numeric     NOT NULL,
        melo       numeric     NOT NULL,
        codfat     varchar(9)  NOT NULL,
        nroform    varchar(9),
        transp     varchar(20),
        data       timestamp,
        serie      varchar(3),
        icms       numeric,
        baseicms   numeric,
        totalprod  numeric,
        totalipi   numeric,
        totalnf    numeric,
        chave      varchar(100),
        CONSTRAINT pkxml_embarque_fatura_codfat PRIMARY KEY (emb_id, melo, codfat),
        CONSTRAINT fkxml_embarque_fatura_emb_id FOREIGN KEY (emb_id, melo)
          REFERENCES %I.dbxml_embarque (emb_id, melo)
      )$f$, s, s);

    EXECUTE format($f$
      CREATE TABLE IF NOT EXISTS %I.dbxml_embarque_itfatura (
        emb_id           numeric     NOT NULL,
        melo             numeric     NOT NULL,
        codfat           varchar(9)  NOT NULL,
        codprod          varchar(6)  NOT NULL,   -- produto na filial de origem
        descr            varchar(60),
        ref              varchar(20),
        pro_id           numeric,
        codunico         numeric     NOT NULL,   -- código do produto comum às filiais
        prunit           numeric,
        prunitnf         numeric,
        qtde             numeric,
        icms             numeric,
        ipi              numeric,
        totalipi         numeric,
        baseicms         numeric,
        totalicms        numeric,
        ncm              varchar(10),
        csticms          varchar(3),
        pis              numeric,
        cofins           numeric,
        nitem            numeric     NOT NULL,
        codprod_destino  varchar(6),             -- produto local associado
        marca            varchar(30),
        aplic            varchar(555),
        desconto         numeric,
        icmsdeson        numeric,
        icmsst           numeric,
        frete            numeric,
        seguro           numeric,
        outro            numeric,
        ii               numeric,
        custo            numeric,
        baseipi          numeric,
        baseicmsst       numeric,
        baseii           numeric,
        aliqmva          numeric,
        aliqii           numeric,
        nfci             varchar(36),
        CONSTRAINT pkxml_embarque_itfatura_prod PRIMARY KEY (emb_id, melo, codfat, codprod, nitem),
        CONSTRAINT fkxml_embarque_itfatura_fat FOREIGN KEY (emb_id, melo, codfat)
          REFERENCES %I.dbxml_embarque_fatura (emb_id, melo, codfat)
      )$f$, s, s);

    EXECUTE format($f$
      CREATE TABLE IF NOT EXISTS %I.dbxml_embarque_pedido (
        emb_id         numeric     NOT NULL,
        melo           numeric     NOT NULL,
        codreq         varchar(12),
        status         varchar(1),     -- 2 = entradas geradas
        codcredor      varchar(5),
        codtransp      varchar(5),
        codcomprador   varchar(3),
        custofin       numeric,
        desconto       numeric,
        acrescimo      numeric,
        verba_tmk      numeric,
        desconto_icms  varchar(1),
        desconto_st    varchar(1),
        zerar_ipi      varchar(1),
        zerar_st       varchar(1),
        temcon         varchar(1),
        nrocon         varchar(9),
        serie          varchar(3),
        cfopcon        numeric,
        icmscon        numeric,
        baseicmscon    numeric,
        totalcon       numeric,
        totaltransp    numeric,
        dtcon          timestamp,
        tipocalc       varchar(1),
        cif            varchar(1),
        tipocon        varchar(2),
        CONSTRAINT pk_xml_embarque_pedido_id PRIMARY KEY (emb_id, melo),
        CONSTRAINT fk_xml_embarque_pedido FOREIGN KEY (emb_id, melo)
          REFERENCES %I.dbxml_embarque (emb_id, melo)
      )$f$, s, s);

    -- Sem FK para dbent: parte das entradas antigas do Oracle não foi migrada.
    EXECUTE format($f$
      CREATE TABLE IF NOT EXISTS %I.dbxml_embarque_entradas (
        emb_id   numeric     NOT NULL,
        melo     numeric     NOT NULL,
        codemb   numeric     NOT NULL,
        nroform  varchar(9)  NOT NULL,
        codent   varchar(9)  NOT NULL,
        CONSTRAINT pk_xml_embarque_ent PRIMARY KEY (emb_id, melo, codemb, nroform, codent),
        CONSTRAINT fk_xml_embarque_emb FOREIGN KEY (emb_id, melo)
          REFERENCES %I.dbxml_embarque (emb_id, melo)
      )$f$, s, s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_xml_embarque_ent_codent ON %I.dbxml_embarque_entradas (codent)', s);

    -- Origem
    EXECUTE format($f$
      CREATE TABLE IF NOT EXISTS %I.dbembarque (
        codcli  varchar(5)  NOT NULL,   -- filial de destino (como cliente)
        codfat  varchar(9)  NOT NULL,
        codemb  numeric     NOT NULL,
        data    timestamp
      )$f$, s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_dbembarque_codemb ON %I.dbembarque (codemb)', s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_dbembarque_codfat ON %I.dbembarque (codfat)', s);

    EXECUTE format($f$
      CREATE TABLE IF NOT EXISTS %I.dbembarque_transp (
        codemb     numeric        NOT NULL,
        codtransp  varchar(5),
        dtsaida    timestamp,
        dtviaja    timestamp,
        lacre      varchar(50),
        conteiner  varchar(50),
        previsao   varchar(20),
        obs        varchar(4000),
        filename   varchar(100),
        nro        numeric        NOT NULL,
        email      varchar(2000),
        sender     varchar(100),
        situacao   numeric,
        CONSTRAINT pkembarque_transp_codemb PRIMARY KEY (codemb, nro)
      )$f$, s);
  END LOOP;
END
$mig$;
