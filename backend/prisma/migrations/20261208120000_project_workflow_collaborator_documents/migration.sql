-- Documentos de cada colaborador exigidos pelo cliente no projeto (tipos do catálogo do Conecta RH).
-- Coluna opcional: o código anterior ignora o campo (expand).
ALTER TABLE "ProjectWorkflow" ADD COLUMN "collaboratorDocumentRequirements" JSONB;
