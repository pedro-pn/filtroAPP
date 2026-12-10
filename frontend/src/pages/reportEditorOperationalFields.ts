import type { ManualReportOperationalFieldsValue } from '../components/reports/ManualReportOperationalFields';
import { pickInternalStandby, type InternalStandbyForm } from '../utils/internalStandby';

// Estado do editor de relatório que alimenta os campos operacionais (horários, equipes, condições especiais).
// No formulário a equipe noturna se chama `nightCollaboratorIds`; nos campos, `noturnoCollaboratorIds`.
export type ReportEditorOperationalForm = Omit<
  ManualReportOperationalFieldsValue,
  'noturnoCollaboratorIds' | 'somenteNoturno' | keyof InternalStandbyForm
> & InternalStandbyForm & {
  nightCollaboratorIds: string[];
  somenteNoturno: boolean;
};

export function reportEditorOperationalFields(form: ReportEditorOperationalForm): ManualReportOperationalFieldsValue {
  return {
    arrivalTime: form.arrivalTime,
    departureTime: form.departureTime,
    lunchBreak: form.lunchBreak || '01:00:00',
    somenteNoturno: form.somenteNoturno,
    collaboratorIds: form.collaboratorIds,
    noturno: form.noturno,
    noturnoStart: form.noturnoStart,
    noturnoEnd: form.noturnoEnd,
    noturnoInterval: form.noturnoInterval || '01:00:00',
    noturnoCollaboratorIds: form.nightCollaboratorIds,
    standby: form.standby,
    standbyDuration: form.standbyDuration,
    standbyMotivo: form.standbyMotivo,
    ...pickInternalStandby(form),
    ddsDay: form.ddsDay,
    ddsDayStart: form.ddsDayStart,
    ddsDayEnd: form.ddsDayEnd,
    ddsDayThemes: form.ddsDayThemes,
    ddsNight: form.ddsNight,
    ddsNightStart: form.ddsNightStart,
    ddsNightEnd: form.ddsNightEnd,
    ddsNightThemes: form.ddsNightThemes
  };
}

// Alteração vinda dos campos operacionais, já com os nomes do formulário do editor.
export function reportEditorOperationalPatch(patch: Partial<ManualReportOperationalFieldsValue>): Partial<ReportEditorOperationalForm> {
  const { noturnoCollaboratorIds, ...rest } = patch;
  return {
    ...rest,
    ...(noturnoCollaboratorIds !== undefined ? { nightCollaboratorIds: noturnoCollaboratorIds } : {})
  };
}
