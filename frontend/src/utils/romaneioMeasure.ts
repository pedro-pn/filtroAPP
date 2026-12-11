import type { RomaneioMeasureType } from '../api/romaneio';

export function romaneioMeasureLabel(measureType: RomaneioMeasureType) {
  if (measureType === 'LENGTH') return 'Comprimento';
  if (measureType === 'WEIGHT') return 'Peso';
  return 'Unidade';
}

export function defaultRomaneioUnit(measureType: RomaneioMeasureType) {
  if (measureType === 'WEIGHT') return 'kg';
  if (measureType === 'LENGTH') return 'm';
  return 'unidade';
}

export function romaneioUsesVariableQuantity(measureType: RomaneioMeasureType) {
  return measureType === 'LENGTH' || measureType === 'WEIGHT';
}

interface RomaneioQuantityItem {
  measureType: RomaneioMeasureType;
  quantity: number | string;
  isCustom?: boolean;
}

/**
 * Item já adicionado ao romaneio cuja quantidade pode ser ajustada na própria lista,
 * sem remover e adicionar de novo: medidas variáveis (kg, m — produtos químicos, por
 * exemplo), itens não listados e itens do catálogo não serializados. Equipamento
 * serializado (item único) sai sempre com 1.
 * Sem o item no catálogo (catálogo ainda carregando ou item excluído), só o serializado
 * tem quantidade fixa em 1 — qualquer outra quantidade indica item quantitativo.
 */
export function romaneioSelectedItemHasEditableQuantity(
  item: RomaneioQuantityItem,
  catalogItem?: { isSerialized: boolean } | null
) {
  if (romaneioUsesVariableQuantity(item.measureType)) return true;
  if (item.isCustom) return true;
  if (catalogItem) return !catalogItem.isSerialized;
  return Number(item.quantity) !== 1;
}
