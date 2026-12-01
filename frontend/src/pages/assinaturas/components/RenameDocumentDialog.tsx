import { useRef, useState, type FormEvent } from 'react';

import { Button, Field, Input } from '../../../components/ui/ds';
import { Modal } from '../../../components/ui/Modal';

export const DOCUMENT_TITLE_MAX_LENGTH = 180;

interface RenameDocumentDialogProps {
  title: string;
  originalFileName: string;
  /** Aviso extra, ex.: o novo nome aparece no PDF final de um documento ainda não concluído. */
  notice?: string;
  saving: boolean;
  onClose: () => void;
  onSubmit: (title: string) => Promise<void>;
}

// Renomeia só a identificação do documento no app; o arquivo PDF mantém o nome original.
// Montado apenas enquanto aberto, para o campo sempre começar com o título atual.
export function RenameDocumentDialog({ title, originalFileName, notice, saving, onClose, onSubmit }: RenameDocumentDialogProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(title);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = value.trim();
    if (!next) { setError('Informe o nome do documento.'); return; }
    if (next.length > DOCUMENT_TITLE_MAX_LENGTH) { setError(`Use até ${DOCUMENT_TITLE_MAX_LENGTH} caracteres.`); return; }
    if (next === title) { onClose(); return; }
    setError('');
    try {
      await onSubmit(next);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Não foi possível renomear o documento.');
    }
  }
  return (
    <Modal open onClose={() => { if (!saving) onClose(); }} appearance="design-system" title="Renomear documento" size="sm"
      fullscreenOnMobile={false} backdropClassName="assinaturas-dialog-backdrop" closeOnEscape={!saving} showCloseButton={!saving} initialFocusRef={inputRef}
      footer={<>
        <Button variant="secondary" size="sm" onClick={onClose} disabled={saving}>Cancelar</Button>
        <Button variant="primary" type="submit" form="signature-rename-form" size="sm" loading={saving} disabled={saving}>{saving ? 'Salvando...' : 'Salvar'}</Button>
      </>}
    >
      <form id="signature-rename-form" className="signature-rename-form" onSubmit={event => void submit(event)} aria-busy={saving || undefined}>
        <Field id="signature-rename-title" label="Nome do documento" optionalText={null} errorText={error || undefined}
          helperText={`É como o documento aparece no app. O arquivo continua como "${originalFileName}".`} disabled={saving}>
          <Input ref={inputRef} size="sm" value={value} maxLength={DOCUMENT_TITLE_MAX_LENGTH} autoComplete="off"
            onChange={event => { setValue(event.target.value); if (error) setError(''); }} />
        </Field>
        {notice ? <p className="signature-rename-form__notice">{notice}</p> : null}
      </form>
    </Modal>
  );
}
