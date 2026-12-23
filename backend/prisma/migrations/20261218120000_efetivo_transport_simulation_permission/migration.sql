-- Simulador de transporte (feature 044): permissão adicional do Efetivo, marcada na Gestão de contas.
CREATE TYPE "EfetivoExtraPermission" AS ENUM ('TRANSPORT_SIMULATION');

ALTER TABLE "User"
ADD COLUMN "efetivoExtraPermissions" "EfetivoExtraPermission"[] NOT NULL DEFAULT ARRAY[]::"EfetivoExtraPermission"[];
