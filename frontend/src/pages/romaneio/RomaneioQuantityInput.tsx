import { useState } from 'react';

interface RomaneioQuantityInputProps {
  value: number;
  onChange: (quantityText: string) => void;
  variableQuantity: boolean;
  max?: number;
  ariaLabel: string;
}

/**
 * Campo de quantidade de um item já adicionado ao romaneio. Guarda o texto digitado
 * para que apagar o campo (ou digitar "0," a caminho de "0,5") não volte a exibir "0"
 * no meio da digitação, como acontece com um input numérico controlado pelo número.
 */
export function RomaneioQuantityInput({ value, onChange, variableQuantity, max, ariaLabel }: RomaneioQuantityInputProps) {
  const [text, setText] = useState(() => String(value));
  const [syncedValue, setSyncedValue] = useState(value);
  // Quantidade alterada por fora (ex.: item adicionado de novo pelo catálogo): mostra o novo valor.
  if (value !== syncedValue) {
    setSyncedValue(value);
    if (Number(text) !== value) setText(String(value));
  }

  return (
    <input
      type="number"
      inputMode={variableQuantity ? 'decimal' : 'numeric'}
      min="0"
      max={max}
      step={variableQuantity ? 'any' : '1'}
      value={text}
      aria-label={ariaLabel}
      onChange={event => {
        setText(event.target.value);
        onChange(event.target.value);
      }}
    />
  );
}
