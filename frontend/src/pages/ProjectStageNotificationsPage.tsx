import { useEffect, useState } from 'react';
import { useLocation, useParams } from 'react-router';

import {
  getPublicProjectWorkflowStageSubscription,
  setPublicProjectWorkflowStageSubscriptionActive,
  type PublicProjectWorkflowStageSubscription
} from '../api/projectWorkflowStageNotifications';
import { BrandLoading } from '../components/brand/BrandLoading';
import { Alert, Button } from '../components/ui/ds';
import { PublicFlowShell } from './PublicFlowShell';

const PREVIEW: PublicProjectWorkflowStageSubscription = {
  valid: true,
  name: 'Marina Costa',
  email: 'marina@exemplo.com',
  stages: [{ key: 'MOBILIZATION', label: 'Mobilização' }, { key: 'FINISHED', label: 'Encerrado' }],
  active: true,
  disabledAt: null,
  disabledSource: null
};

// Link "Desativar estas notificações" do e-mail de avanço de etapa (Evolução do Efetivo). Abrir a página
// só consulta: a desativação exige o clique no botão (antivírus de e-mail que visitam o link não desativam).
export function ProjectStageNotificationsPage() {
  const { token = '' } = useParams();
  const location = useLocation();
  const preview = import.meta.env.DEV && new URLSearchParams(location.search).get('visualizar') === '1';
  const [data, setData] = useState<PublicProjectWorkflowStageSubscription | null>(preview ? PREVIEW : null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'invalid'>(preview ? 'ready' : 'loading');
  const [changed, setChanged] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (preview) return;
    let mounted = true;
    if (!token) {
      setStatus('invalid');
      return;
    }
    getPublicProjectWorkflowStageSubscription(token)
      .then(result => {
        if (!mounted) return;
        setData(result);
        setStatus(result.valid ? 'ready' : 'invalid');
      })
      .catch(() => { if (mounted) setStatus('invalid'); });
    return () => { mounted = false; };
  }, [preview, token]);

  async function toggle(active: boolean) {
    setError('');
    if (preview) {
      setData(current => current && { ...current, active });
      setChanged(true);
      return;
    }
    setSaving(true);
    try {
      setData(await setPublicProjectWorkflowStageSubscriptionActive(token, active));
      setChanged(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar. Tente novamente.');
    } finally {
      setSaving(false);
    }
  }

  const stages = data?.stages.map(stage => stage.label).join(', ');

  return <PublicFlowShell title="Avisos de avanço de etapa" description="E-mails da Evolução de projetos do Efetivo Filtrovali." preview={preview}>
    {status === 'loading' ? <BrandLoading label="Validando link" /> : null}
    {status === 'invalid' ? <Alert tone="danger">Link inválido ou cadastro removido. Se ainda recebe os avisos, fale com o gestor do Efetivo.</Alert> : null}
    {status === 'ready' && data ? <div className="public-flow-content" data-project-stage-notifications-public>
      <dl className="public-flow-context">
        <div><dt>Destinatário</dt><dd>{data.name || data.email}</dd></div>
        {data.name && data.email ? <div><dt>E-mail</dt><dd>{data.email}</dd></div> : null}
        {stages ? <div><dt>Etapas</dt><dd>{stages}</dd></div> : null}
      </dl>
      {data.active ? <>
        {changed ? <Alert tone="success">Avisos reativados. Você voltará a receber os e-mails dessas etapas.</Alert> : <p>Você recebe um e-mail quando um projeto avança para as etapas acima.</p>}
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Button variant="primary" loading={saving} disabled={saving} onClick={() => void toggle(false)}>Desativar estas notificações</Button>
      </> : <>
        <Alert tone="success">{changed ? 'Pronto: você não receberá mais esses avisos.' : 'Os avisos já estão desativados para este e-mail.'}</Alert>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Button variant="secondary" loading={saving} disabled={saving} onClick={() => void toggle(true)}>Reativar notificações</Button>
      </>}
    </div> : null}
  </PublicFlowShell>;
}
