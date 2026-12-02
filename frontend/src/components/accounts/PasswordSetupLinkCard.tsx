import { Alert, Button, Card, Field, Input } from '../ui/ds';
import './PasswordSetupLinkCard.css';

interface PasswordSetupLinkCardProps {
  inputId: string;
  username: string;
  url: string;
  onCopy: () => void | Promise<void>;
  title?: string;
  notice?: string;
  /** Foca (e rola até) o link ao montar: útil quando ele é gerado longe do topo da página. */
  autoFocus?: boolean;
}

const DEFAULT_TITLE = 'Link para criar a senha';
const DEFAULT_NOTICE = 'O link é de uso único e expira em 7 dias. Compartilhe apenas com o usuário desta conta.';

export function PasswordSetupLinkCard({ inputId, username, url, onCopy, title = DEFAULT_TITLE, notice = DEFAULT_NOTICE, autoFocus = false }: PasswordSetupLinkCardProps) {
  return <div className="fv-ds password-setup-link">
    <Card title={<h3>{title}</h3>}>
      <p className="password-setup-link__person">Usuário: <strong>{username}</strong></p>
      <Alert tone="info">{notice}</Alert>
      <div className="password-setup-link__controls">
        <Field id={inputId} label="Link para compartilhar" optionalText={null}>
          <Input value={url} readOnly autoFocus={autoFocus} onFocus={event => event.currentTarget.select()} />
        </Field>
        <Button variant="primary" type="button" onClick={() => void onCopy()}>Copiar link</Button>
      </div>
    </Card>
  </div>;
}
