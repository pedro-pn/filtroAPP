import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { ApiClientError } from '../../../api/client';
import { createWorkSite, updateWorkSite, WORK_SITES_QUERY_KEY, type WorkSiteView } from '../../../api/workSites';
import { Alert, Button, Field, Input } from '../../../components/ui/ds';
import { Modal } from '../../../components/ui/Modal';
import { formatCoordinates, parseCoordinates, serverFieldErrors } from './workSitesPresentation';

/*
 * Acrescentar ou ajustar o local de uma obra (ou da Sede) — feature 043, US3. A coordenada
 * pode ser digitada ("lat, lng") ou colada como link do Google Maps.
 */

export type WorkSiteFormTarget =
  | { kind: 'create'; scope: 'PROJECT' | 'SEDE'; projectId?: string; title: string }
  | { kind: 'edit'; site: WorkSiteView; title: string };

const formSchema = z.object({
  coordinates: z.string().trim()
    .min(1, 'Informe a coordenada ou cole o link do mapa.')
    .refine(value => parseCoordinates(value) !== null, 'Use "latitude, longitude" ou cole o link do Google Maps.'),
  radiusKm: z.string().trim()
    .min(1, 'Informe o raio em km.')
    .refine(value => {
      const number = Number(value.replace(',', '.'));
      return Number.isFinite(number) && number >= 0.2 && number <= 50;
    }, 'O raio vai de 0,2 a 50 km.'),
  label: z.string().trim().min(1, 'Informe um nome para o local.').max(120, 'Use no máximo 120 caracteres.'),
  referenceAddress: z.string().trim().max(300, 'Use no máximo 300 caracteres.')
});
type FormValues = z.infer<typeof formSchema>;

function defaults(target: WorkSiteFormTarget | null): FormValues {
  if (target?.kind === 'edit') {
    return {
      coordinates: formatCoordinates(target.site.latitude, target.site.longitude),
      radiusKm: String(target.site.radiusM / 1000).replace('.', ','),
      label: target.site.label,
      referenceAddress: target.site.referenceAddress || ''
    };
  }
  return { coordinates: '', radiusKm: '2', label: target?.kind === 'create' && target.scope === 'SEDE' ? 'Sede' : '', referenceAddress: '' };
}

export function WorkSiteFormModal({ target, onClose }: { target: WorkSiteFormTarget | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const { register, handleSubmit, reset, setError, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: defaults(target)
  });
  useEffect(() => { reset(defaults(target)); }, [target, reset]);

  const save = useMutation({
    mutationFn: async (values: FormValues) => {
      const changes = { coordinates: values.coordinates, radiusKm: Number(values.radiusKm.replace(',', '.')), label: values.label };
      if (target?.kind === 'edit') return updateWorkSite(target.site.id, { action: 'UPDATE', ...changes });
      return createWorkSite({
        ...changes,
        ...(values.referenceAddress ? { referenceAddress: values.referenceAddress } : {}),
        scope: target?.kind === 'create' ? target.scope : 'PROJECT',
        ...(target?.kind === 'create' && target.projectId ? { projectId: target.projectId } : {})
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: [WORK_SITES_QUERY_KEY] });
      await queryClient.invalidateQueries({ queryKey: ['allocation-review-week'] });
      onClose();
    },
    onError: (error: Error) => {
      const fields = serverFieldErrors((error as ApiClientError & { fields?: unknown }).fields);
      for (const [name, message] of Object.entries(fields)) {
        if (name in formSchema.shape) setError(name as keyof FormValues, { message });
      }
    }
  });

  const serverError = save.error && !Object.keys(serverFieldErrors((save.error as ApiClientError & { fields?: unknown }).fields)).length
    ? save.error.message
    : null;
  const invalidClass = (name: keyof FormValues) => `field-group${errors[name] ? ' field-invalid' : ''}`;

  return (
    <Modal
      open={Boolean(target)}
      onClose={onClose}
      closeOnEscape={!save.isPending}
      appearance="design-system"
      title={target?.title || 'Local'}
      size="md"
      panelClassName="efetivo-dialog work-site-form"
      footer={<>
        <Button variant="secondary" size="sm" onClick={onClose} disabled={save.isPending}>Cancelar</Button>
        <Button variant="primary" size="sm" type="submit" form="work-site-form" loading={save.isPending}>Salvar local</Button>
      </>}
    >
      <form id="work-site-form" className="efetivo-dialog-form admin-form-grid" noValidate onSubmit={handleSubmit(values => save.mutate(values))}>
        {serverError ? <Alert tone="danger">{serverError}</Alert> : null}
        <Field id="work-site-coordinates" className={invalidClass('coordinates')} label="Coordenada ou link do mapa" required
          helperText="Ex.: -26.12345, -48.54321 ou o link copiado do Google Maps." errorText={errors.coordinates?.message}>
          <Input autoComplete="off" spellCheck={false} {...register('coordinates')} />
        </Field>
        <Field id="work-site-radius" className={invalidClass('radiusKm')} label="Raio (km)" required
          helperText="Batidas a até esta distância do ponto contam como dentro do local." errorText={errors.radiusKm?.message}>
          <Input inputMode="decimal" autoComplete="off" {...register('radiusKm')} />
        </Field>
        <Field id="work-site-label" className={invalidClass('label')} label="Nome do local" required errorText={errors.label?.message}>
          <Input autoComplete="off" {...register('label')} />
        </Field>
        {target?.kind === 'create' ? (
          <Field id="work-site-address" className={invalidClass('referenceAddress')} label="Endereço de referência" errorText={errors.referenceAddress?.message}>
            <Input autoComplete="off" {...register('referenceAddress')} />
          </Field>
        ) : null}
      </form>
    </Modal>
  );
}
