import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';

import { ApiClientError } from '../../../api/client';
import {
  resolveReconciliation,
  WORK_SITES_QUERY_KEY,
  type ReconciliationDecision,
  type ReconciliationView,
  type WorkSiteProjectRow
} from '../../../api/workSites';
import { Alert, Badge, Button, Field, Input } from '../../../components/ui/ds';
import { Modal } from '../../../components/ui/Modal';
import { useConfirmDialog } from '../../../components/ui/useConfirmDialog';
import { formatDistance, mapUrl } from './allocationReviewPresentation';
import { formatCoordinates, formatRadius, parseCoordinates, RECONCILIATION_TITLES, serverFieldErrors } from './workSitesPresentation';
import './AllocationReviewBoard.css';
import './WorkSitesSection.css';

/*
 * Conciliação entre o local da obra e onde as batidas confirmadas se concentram (feature 043,
 * US4). Quem decide é o responsável pela conferência (D3).
 */

const DECISIONS: Array<{ value: ReconciliationDecision; label: string; detail: string; needsSite?: boolean }> = [
  { value: 'USE_OBSERVED', label: 'Usar o local observado', detail: 'Cria o local onde as batidas se concentram e descarta o local comparado.' },
  { value: 'KEEP_EXISTING', label: 'Manter o local atual', detail: 'Confirma o local atual; as batidas observadas ficam como estão.', needsSite: true },
  { value: 'KEEP_BOTH', label: 'Manter os dois', detail: 'A obra tem mais de uma frente: o local atual e o observado passam a valer.', needsSite: true },
  { value: 'MANUAL', label: 'Ajustar manualmente', detail: 'Informe você o local correto (coordenada ou link do mapa).' }
];

const formSchema = z.object({
  decision: z.enum(['USE_OBSERVED', 'KEEP_EXISTING', 'KEEP_BOTH', 'MANUAL'], { error: 'Escolha uma decisão.' }),
  coordinates: z.string().trim(),
  radiusKm: z.string().trim(),
  label: z.string().trim().max(120, 'Use no máximo 120 caracteres.')
}).superRefine((value, context) => {
  if (value.decision !== 'MANUAL') return;
  if (!value.coordinates) context.addIssue({ code: 'custom', path: ['coordinates'], message: 'Informe a coordenada ou cole o link do mapa.' });
  else if (!parseCoordinates(value.coordinates)) context.addIssue({ code: 'custom', path: ['coordinates'], message: 'Use "latitude, longitude" ou cole o link do Google Maps.' });
  const radius = Number(value.radiusKm.replace(',', '.'));
  if (!value.radiusKm || !Number.isFinite(radius) || radius < 0.2 || radius > 50) context.addIssue({ code: 'custom', path: ['radiusKm'], message: 'O raio vai de 0,2 a 50 km.' });
  if (!value.label) context.addIssue({ code: 'custom', path: ['label'], message: 'Informe um nome para o local.' });
});
type FormValues = z.infer<typeof formSchema>;

function defaults(reconciliation: ReconciliationView | null): FormValues {
  return {
    decision: reconciliation?.recommendedDecision || ('' as ReconciliationDecision),
    coordinates: '',
    radiusKm: '2',
    label: ''
  };
}

export function WorkSiteReconciliationModal({ row, onClose }: { row: WorkSiteProjectRow | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const { confirm, confirmDialog } = useConfirmDialog('design-system');
  const reconciliation = row?.openReconciliation || null;
  const compared = row?.sites.find(site => site.id === reconciliation?.siteId) || null;
  const { register, handleSubmit, reset, setError, control, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: defaults(reconciliation)
  });
  useEffect(() => { reset(defaults(reconciliation)); }, [reconciliation, reset]);
  const decision = useWatch({ control, name: 'decision' });

  const save = useMutation({
    mutationFn: (values: FormValues) => resolveReconciliation(reconciliation!.id, {
      decision: values.decision,
      ...(values.decision === 'MANUAL'
        ? { manual: { coordinates: values.coordinates, radiusKm: Number(values.radiusKm.replace(',', '.')), label: values.label } }
        : {})
    }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: [WORK_SITES_QUERY_KEY] }),
        queryClient.invalidateQueries({ queryKey: ['allocation-review-pending'] }),
        queryClient.invalidateQueries({ queryKey: ['allocation-review-week'] })
      ]);
      onClose();
    },
    onError: (error: Error) => {
      const fields = serverFieldErrors((error as ApiClientError & { fields?: unknown }).fields);
      for (const [name, message] of Object.entries(fields)) {
        if (['coordinates', 'radiusKm', 'label', 'decision'].includes(name)) setError(name as keyof FormValues, { message });
      }
    }
  });

  async function submit(values: FormValues) {
    if (values.decision === 'USE_OBSERVED' && compared) {
      const ok = await confirm({
        title: 'Usar o local observado?',
        description: `"${compared.label}" deixa de valer para esta obra e o local observado passa a ser usado para avaliar as batidas.`,
        confirmLabel: 'Usar o observado',
        danger: false
      });
      if (!ok) return;
    }
    save.mutate(values);
  }

  if (!row || !reconciliation) return null;
  const observedUrl = mapUrl(reconciliation.observedLatitude, reconciliation.observedLongitude);
  const comparedUrl = compared ? mapUrl(compared.latitude, compared.longitude) : null;
  const serverError = save.error && !Object.keys(serverFieldErrors((save.error as ApiClientError & { fields?: unknown }).fields)).length ? save.error.message : null;
  const fieldClass = (name: keyof FormValues) => `field-group${errors[name] ? ' field-invalid' : ''}`;

  return (
    <Modal
      open
      onClose={onClose}
      closeOnEscape={!save.isPending}
      appearance="design-system"
      title={`${RECONCILIATION_TITLES[reconciliation.kind]} · ${row.project.code}`}
      size="md"
      panelClassName="efetivo-dialog work-site-reconciliation"
      footer={<>
        <Button variant="secondary" size="sm" onClick={onClose} disabled={save.isPending}>Cancelar</Button>
        <Button variant="primary" size="sm" type="submit" form="work-site-reconciliation-form" loading={save.isPending}>Confirmar decisão</Button>
      </>}
    >
      <div className="work-site-reconciliation__compare">
        <section aria-label="Local observado pelo GPS">
          <h3>Observado pelo GPS</h3>
          <p>{reconciliation.punchCount} batidas confirmadas em {reconciliation.dayCount} dias · dispersão {formatRadius(reconciliation.observedSpreadM)}</p>
          <p className="work-site-item__coords">{formatCoordinates(reconciliation.observedLatitude, reconciliation.observedLongitude)}</p>
          {observedUrl ? <a href={observedUrl} target="_blank" rel="noopener noreferrer">ver no mapa</a> : null}
        </section>
        <section aria-label="Local atual da obra">
          <h3>Local atual</h3>
          {compared ? (
            <>
              <p>{compared.label}{reconciliation.distanceM != null ? ` · a ${formatDistance(reconciliation.distanceM)} do observado` : ''}</p>
              {compared.referenceAddress ? <p>{compared.referenceAddress}</p> : null}
              {comparedUrl ? <a href={comparedUrl} target="_blank" rel="noopener noreferrer">ver no mapa</a> : null}
            </>
          ) : <p>A obra ainda não tem local cadastrado.</p>}
        </section>
      </div>

      <form id="work-site-reconciliation-form" className="efetivo-dialog-form" noValidate onSubmit={handleSubmit(submit)}>
        {serverError ? <Alert tone="danger">{serverError}</Alert> : null}
        <fieldset className="allocation-review-options">
          <legend>O que fazer</legend>
          {DECISIONS.filter(item => !item.needsSite || compared).map(item => (
            <label key={item.value} className={`allocation-review-option${decision === item.value ? ' is-checked' : ''}`}>
              <input type="radio" value={item.value} {...register('decision')} />
              <span className="allocation-review-option__label">
                {item.label}
                {reconciliation.recommendedDecision === item.value ? <Badge tone="brand">recomendado</Badge> : null}
              </span>
              <span className="allocation-review-option__detail work-site-decision__detail">{item.detail}</span>
            </label>
          ))}
          {errors.decision ? <p className="field-error" role="alert">{errors.decision.message}</p> : null}
        </fieldset>
        {decision === 'MANUAL' ? (
          <div className="admin-form-grid">
            <Field id="reconciliation-coordinates" className={fieldClass('coordinates')} label="Coordenada ou link do mapa" required errorText={errors.coordinates?.message}>
              <Input autoComplete="off" spellCheck={false} {...register('coordinates')} />
            </Field>
            <Field id="reconciliation-radius" className={fieldClass('radiusKm')} label="Raio (km)" required errorText={errors.radiusKm?.message}>
              <Input inputMode="decimal" autoComplete="off" {...register('radiusKm')} />
            </Field>
            <Field id="reconciliation-label" className={fieldClass('label')} label="Nome do local" required errorText={errors.label?.message}>
              <Input autoComplete="off" {...register('label')} />
            </Field>
          </div>
        ) : null}
      </form>
      {confirmDialog}
    </Modal>
  );
}
