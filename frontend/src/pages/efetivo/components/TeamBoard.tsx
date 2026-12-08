import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react';

import {
  addMissionAllocation,
  createMissionAllocationCycle,
  getPlanningAvailability,
  initializeMissionAllocationCycles,
  listPlanningAbsences,
  listPlanningMissions,
  updateMissionAllocationCycle,
  updateMissionAllocationPeriod,
  type PlanningAbsence,
  type PlanningMission
} from '../../../api/efetivoPlanning';
import { EyeOff, Trash2 } from 'lucide-react';
import { Alert, Button, Card, Field, IconButton, Input, MetricCard, Skeleton } from '../../../components/ui/ds';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { Modal } from '../../../components/ui/Modal';
import { useToast } from '../../../components/ui/ToastContext';
import { useUsefulQueryContent } from '../../../observability/useUsefulContent';
import { displayDateOnly } from '../../../utils/calendarGrid';
import { collaboratorSkillEntries, collaboratorSkillLevelMeta, type CollaboratorSkillLevels } from '../../../../../shared/modules/collaborator-skills.js';
import '../../../components/efetivo/CollaboratorSkillTags.css';
import { refreshMissionPlanningQueries } from '../../../utils/efetivoPlanningQueries';
import { MissionAllocationModal } from './MissionAllocationModal';
import { CollaboratorDocumentChips } from './CollaboratorDocumentChips';
import './TeamBoard.css';

// Rascunho visual: nada é enviado ao servidor. As trocas ficam só nesta aba do navegador.
type Place = string;
const FREE = 'free';
const LEAVE = 'leave';
const DAYOFF = 'dayoff';
const TRAINING = 'training';
const BASE = 'base';
const FIXED: Array<{ id: Place; name: string; hint: string }> = [
  { id: LEAVE, name: 'Férias e afastamentos', hint: 'Indisponíveis na data' },
  { id: DAYOFF, name: 'Folga', hint: 'Folga na data' },
  { id: TRAINING, name: 'Treinamentos', hint: 'Somente rascunho' },
  { id: BASE, name: 'Base e atividades internas', hint: 'Somente rascunho' }
];

// Só a desmobilização efetiva (returnDate) encerra a missão: passada a previsão sem desmobilizar, a equipe segue alocada.
const OPEN_END = '9999-12-31';
function nextDay(date: string) {
  const d = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

// Retorno previsto: dia seguinte ao fim da ausência (emendando ausências consecutivas do mesmo colaborador).
function returnDates(absences: PlanningAbsence[], date: string) {
  const byPerson = new Map<string, PlanningAbsence[]>();
  // A API pode devolver a data como ISO completo; o quadro compara sempre por dia (AAAA-MM-DD).
  for (const raw of absences) {
    const item = { ...raw, startDate: raw.startDate.slice(0, 10), endDate: raw.endDate.slice(0, 10) };
    byPerson.set(item.collaboratorId, [...(byPerson.get(item.collaboratorId) || []), item]);
  }
  const result = new Map<string, { type: PlanningAbsence['type']; returnDate: string }>();
  for (const [id, items] of byPerson) {
    const current = items.find(item => item.startDate <= date && date <= item.endDate);
    if (!current) continue;
    let end = current.endDate;
    for (let moved = true; moved;) {
      moved = false;
      for (const item of items) if (item.startDate <= nextDay(end) && item.endDate > end) { end = item.endDate; moved = true; }
    }
    result.set(id, { type: current.type, returnDate: nextDay(end) });
  }
  return result;
}

function missionEnd(mission: PlanningMission) {
  return mission.returnDate || (mission.stage === 'FINISHED' ? mission.executionEndDate : OPEN_END);
}

// Projeto só de previsão: existe apenas neste navegador e nunca vira projeto ou missão.
interface LocalWork { id: string; name: string; startDate: string; endDate: string; required: number }
const LOCAL_PREFIX = 'local:';

function readLocalWorks(key: string): LocalWork[] {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(key) || '[]');
    return Array.isArray(parsed) ? parsed.filter(item => item && typeof item.id === 'string' && typeof item.name === 'string') : [];
  } catch { return []; }
}

function LocalWorkDialog({ work, onCancel, onSave }: { work: LocalWork | 'new'; onCancel: () => void; onSave: (value: Omit<LocalWork, 'id'>) => void }) {
  const current = work === 'new' ? null : work;
  const [name, setName] = useState(current?.name || '');
  const [startDate, setStartDate] = useState(current?.startDate || '');
  const [endDate, setEndDate] = useState(current?.endDate || '');
  const [required, setRequired] = useState(current?.required ? String(current.required) : '');
  const datesValid = !startDate || !endDate || endDate >= startDate;
  const valid = name.trim().length > 0 && datesValid;
  function submit(event: FormEvent) {
    event.preventDefault();
    if (valid) onSave({ name: name.trim(), startDate, endDate, required: Math.max(0, Math.floor(Number(required) || 0)) });
  }
  return (
    <Modal
      open
      onClose={onCancel}
      appearance="design-system"
      title={current ? 'Editar projeto de previsão' : 'Adicionar projeto de previsão'}
      size="sm"
      fullscreenOnMobile={false}
      panelClassName="efetivo-dialog"
      footer={<>
        <Button variant="secondary" onClick={onCancel}>Cancelar</Button>
        <Button variant="primary" type="submit" form="team-board-local-form" disabled={!valid}>Salvar</Button>
      </>}
    >
      <form id="team-board-local-form" className="efetivo-dialog-form" onSubmit={submit}>
        <p className="efetivo-dialog-description">Serve só para planejar. Não cria projeto nem missão e fica visível apenas para você, nesta aba do navegador.</p>
        <Field id="team-board-local-name" label="Nome do projeto" required>
          <Input value={name} onChange={event => setName(event.target.value)} maxLength={80} autoFocus />
        </Field>
        <Field id="team-board-local-start" label="Mobilização" optionalText="">
          <Input type="date" value={startDate} onChange={event => setStartDate(event.target.value)} />
        </Field>
        <Field id="team-board-local-end" label="Desmobilização" optionalText="" errorText={datesValid ? undefined : 'Deve ser igual ou posterior à mobilização.'}>
          <Input type="date" value={endDate} min={startDate || undefined} invalid={!datesValid} onChange={event => setEndDate(event.target.value)} />
        </Field>
        <Field id="team-board-local-required" label="Pessoas previstas" optionalText="">
          <Input type="number" min={0} max={999} value={required} onChange={event => setRequired(event.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}

function readHidden(key: string): Record<string, string> {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(key) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}

function HiddenPeopleDialog({ hidden, onShow, onShowAll, onClose }: { hidden: Array<[string, string]>; onShow: (id: string) => void; onShowAll: () => void; onClose: () => void }) {
  return (
    <Modal
      open
      onClose={onClose}
      appearance="design-system"
      title="Colaboradores ocultos"
      size="sm"
      fullscreenOnMobile={false}
      panelClassName="efetivo-dialog"
      footer={hidden.length ? <Button variant="secondary" onClick={onShowAll}>Mostrar todos</Button> : undefined}
    >
      <p className="efetivo-dialog-description">Colaboradores ocultos não aparecem no quadro nem entram nos indicadores. A escolha vale só para você, nesta aba do navegador.</p>
      {hidden.length ? (
        <ul className="efetivo-team__hidden-list">
          {hidden.map(([id, name]) => (
            <li key={id}><span>{name}</span><Button size="sm" variant="secondary" onClick={() => onShow(id)}>Mostrar</Button></li>
          ))}
        </ul>
      ) : <p className="efetivo-team__empty">Nenhum colaborador oculto.</p>}
    </Modal>
  );
}

function storageKey(userKey: string, date: string) {
  return `efetivo-team-board:${userKey}:${date}`;
}

function readDraft(key: string): Record<string, Place> {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(key) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}

export function TeamBoard({ date, jobRoleId, userKey, canManage = false }: { date: string; jobRoleId?: string; userKey: string; canManage?: boolean }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const availability = useQuery({
    queryKey: ['efetivo-team-board-people', date, jobRoleId || 'all'],
    queryFn: () => getPlanningAvailability(date, date, jobRoleId)
  });
  const missions = useQuery({ queryKey: ['efetivo-team-board-missions'], queryFn: () => listPlanningMissions() });
  const absences = useQuery({
    queryKey: ['efetivo-team-board-absences', date],
    queryFn: () => listPlanningAbsences({ startDate: date, endDate: date })
  });
  const absenceByPerson = useMemo(() => returnDates(absences.data || [], date), [absences.data, date]);
  useUsefulQueryContent('efetivo:quadro-equipes', 'TeamBoard', [availability, missions]);

  const key = storageKey(userKey, date);
  const [draft, setDraft] = useState<Record<string, Place>>(() => readDraft(key));
  useEffect(() => setDraft(readDraft(key)), [key]);
  useEffect(() => {
    try {
      if (Object.keys(draft).length) sessionStorage.setItem(key, JSON.stringify(draft));
      else sessionStorage.removeItem(key);
    } catch { /* sessionStorage indisponível: o rascunho só vale enquanto a aba estiver aberta */ }
  }, [draft, key]);

  const localKey = `efetivo-team-board-local:${userKey}`;
  const [localWorks, setLocalWorks] = useState<LocalWork[]>(() => readLocalWorks(localKey));
  const [localDialog, setLocalDialog] = useState<LocalWork | 'new' | null>(null);
  useEffect(() => {
    try {
      if (localWorks.length) sessionStorage.setItem(localKey, JSON.stringify(localWorks));
      else sessionStorage.removeItem(localKey);
    } catch { /* sem sessionStorage: vale só enquanto a aba estiver aberta */ }
  }, [localWorks, localKey]);
  const saveLocalWork = (value: Omit<LocalWork, 'id'>) => {
    setLocalWorks(current => localDialog && localDialog !== 'new'
      ? current.map(item => item.id === localDialog.id ? { ...item, ...value } : item)
      : [...current, { id: `${LOCAL_PREFIX}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, ...value }]);
    setLocalDialog(null);
  };

  const hiddenKey = `efetivo-team-board-hidden:${userKey}`;
  const [hiddenPeople, setHiddenPeople] = useState<Record<string, string>>(() => readHidden(hiddenKey));
  const [hiddenDialog, setHiddenDialog] = useState(false);
  useEffect(() => {
    try {
      if (Object.keys(hiddenPeople).length) sessionStorage.setItem(hiddenKey, JSON.stringify(hiddenPeople));
      else sessionStorage.removeItem(hiddenKey);
    } catch { /* sem sessionStorage: vale só enquanto a aba estiver aberta */ }
  }, [hiddenPeople, hiddenKey]);

  const [search, setSearch] = useState('');
  // Balão de habilidades ao passar o mouse (ou focar) no nome; fixed para não ser cortado pela lista rolável.
  // Também resume a documentação do RH na data (só os códigos), consultada ao passar o mouse.
  const [skillTip, setSkillTip] = useState<{ collaboratorId: string; name: string; skills: CollaboratorSkillLevels | undefined; left: number; top?: number; bottom?: number } | null>(null);
  const showSkills = (target: HTMLElement, collaboratorId: string, name: string, skills: CollaboratorSkillLevels | undefined) => {
    const rect = target.getBoundingClientRect();
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - 300));
    setSkillTip(rect.bottom > window.innerHeight - 340
      ? { collaboratorId, name, skills, left, bottom: window.innerHeight - rect.top + 6 }
      : { collaboratorId, name, skills, left, top: rect.bottom + 6 });
  };
  const [selected, setSelected] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [overPlace, setOverPlace] = useState<Place | null>(null);
  const [tv, setTv] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const activeMissions = useMemo(() => (missions.data || [])
    .filter(item => item.scheduleStatus !== 'CANCELLED' && item.plan?.kind !== 'SCENARIO'
      && item.mobilizationDate <= date && date <= missionEnd(item))
    .sort((a, b) => a.project.code.localeCompare(b.project.code, 'pt-BR')), [missions.data, date]);

  // Situação oficial de cada pessoa na data: de onde o rascunho parte.
  const base = useMemo(() => {
    const map = new Map<string, Place>();
    for (const mission of activeMissions) {
      for (const allocation of mission.allocations) {
        const from = allocation.mobilizationDate || mission.mobilizationDate;
        const to = allocation.demobilizationDate || missionEnd(mission);
        if (from <= date && date <= to) map.set(allocation.collaboratorId, mission.id);
      }
    }
    for (const person of availability.data?.people || []) {
      if (map.has(person.id)) continue;
      const status = person.days[0]?.status;
      if (status === 'ON_VACATION' || status === 'OFFSHORE_FATIGUE' || status === 'OTHER_UNAVAILABLE') {
        map.set(person.id, absenceByPerson.get(person.id)?.type === 'FOLGA' ? DAYOFF : LEAVE);
      } else map.set(person.id, FREE);
    }
    return map;
  }, [activeMissions, availability.data, date, absenceByPerson]);

  const validPlaces = useMemo(() => new Set<Place>([FREE, LEAVE, DAYOFF, TRAINING, BASE, ...activeMissions.map(item => item.id), ...localWorks.map(item => item.id)]), [activeMissions, localWorks]);
  const people = useMemo(() => (availability.data?.people || []).filter(person => !(person.id in hiddenPeople)).map(person => {
    const override = draft[person.id];
    return { ...person, place: override && validPlaces.has(override) ? override : base.get(person.id) || FREE };
  }), [availability.data, draft, base, validPlaces, hiddenPeople]);
  // Desfazer: vale por 5 s depois de ocultar um colaborador ou removê-lo de uma missão.
  const [undo, setUndo] = useState<{ id: number; message: string; restore: () => void } | null>(null);
  useEffect(() => {
    if (!undo) return undefined;
    const timer = window.setTimeout(() => setUndo(null), 5000);
    return () => window.clearTimeout(timer);
  }, [undo]);
  const offerUndo = (message: string, restore: () => void) => setUndo({ id: Date.now(), message, restore });
  const hideCollaborator = (id: string, name: string) => {
    setSelected(null);
    setHiddenPeople(current => ({ ...current, [id]: name }));
    offerUndo(`${name} ocultado do quadro.`, () => setHiddenPeople(current => { const next = { ...current }; delete next[id]; return next; }));
  };
  const removeFromWork = (id: string, name: string) => {
    const previous = draft[id];
    move(id, FREE);
    offerUndo(`${name} removido da equipe.`, () => setDraft(current => {
      const next = { ...current };
      if (previous === undefined) delete next[id]; else next[id] = previous;
      return next;
    }));
  };

  // Aplicar no efetivo: só o que envolve uma missão é gravado (entrar, sair ou trocar de obra).
  // Férias, treinamento, base e projetos de previsão continuam sendo só rascunho.
  const [cyclesTarget, setCyclesTarget] = useState<{ missionId: string; allocationId: string } | null>(null);
  const [applyOpen, setApplyOpen] = useState(false);
  const [applying, setApplying] = useState(false);
  const missionIds = useMemo(() => new Set(activeMissions.map(item => item.id)), [activeMissions]);
  const changes = useMemo(() => Object.entries(draft)
    .filter(([id, place]) => validPlaces.has(place) && base.get(id) !== place)
    .map(([id, to]) => ({ id, from: base.get(id) || FREE, to }))
    .filter(item => missionIds.has(item.from) || missionIds.has(item.to)), [draft, validPlaces, base, missionIds]);
  const draftOnly = Object.keys(draft).filter(id => validPlaces.has(draft[id]) && base.get(id) !== draft[id]).length - changes.length;

  const applyChanges = async () => {
    setApplying(true);
    const failures: string[] = [];
    const done = new Set<string>();
    const day = (value: string) => value.slice(0, 10);
    const missionsById = new Map((missions.data || []).map(item => [item.id, item]));
    const nameOf = (id: string) => availability.data?.people.find(person => person.id === id)?.name || 'Colaborador';
    const leave = async (mission: PlanningMission, collaboratorId: string) => {
      const allocation = mission.allocations.find(item => item.collaboratorId === collaboratorId);
      if (!allocation) return;
      let cycles = allocation.cycles || [];
      if (!cycles.length && !allocation.mobilizationDate && !allocation.demobilizationDate) cycles = await initializeMissionAllocationCycles(mission.id, allocation.id);
      if (cycles.length) {
        const open = cycles.find(cycle => !cycle.demobilizationDate);
        if (open) await updateMissionAllocationCycle(mission.id, allocation.id, open.id, { mobilizationDate: day(open.mobilizationDate), demobilizationDate: date });
      } else {
        await updateMissionAllocationPeriod(mission.id, allocation.id, { mobilizationDate: day(allocation.mobilizationDate || mission.mobilizationDate), demobilizationDate: date });
      }
    };
    const enter = async (mission: PlanningMission, collaboratorId: string) => {
      const existing = mission.allocations.find(item => item.collaboratorId === collaboratorId);
      if (existing?.cycles?.length && existing.cycles.every(cycle => cycle.demobilizationDate)) {
        await createMissionAllocationCycle(mission.id, existing.id, { mobilizationDate: date });
        return;
      }
      const jobRoleId = availability.data?.people.find(person => person.id === collaboratorId)?.jobRoleId;
      if (!jobRoleId) throw new Error('Colaborador sem cargo operacional.');
      await addMissionAllocation(mission.id, { collaboratorId, jobRoleId, mobilizationDate: date });
    };
    // Saídas primeiro, para a entrada na nova obra não bater com a anterior.
    for (const item of [...changes].sort((a, b) => Number(missionIds.has(b.from)) - Number(missionIds.has(a.from)))) {
      try {
        const from = missionsById.get(item.from);
        const to = missionsById.get(item.to);
        if (from) await leave(from, item.id);
        if (to) await enter(to, item.id);
        done.add(item.id);
      } catch (error) {
        failures.push(`${nameOf(item.id)}: ${(error as Error).message || 'falha ao gravar'}`);
      }
    }
    setDraft(current => { const next = { ...current }; for (const id of done) delete next[id]; return next; });
    await refreshMissionPlanningQueries(queryClient);
    await Promise.all([missions.refetch(), availability.refetch(), absences.refetch()]);
    setApplying(false);
    setApplyOpen(false);
    if (done.size) toast(`${done.size} alteração(ões) aplicada(s) no efetivo.`, 'success');
    if (failures.length) toast(`Não aplicado: ${failures.join(' · ')}`, 'error');
  };

  const move = useCallback((personId: string, place: Place) => {
    setSelected(null);
    setDraft(current => {
      const next = { ...current };
      if (base.get(personId) === place) delete next[personId]; else next[personId] = place;
      return next;
    });
  }, [base]);

  const toggleTv = useCallback(() => {
    setSelected(null);
    setTv(current => {
      const next = !current;
      if (next) void rootRef.current?.requestFullscreen?.().catch(() => undefined);
      else if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined);
      return next;
    });
  }, []);
  // Em tela cheia o navegador reserva o Esc para sair. Onde há bloqueio de teclado (Chrome/Edge) o Esc
  // chega à página: com o diálogo aberto ele só fecha o diálogo; sem diálogo, sai da tela cheia.
  const dialogOpenRef = useRef(false);
  dialogOpenRef.current = Boolean(localDialog) || hiddenDialog;
  useEffect(() => {
    if (!tv) return undefined;
    const keyboard = (navigator as Navigator & { keyboard?: { lock?: (keys: string[]) => Promise<void>; unlock?: () => void } }).keyboard;
    void keyboard?.lock?.(['Escape']).catch(() => undefined);
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || dialogOpenRef.current) return;
      setTv(false);
      if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      keyboard?.unlock?.();
    };
  }, [tv]);
  useEffect(() => {
    const onChange = () => { if (!document.fullscreenElement) setTv(false); };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  if (availability.isError || missions.isError) {
    return <Alert tone="danger" title="Não foi possível carregar o quadro" action={{ label: 'Tentar novamente', onClick: () => { void availability.refetch(); void missions.refetch(); } }}>Verifique a conexão e tente novamente.</Alert>;
  }
  if (availability.isLoading || missions.isLoading || !availability.data) {
    return <Card padding="sm" aria-label="Carregando quadro de equipes"><Skeleton variant="card" decorative /></Card>;
  }

  const term = search.trim().toLocaleLowerCase('pt-BR');
  const free = people
    .filter(person => person.place === FREE && (!term || `${person.name} ${person.role}`.toLocaleLowerCase('pt-BR').includes(term)))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const inPlace = (place: Place) => people.filter(person => person.place === place).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const totalFree = people.filter(person => person.place === FREE).length;
  const inMissions = people.filter(person => activeMissions.some(item => item.id === person.place)).length;
  const changed = Object.keys(draft).filter(id => base.get(id) !== draft[id] && validPlaces.has(draft[id])).length;
  // O modo TV só muda o layout: arrastar e adicionar projeto continuam valendo.
  const editable = true;

  const dropProps = (place: Place) => ({
    onDragOver: (event: DragEvent) => { if (!editable) return; event.preventDefault(); setOverPlace(place); },
    onDragLeave: (event: DragEvent) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOverPlace(current => current === place ? null : current); },
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      setOverPlace(null);
      setDragging(null);
      const id = event.dataTransfer.getData('text/plain') || dragging;
      if (editable && id) move(id, place);
    },
    onClick: () => { if (editable && selected) move(selected, place); }
  });

  const renderPerson = (person: (typeof people)[number]) => {
    const inWork = person.place !== FREE && !FIXED.some(item => item.id === person.place);
    const absence = absenceByPerson.get(person.id);
    const onLeave = Boolean(absence) && base.get(person.id) === person.place && (person.place === LEAVE || person.place === DAYOFF);
    const allocationHere = canManage && base.get(person.id) === person.place
      ? activeMissions.find(item => item.id === person.place)?.allocations.find(item => item.collaboratorId === person.id)
      : undefined;
    const returnLabel = absence ? `Retorno previsto: ${displayDateOnly(absence.returnDate)}` : '';
    return (
      <div
        key={person.id}
        className={`efetivo-team-person${selected === person.id ? ' is-selected' : ''}${dragging === person.id ? ' is-dragging' : ''}`}
        draggable={editable}
        onDragStart={event => { setSkillTip(null); setDragging(person.id); event.dataTransfer.setData('text/plain', person.id); event.dataTransfer.effectAllowed = 'move'; }}
        onDragEnd={() => { setDragging(null); setOverPlace(null); }}
      >
        <button
          type="button"
          className="efetivo-team-person__main"
          aria-pressed={selected === person.id}
          onMouseEnter={event => showSkills(event.currentTarget, person.id, person.name, person.skillLevels)}
          onFocus={event => showSkills(event.currentTarget, person.id, person.name, person.skillLevels)}
          onMouseLeave={() => setSkillTip(null)}
          onBlur={() => setSkillTip(null)}
          onClick={event => {
            event.stopPropagation();
            if (allocationHere) { setCyclesTarget({ missionId: person.place, allocationId: allocationHere.id }); return; }
            if (editable) setSelected(current => current === person.id ? null : person.id);
          }}
        >
          <strong>{person.name}</strong>
          <small>{person.role}</small>
          {onLeave ? <small className="efetivo-team-person__return">{returnLabel}</small> : null}
        </button>
        {draft[person.id] && validPlaces.has(draft[person.id]) ? <i className="efetivo-team-person__dot" title="Alterado no rascunho" /> : null}
        {editable ? <IconButton className="efetivo-team-person__remove" icon={EyeOff} label={`Ocultar ${person.name} do quadro`} size="sm" onClick={event => { event.stopPropagation(); hideCollaborator(person.id, person.name); }} /> : null}
        {inWork && editable ? <IconButton className="efetivo-team-person__remove" icon={Trash2} label={`Remover ${person.name} da equipe`} size="sm" onClick={event => { event.stopPropagation(); removeFromWork(person.id, person.name); }} /> : null}
      </div>
    );
  };

  return (
    <div ref={rootRef} className={`efetivo-team${tv ? ' is-tv' : ''}`} data-efetivo-team-board>
      {tv ? <Button className="efetivo-team__exit-tv" variant="primary" size="md" onClick={toggleTv}>✕ Sair do modo TV <kbd>Esc</kbd></Button> : null}
      <section className="efetivo-team__kpis" aria-label="Resumo do quadro">
        <MetricCard label="Colaboradores" value={people.length} />
        <MetricCard label="Disponíveis" value={totalFree} tone={totalFree ? 'success' : 'neutral'} />
        <MetricCard label="Em obras" value={inMissions} />
        <MetricCard label="Indisponíveis" value={people.filter(person => person.place === LEAVE || person.place === DAYOFF).length} />
      </section>

      <div className="efetivo-team__bar">
        <p>{displayDateOnly(date)} · Arraste os nomes, ou clique em um nome e depois no destino.</p>
        <div>
          {canManage && changes.length > 0 ? <Button size="sm" variant="primary" onClick={() => setApplyOpen(true)}>Aplicar no efetivo ({changes.length})</Button> : null}
          {changed > 0 && editable ? <Button size="sm" variant="ghost" onClick={() => { setDraft({}); setSelected(null); }}>Descartar rascunho ({changed})</Button> : null}
          {editable ? <Button size="sm" variant="ghost" onClick={() => setHiddenDialog(true)}>Ocultos ({Object.keys(hiddenPeople).length})</Button> : null}
          {editable ? <Button size="sm" variant="secondary" onClick={() => setLocalDialog('new')}>Adicionar projeto de previsão</Button> : null}
          {!tv ? <Button size="sm" variant="secondary" onClick={toggleTv}>Modo TV</Button> : null}
        </div>
      </div>

      <div className="efetivo-team__layout">
        <div className={`efetivo-team__pool${overPlace === FREE ? ' is-over' : ''}`} {...dropProps(FREE)}>
        <Card padding="sm" aria-label="Colaboradores disponíveis">
          <header><h2>Disponíveis</h2><span>{totalFree}</span></header>
          {editable ? <Input id="team-board-search" aria-label="Buscar colaborador" size="sm" type="search" placeholder="Buscar nome ou função" value={search} onChange={event => setSearch(event.target.value)} onClick={event => event.stopPropagation()} /> : null}
          <div className="efetivo-team__list">
            {free.length ? free.map(renderPerson) : <p className="efetivo-team__empty">Nenhum colaborador disponível</p>}
          </div>
        </Card>
        </div>

        <div className="efetivo-team__main">
        <div className="efetivo-team__board">
          {activeMissions.map(mission => {
            const members = inPlace(mission.id);
            const required = mission.demands.reduce((sum, item) => sum + item.requiredCount, 0);
            return (
              <section className={`efetivo-team__col${overPlace === mission.id ? ' is-over' : ''}`} key={mission.id} {...dropProps(mission.id)} aria-label={`${mission.project.code} ${mission.project.name}`}>
                <header>
                  <div><strong>{mission.project.name}</strong><small>{mission.project.code}{mission.project.clientName ? ` · ${mission.project.clientName}` : ''}</small></div>
                  <span className={required && members.length < required ? 'is-short' : ''}>{required ? `${members.length}/${required}` : members.length}</span>
                </header>
                <p>{displayDateOnly(mission.mobilizationDate)} a {displayDateOnly(mission.returnDate || mission.executionEndDate)}{!mission.returnDate && mission.executionEndDate < date ? ' (previsão vencida)' : ''} · {mission.headquartersResponsibleName}</p>
                <div className="efetivo-team__list">
                  {members.length ? members.map(renderPerson) : <p className="efetivo-team__empty">Solte colaboradores aqui</p>}
                </div>
              </section>
            );
          })}
          {localWorks.map(work => {
            const members = inPlace(work.id);
            const period = work.startDate || work.endDate ? `${work.startDate ? displayDateOnly(work.startDate) : '—'} a ${work.endDate ? displayDateOnly(work.endDate) : '—'}` : 'Sem datas';
            return (
              <section className={`efetivo-team__col is-local${overPlace === work.id ? ' is-over' : ''}`} key={work.id} {...dropProps(work.id)} aria-label={`${work.name} (previsão)`}>
                <header>
                  <div><strong>{work.name}</strong><small>Previsão · não cadastrado</small></div>
                  <span className={work.required && members.length < work.required ? 'is-short' : ''}>{work.required ? `${members.length}/${work.required}` : members.length}</span>
                </header>
                <p>{period}</p>
                <div className="efetivo-team__list">
                  {members.length ? members.map(renderPerson) : <p className="efetivo-team__empty">Solte colaboradores aqui</p>}
                </div>
                {editable ? <footer>
                  <Button size="sm" variant="ghost" onClick={event => { event.stopPropagation(); setLocalDialog(work); }}>Editar</Button>
                  <Button size="sm" variant="ghost" onClick={event => { event.stopPropagation(); setLocalWorks(current => current.filter(item => item.id !== work.id)); }}>Remover</Button>
                </footer> : null}
              </section>
            );
          })}
        </div>
        <div className="efetivo-team__fixed">
          {FIXED.map(item => {
            const members = inPlace(item.id);
            return (
              <section className={`efetivo-team__col is-fixed${overPlace === item.id ? ' is-over' : ''}`} key={item.id} {...dropProps(item.id)} aria-label={item.name}>
                <header><div><strong>{item.name}</strong><small>{item.hint}</small></div><span>{members.length}</span></header>
                <div className="efetivo-team__list">
                  {members.length ? members.map(renderPerson) : <p className="efetivo-team__empty">Ninguém por aqui</p>}
                </div>
              </section>
            );
          })}
        </div>
        </div>
      </div>
      {skillTip ? (
        <div className="efetivo-team__skills" role="tooltip" style={{ left: skillTip.left, top: skillTip.top, bottom: skillTip.bottom }}>
          <strong>{skillTip.name}</strong>
          {(() => {
            const entries = collaboratorSkillEntries(skillTip.skills, { includeZero: false }).sort((a, b) => b.level - a.level);
            return entries.length ? (
              <ul>
                {entries.map(entry => (
                  <li key={entry.key} className={`fv-skill-level--${entry.level}`}>
                    <span className="fv-skill-tag__level" aria-hidden="true">{entry.level}</span>
                    <span>{entry.label}</span>
                    <small>{collaboratorSkillLevelMeta(entry.level).label}</small>
                  </li>
                ))}
              </ul>
            ) : <p>Nenhuma habilidade avaliada.</p>;
          })()}
          <CollaboratorDocumentChips collaboratorId={skillTip.collaboratorId} date={date} />
        </div>
      ) : null}
      {undo ? (
        <div className="efetivo-team__undo" role="status" key={undo.id}>
          <span>{undo.message}</span>
          <Button size="sm" variant="secondary" onClick={() => { undo.restore(); setUndo(null); }}>Desfazer</Button>
        </div>
      ) : null}
      {cyclesTarget ? <MissionAllocationModal
        mission={(missions.data || []).find(item => item.id === cyclesTarget.missionId) || null}
        open
        canManage={canManage}
        onlyAllocationId={cyclesTarget.allocationId}
        referenceDate={date}
        onClose={() => setCyclesTarget(null)}
        onPlanningMutated={async () => { await Promise.all([missions.refetch(), availability.refetch()]); }}
      /> : null}
      <ConfirmDialog
        open={applyOpen}
        title="Aplicar quadro no efetivo"
        description={`${changes.length} alteração(ões) serão gravadas com a data ${displayDateOnly(date)}: quem sai tem o ciclo de mobilização encerrado nesta data e quem entra é alocado a partir dela.${draftOnly > 0 ? ` ${draftOnly} movimentação(ões) sem missão (férias, treinamento, base) continuam só como rascunho.` : ''}`}
        confirmLabel={applying ? 'Aplicando…' : 'Aplicar'}
        confirmDisabled={applying}
        danger={false}
        onConfirm={() => { void applyChanges(); }}
        onCancel={() => { if (!applying) setApplyOpen(false); }}
      />
      {hiddenDialog ? <HiddenPeopleDialog hidden={Object.entries(hiddenPeople).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'))} onShow={id => setHiddenPeople(current => { const next = { ...current }; delete next[id]; return next; })} onShowAll={() => setHiddenPeople({})} onClose={() => setHiddenDialog(false)} /> : null}
      {localDialog ? <LocalWorkDialog work={localDialog} onCancel={() => setLocalDialog(null)} onSave={saveLocalWork} /> : null}
      {!activeMissions.length && !localWorks.length ? <Alert tone="info">Nenhuma missão ativa em {displayDateOnly(date)}. Altere a data de posição para ver outras obras.</Alert> : null}
    </div>
  );
}
