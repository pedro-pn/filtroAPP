-- Nome dos fornecedores do Omie citados nas compras dos projetos, para o detalhamento de custos
-- do Acompanhamento. O título de contas a pagar só traz o código do fornecedor.
-- Tabela nova (expand): o código anterior não a lê.
CREATE TABLE "OmieSupplier" (
    "id" TEXT NOT NULL,
    "codigo" TEXT NOT NULL,
    "razaoSocial" TEXT,
    "nomeFantasia" TEXT,
    "cnpj" TEXT,
    "pessoaFisica" BOOLEAN NOT NULL DEFAULT false,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OmieSupplier_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OmieSupplier_codigo_key" ON "OmieSupplier"("codigo");

-- Nome de fornecedor alterado invalida as leituras derivadas em cache.
CREATE TRIGGER performance_read_revision
AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON public."OmieSupplier"
FOR EACH STATEMENT EXECUTE FUNCTION public.bump_performance_read_revision();
