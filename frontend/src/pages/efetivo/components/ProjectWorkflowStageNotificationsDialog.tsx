import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { z } from 'zod';

import {
  makeProjectWorkflowStageSubscriptionSchemas,
  PROJECT_WORKFLOW_NOTIFIABLE_STAGES
} from '../../../../../shared/schemas/project-workflow-stage-notifications.js';
import {
  createProjectWorkflowStageSubscription,
  deleteProjectWorkflowStageSubscription,
  listProjectWorkflowStageSubscriptions,
  updateProjectWorkflowStageSubscription,
  type ProjectWorkflowNotifiableStage,
  type ProjectWorkflowStageSubscription,
  type ProjectWorkflowStageSubscriptionUpdateInput
} from '../../../api/projectWorkflowStageNotifications';
import { BrandLoading } from '../../../components/brand/BrandLoading';
import { Alert, Badge, Button, Field, Input, Select, Switch } from '../../../components/ui/ds';
import { Modal } from '../../../components/ui/Modal';
import { RemoveIconButton } from '../../../components/ui/RemoveIconButton';
import { useToast } from '../../../components/ui/ToastContext';
import { PROJECT_KANBAN_STAGE_LABELS } from '../../../utils/projectWorkflow';
import '../EfetivoDialogs.css';
import './ProjectWorkflowStageNotificationsDialog.css';

const QUERY_KEY = ['project-workflow-stage-notifications'];
const ALL_STAGES = PROJECT_WORKFLOW_NOTIFIABLE_STAGES;
const schemas = makeProjectWorkflowStageSubscriptionSchemas(z);

function stageSummary(stages: readonly ProjectWorkflowNotifiableStage[]) {
  if (stages.length === ALL_STAGES.length) return 'Todas as etapas';
  return stages.map(stage => PROJECT_KANBAN_STAGE_LABELS[stage]).join(' · ');
}

function displayDate(value: string) {
  return new Date(value).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

function StagePicker({ value, disabled, onChange }: {
  value: ProjectWorkflowNotifiableStage[];
  disabled?: boolean;
  onChange: (stages: ProjectWorkflowNotifiableStage[]) => void;
}) {
  const legendId = useId();
  const all = value.length === ALL_STAGES.length;
  function toggle(stage: ProjectWorkflowNotifiableStage) {
    const next = value.includes(stage) ? value.filter(item => item !== stage) : [...value, stage];
    onChange(ALL_STAGES.filter(item => next.includes(item)));
  }
  return (
    <fieldset className="stage-notifications-picker" disabled={disabled} aria-labelledby={legendId}>
      <div className="stage-notifications-picker-head">
        <legend id={legendId}>Avisar quando o projeto avançar para</legend>
        <button type="button" className="project-workflow-link" onClick={() => onChange(all ? [] : [...ALL_STAGES])}>
          {all ? 'Limpar' : 'Marcar todas'}
        </button>
      </div>
      <div className="stage-notifications-picker-grid">
        {ALL_STAGES.map(stage => (
          <label key={stage} className={value.includes(stage) ? 'is-selected' : undefined}>
            <input type="checkbox" checked={value.includes(stage)} onChange={() => toggle(stage)} />
            <span>{PROJECT_KANBAN_STAGE_LABELS[stage]}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function SubscriptionStatus({ subscription }: { subscription: ProjectWorkflowStageSubscription }) {
  if (subscription.userInactive) return <Badge tone="danger">Conta inativa</Badge>;
  if (subscription.active) return <Badge tone="success">Ativo</Badge>;
  if (subscription.disabledSource === 'RECIPIENT') return <Badge tone="warning">Desativado pelo destinatário</Badge>;
  return <Badge tone="neutral">Pausado</Badge>;
}

function SubscriptionRow({ subscription, busy, onUpdate, onRemove }: {
  subscription: ProjectWorkflowStageSubscription;
  busy: boolean;
  onUpdate: (input: ProjectWorkflowStageSubscriptionUpdateInput) => Promise<unknown>;
  onRemove: () => Promise<unknown>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<ProjectWorkflowNotifiableStage[]>(subscription.stages);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const label = subscription.name || subscription.email || 'Destinatário';
  const disabledNote = !subscription.active && subscription.disabledAt
    ? subscription.disabledSource === 'RECIPIENT'
      ? `Desativou pelo link do e-mail em ${displayDate(subscription.disabledAt)}. Reative só se a pessoa pedir.`
      : `Pausado pelo gestor em ${displayDate(subscription.disabledAt)}.`
    : null;

  async function saveStages() {
    if (!draft.length) return;
    try {
      await onUpdate({ stages: draft });
      setEditing(false);
    } catch {
      // O aviso de erro já saiu no toast; a edição continua aberta para tentar de novo.
    }
  }

  return (
    <li className={'stage-notifications-row' + (subscription.active && !subscription.userInactive ? '' : ' is-inactive')} data-stage-subscription={subscription.id}>
      <div className="stage-notifications-row-main">
        <div className="stage-notifications-row-identity">
          <strong>{label}</strong>
          {subscription.name && subscription.email ? <small>{subscription.email}</small> : null}
          <span className="stage-notifications-row-tags">
            <Badge tone="neutral">{subscription.kind === 'USER' ? 'Conta do sistema' : 'E-mail avulso'}</Badge>
            <SubscriptionStatus subscription={subscription} />
          </span>
        </div>
        <div className="stage-notifications-row-actions">
          <Switch
            label={`Receber avisos: ${label}`}
            hideLabel
            checked={subscription.active}
            disabled={busy}
            onChange={event => void onUpdate({ active: event.target.checked }).catch(() => undefined)}
          />
          <Button variant="secondary" size="sm" disabled={busy} aria-expanded={editing} onClick={() => { setDraft(subscription.stages); setEditing(open => !open); }}>
            Etapas
          </Button>
          <RemoveIconButton label={`Remover ${label}`} disabled={busy} onClick={() => setConfirmingRemove(true)} />
        </div>
      </div>
      {editing ? (
        <div className="stage-notifications-row-edit">
          <StagePicker value={draft} disabled={busy} onChange={setDraft} />
          <div className="stage-notifications-inline-actions">
            {!draft.length ? <span className="stage-notifications-hint" role="alert">Escolha ao menos uma etapa.</span> : null}
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => setEditing(false)}>Cancelar</Button>
            <Button size="sm" loading={busy} disabled={busy || !draft.length} onClick={() => void saveStages()}>Salvar etapas</Button>
          </div>
        </div>
      ) : <p className="stage-notifications-row-stages">{stageSummary(subscription.stages)}</p>}
      {disabledNote ? <p className="stage-notifications-row-note">{disabledNote}</p> : null}
      {subscription.userInactive ? <p className="stage-notifications-row-note">A conta está inativa: nenhum aviso é enviado até ela ser reativada.</p> : null}
      {confirmingRemove ? (
        <div className="stage-notifications-confirm" role="alert">
          <span>Remover {label} dos avisos? O link de desativação dos e-mails já enviados deixa de valer.</span>
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => setConfirmingRemove(false)}>Cancelar</Button>
          <Button variant="danger" size="sm" loading={busy} disabled={busy} onClick={() => void onRemove().then(() => setConfirmingRemove(false), () => undefined)}>Remover</Button>
        </div>
      ) : null}
    </li>
  );
}

function AddSubscriptionForm({ users, subscribedUserIds, saving, onCreate }: {
  users: Array<{ id: string; name: string; email: string }>;
  subscribedUserIds: Set<string>;
  saving: boolean;
  onCreate: (input: Parameters<typeof createProjectWorkflowStageSubscription>[0]) => Promise<unknown>;
}) {
  const idPrefix = useId().replace(/:/g, '');
  const [mode, setMode] = useState<'USER' | 'EMAIL'>('USER');
  const [userId, setUserId] = useState('');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [stages, setStages] = useState<ProjectWorkflowNotifiableStage[]>([...ALL_STAGES]);
  const [error, setError] = useState('');
  const availableUsers = users.filter(user => !subscribedUserIds.has(user.id));

  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = schemas.create.safeParse(mode === 'USER' ? { userId, stages } : { email, name, stages });
    if (!parsed.success) {
      setError(mode === 'USER' && !userId ? 'Escolha a conta que vai receber os avisos.' : parsed.error.issues[0]?.message || 'Revise os dados.');
      return;
    }
    setError('');
    try {
      await onCreate(parsed.data);
      setUserId('');
      setEmail('');
      setName('');
      setStages([...ALL_STAGES]);
    } catch (createError) {
      setError(errorMessage(createError, 'Não foi possível cadastrar.'));
    }
  }

  return (
    <form className="stage-notifications-add" onSubmit={submit} aria-labelledby={`${idPrefix}-title`}>
      <h3 id={`${idPrefix}-title`}>Adicionar destinatário</h3>
      <div className="stage-notifications-mode" role="radiogroup" aria-label="Tipo de destinatário">
        {([['USER', 'Conta do sistema'], ['EMAIL', 'E-mail avulso']] as const).map(([value, text]) => (
          <label key={value} className={mode === value ? 'is-selected' : undefined}>
            <input type="radio" name={`${idPrefix}-mode`} value={value} checked={mode === value} disabled={saving} onChange={() => { setMode(value); setError(''); }} />
            <span>{text}</span>
          </label>
        ))}
      </div>
      {mode === 'USER' ? (
        <Field id={`${idPrefix}-user`} label="Conta" required helperText={availableUsers.length ? 'Só contas internas ativas com e-mail.' : 'Todas as contas com e-mail já estão cadastradas.'}>
          <Select value={userId} disabled={saving || !availableUsers.length} onChange={event => setUserId(event.target.value)}>
            <option value="">Selecione</option>
            {availableUsers.map(user => <option key={user.id} value={user.id}>{user.name} — {user.email}</option>)}
          </Select>
        </Field>
      ) : (
        <div className="efetivo-dialog-fields">
          <Field id={`${idPrefix}-email`} label="E-mail" required>
            <Input id={`${idPrefix}-email-control`} type="email" autoComplete="off" value={email} maxLength={160} disabled={saving} onChange={event => setEmail(event.target.value)} />
          </Field>
          <Field id={`${idPrefix}-name`} label="Nome" optionalText="opcional">
            <Input id={`${idPrefix}-name-control`} value={name} maxLength={120} disabled={saving} onChange={event => setName(event.target.value)} />
          </Field>
        </div>
      )}
      <StagePicker value={stages} disabled={saving} onChange={setStages} />
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div className="stage-notifications-inline-actions">
        <Button type="submit" loading={saving} disabled={saving || !stages.length}>Adicionar</Button>
      </div>
    </form>
  );
}

export function ProjectWorkflowStageNotificationsDialog({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const list = useQuery({ queryKey: QUERY_KEY, queryFn: listProjectWorkflowStageSubscriptions });
  const refresh = () => queryClient.invalidateQueries({ queryKey: QUERY_KEY });
  const create = useMutation({
    mutationFn: createProjectWorkflowStageSubscription,
    onSuccess: async () => {
      await refresh();
      toast('Destinatário cadastrado.', 'success');
    }
  });
  const update = useMutation({
    mutationFn: ({ id, input }: { id: string; input: ProjectWorkflowStageSubscriptionUpdateInput }) => updateProjectWorkflowStageSubscription(id, input),
    onSuccess: async (_, { input }) => {
      await refresh();
      toast(input.active === true ? 'Avisos reativados.' : input.active === false ? 'Avisos pausados.' : 'Etapas atualizadas.', 'success');
    },
    onError: (error: Error) => toast(errorMessage(error, 'Não foi possível salvar.'), 'error')
  });
  const remove = useMutation({
    mutationFn: deleteProjectWorkflowStageSubscription,
    onSuccess: async () => {
      await refresh();
      toast('Destinatário removido.', 'success');
    },
    onError: (error: Error) => toast(errorMessage(error, 'Não foi possível remover.'), 'error')
  });
  const busyId = (update.isPending ? update.variables?.id : undefined) || (remove.isPending ? remove.variables : undefined);
  const subscriptions = list.data?.subscriptions || [];
  const subscribedUserIds = new Set(subscriptions.map(item => item.userId).filter((id): id is string => Boolean(id)));

  return (
    <Modal
      open
      onClose={onClose}
      appearance="design-system"
      title="Notificações por e-mail"
      size="lg"
      panelClassName="efetivo-dialog stage-notifications-dialog"
      ariaDescribedBy="stage-notifications-description"
      footer={<Button variant="secondary" onClick={onClose}>Fechar</Button>}
    >
      <div className="stage-notifications-body" data-project-workflow-stage-notifications>
        <p id="stage-notifications-description" className="efetivo-dialog-description">
          Cada pessoa cadastrada recebe um e-mail quando um projeto avança para uma das etapas marcadas para ela no Kanban. Retrocessos e reaberturas não geram aviso. Todo e-mail traz um link para a própria pessoa desativar os avisos.
        </p>
        {list.isLoading ? <BrandLoading label="Carregando cadastro" /> : null}
        {list.isError ? (
          <Alert tone="danger">
            Não foi possível carregar o cadastro. <Button variant="link" size="sm" onClick={() => void list.refetch()}>Tentar novamente</Button>
          </Alert>
        ) : null}
        {list.data ? (
          <>
            <section className="stage-notifications-list" aria-labelledby="stage-notifications-list-title">
              <h3 id="stage-notifications-list-title">Destinatários ({subscriptions.length})</h3>
              {subscriptions.length ? (
                <ul>
                  {subscriptions.map(subscription => (
                    <SubscriptionRow
                      key={subscription.id}
                      subscription={subscription}
                      busy={busyId === subscription.id}
                      onUpdate={input => update.mutateAsync({ id: subscription.id, input })}
                      onRemove={() => remove.mutateAsync(subscription.id)}
                    />
                  ))}
                </ul>
              ) : <p className="stage-notifications-empty">Ninguém cadastrado ainda. Adicione abaixo quem deve receber os avisos.</p>}
            </section>
            <AddSubscriptionForm
              users={list.data.users}
              subscribedUserIds={subscribedUserIds}
              saving={create.isPending}
              onCreate={input => create.mutateAsync(input)}
            />
          </>
        ) : null}
      </div>
    </Modal>
  );
}
