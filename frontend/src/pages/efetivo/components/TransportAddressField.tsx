import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { suggestTransportAddresses, type TransportAddress } from '../../../api/transportSimulation';
import { SearchCombobox } from '../../../components/ui/SearchCombobox';
import { useDebouncedValue } from '../../../hooks/useDebouncedValue';

const MIN_LENGTH = 4;

// Endereço com sugestões do Google. Cada consulta gasta cota: espera a digitação parar e não consulta de novo depois
// que uma sugestão foi escolhida. Sem sugestões, o texto digitado continua valendo.
export function TransportAddressField({ id, label, value, error, suggestionsEnabled, onChange }: {
  id: string;
  label: string;
  value: TransportAddress;
  error?: string;
  suggestionsEnabled: boolean;
  onChange: (value: TransportAddress) => void;
}) {
  const term = useDebouncedValue(value.placeId ? '' : value.address.trim(), 450);
  const enabled = suggestionsEnabled && term.length >= MIN_LENGTH;
  const suggestions = useQuery({
    queryKey: ['transport-simulation-addresses', term],
    queryFn: ({ signal }) => suggestTransportAddresses(term, signal),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: 10 * 60_000,
    retry: false,
    refetchOnWindowFocus: false
  });
  const items = value.address.trim().length >= MIN_LENGTH ? suggestions.data || [] : [];

  return (
    <div className="transport-address">
      <SearchCombobox
        id={id}
        label={label}
        value={value.address}
        options={items.map(item => ({ value: item.text, label: item.text }))}
        onChange={text => onChange({ address: text, placeId: items.find(item => item.text === text)?.placeId || '' })}
        placeholder="Rua, número, cidade ou nome do local"
        emptyText={!suggestionsEnabled ? 'Sugestões indisponíveis. Digite o endereço completo.'
          : value.address.trim().length < MIN_LENGTH ? `Digite ao menos ${MIN_LENGTH} letras.`
            : suggestions.isError ? suggestions.error.message
              : 'Nenhuma sugestão. Você pode usar o texto digitado.'}
        loading={suggestions.isFetching && !items.length}
        error={error}
        allowCustomValue
        filterOptions={false}
        required
        maxLength={300}
      />
    </div>
  );
}
