import { fetchProposalScopes } from '../../api/proposalScopes';
import { forwardRef, type ReactNode, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiClientError } from '../../api/client';

import {
  getPlannedScope,
  setPlannedScope,
  resolvePlannedHours,
  type PlannedDiameterUnit,
  type PlannedMeasureUnit,
  type PlannedScope,
  type PlannedScopeInput,
  type PlannedSystemType
} from '../../api/acompanhamentoComercial';
import { listJobRoles } from '../../api/jobRoles';
import { HelpTip } from '../ui/HelpTip';
import { RemoveIconButton } from '../ui/RemoveIconButton';
import { ProjectSystemInput } from './ProjectSystemInput';
import { PlannedHoursReview } from './PlannedHoursReview';
import { useToast } from '../ui/ToastContext';
import { Alert, Badge, Button, Input, Select, Skeleton } from '../ui/ds';

// Tipos de serviço conhecidos (alinhados ao backend) + rótulos exibidos.
const SERVICE_TYPES: Array<{ value: string; label: string }> = [
  { value: 'LIMPEZA_QUIMICA', label: 'Limpeza química' },
  { value: 'TESTE_PRESSAO', label: 'Teste de pressão' },
  { value: 'FLUSHING', label: 'Flushing' },
  { value: 'FILTRAGEM', label: 'Filtragem' },
  { value: 'LIMPEZA_MECANICA', label: 'Limpeza mecânica' },
  { value: 'LOCACAO', label: 'Locação de equipamentos' }
];

const SYSTEM_LABELS: Record<PlannedSystemType, string> = {
  TUBULACAO: 'Tubulações',
  OLEO: 'Óleo',
  SISTEMA: 'Sistemas completos (unidades)',
  MANGOTE: 'Mangueiras (unidades)',
  MECANICA_M: 'Comprimento (m)', MECANICA_UN: 'Quantidade (un)', MECANICA_KG: 'Massa (kg)',
  MECANICA_T: 'Massa (t)', MECANICA_L: 'Volume (L)', LOCACAO: 'Dias de locação'
};
const QUANTITY_LABELS: Record<PlannedSystemType, string> = {
  ...SYSTEM_LABELS,
  TUBULACAO: 'Comprimento (m)',
  OLEO: 'Litros de óleo (L)',
  SISTEMA: 'Quantidade prevista (unidades)',
  MANGOTE: 'Quantidade de mangueiras (unidades)'
};

// Unidade única de cada sistema — escolhida para casar com o que o RDO registra como realizado:
// tubulação por comprimento (m), óleo por volume (L), limpeza de sistemas completos e teste de mangueiras por unidades.
const SYSTEM_UNIT: Record<PlannedSystemType, PlannedMeasureUnit> = {
  TUBULACAO: 'M',
  OLEO: 'L',
  SISTEMA: 'UN',
  MANGOTE: 'UN', MECANICA_M: 'M', MECANICA_UN: 'UN', MECANICA_KG: 'KG',
  MECANICA_T: 'T', MECANICA_L: 'L', LOCACAO: 'DIA'
};
const UNIT_LABELS: Record<PlannedMeasureUnit, string> = { M: 'm', KG: 'kg', T: 't', UN: 'un', L: 'L', DIA: 'dias' };
const DIAMETER_UNIT_LABELS: Record<PlannedDiameterUnit, string> = { pol: 'pol', mm: 'mm' };
const COMMON_INCH_DIAMETERS = [
  '1/8',
  '1/4',
  '3/8',
  '1/2',
  '3/4',
  '1',
  '1 1/4',
  '1 1/2',
  '2',
  '2 1/2',
  '3',
  '3 1/2',
  '4',
  '5',
  '6',
  '8',
  '10',
  '12',
  '14',
  '16',
  '18',
  '20'
];

// Tipos de sistema permitidos por serviço (alinhados ao que cada serviço registra no RDO).
const SERVICE_SYSTEMS: Record<string, PlannedSystemType[]> = {
  LIMPEZA_QUIMICA: ['TUBULACAO', 'SISTEMA'],
  TESTE_PRESSAO: ['TUBULACAO', 'MANGOTE'],
  FLUSHING: ['TUBULACAO', 'OLEO', 'SISTEMA'],
  FILTRAGEM: ['OLEO'],
  LIMPEZA_MECANICA: ['MECANICA_M', 'MECANICA_UN', 'MECANICA_KG', 'MECANICA_T', 'MECANICA_L'],
  LOCACAO: ['LOCACAO']
};
const ALL_SYSTEMS: PlannedSystemType[] = ['TUBULACAO', 'OLEO'];

const allowedSystems = (serviceType: string) => SERVICE_SYSTEMS[serviceType] ?? ALL_SYSTEMS;

// Linhas locais usam string nos campos numéricos (inputs controlados); convertem no salvar.
// A unidade é derivada do systemType (SYSTEM_UNIT), não editável.
interface SystemRow {
  key: string;
  projectSystemId: string | null;
  equipment: string;
  systemName: string;
  systemType: PlannedSystemType;
  description: string;
  diameter: string;
  diameterUnit: PlannedDiameterUnit;
  quantity: string;
}
interface ServiceRow {
  contributionKey?: string | null;
  note?: string | null;
  key: string;
  scopeKey: string;
  scopeName: string;
  serviceType: string;
  weight: string;
  systems: SystemRow[];
}
interface HoursRow {
  key: string;
  jobRoleId: string;
  roleName?: string | null;
  hours: string;
}

let keySeq = 0;
const nextKey = () => `r${++keySeq}`;
const toStr = (v?: string | number | null) => (v === null || v === undefined ? '' : String(v));
const toNum = (v: string) => {
  if (v.trim() === '') return null;
  const n = Number(v.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
const toDiameterUnit = (v?: PlannedDiameterUnit | null): PlannedDiameterUnit => (v === 'mm' ? 'mm' : 'pol');
// Distribui inteiros somando exatamente `total`, proporcionais a `weights` (maior resto).
function roundToSum(weights: number[], total: number): number[] {
  if (weights.length === 0) return [];
  const sum = weights.reduce((s, w) => s + w, 0);
  const raw = sum > 0 ? weights.map(w => (w / sum) * total) : weights.map(() => total / weights.length);
  const out = raw.map(v => Math.floor(v));
  let rem = total - out.reduce((s, v) => s + v, 0);
  const order = raw.map((v, i) => ({ i, frac: v - Math.floor(v) })).sort((a, b) => b.frac - a.frac);
  for (let k = 0; k < order.length && rem > 0; k++) { out[order[k].i] += 1; rem -= 1; }
  return out;
}

// Aplica pesos (inteiros, somando 100%) a uma lista de serviços mantendo a proporção atual.
function withWeights(services: ServiceRow[], ints: number[]): ServiceRow[] {
  return services.map((s, i) => ({ ...s, weight: String(ints[i]) }));
}

// Reequilíbrio "inteligente": os serviços que o usuário JÁ editou (touched) ficam fixos; só os
// não editados dividem igualmente o que sobra para o total tentar fechar 100%. Assim dá para
// digitar cada um manualmente — quando todos estão fixos, nada é mexido (a soma guia via aviso).
function rebalanceUntouched(services: ServiceRow[], touched: Set<string>): ServiceRow[] {
  const groups = new Map<string, ServiceRow[]>();
  for (const service of services) {
    const key = service.contributionKey || '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(service);
  }
  if (groups.size > 1) {
    const adjusted = new Map([...groups.values()].flatMap(rows => rebalanceUntouched(rows, touched)).map(row => [row.key, row]));
    return services.map(row => adjusted.get(row.key)!);
  }
  const untouched = services.filter(s => !touched.has(s.key));
  if (untouched.length === 0) return services;
  const touchedSum = services
    .filter(s => touched.has(s.key))
    .reduce((sum, s) => sum + (toNum(s.weight) ?? 0), 0);
  const ints = roundToSum(untouched.map(() => 1), Math.max(0, 100 - touchedSum));
  let ui = 0;
  return services.map(s => (touched.has(s.key) ? s : { ...s, weight: String(ints[ui++]) }));
}

// Reequilibra os pesos para somar 100% mantendo a proporção (fallback: igualitário). Usado só ao
// carregar (normaliza dados antigos).
function rescaleTo100(services: ServiceRow[]): ServiceRow[] {
  if (services.length === 0) return services;
  const vals = services.map(s => toNum(s.weight) ?? 0);
  const base = vals.some(v => v > 0) ? vals : services.map(() => 1);
  return withWeights(services, roundToSum(base, 100));
}

function fromScope(scope: PlannedScope): { services: ServiceRow[]; normalHours: HoursRow[]; overtime: HoursRow[] } {
  const scopeKeys = new Map<string, string>();
  const services = scope.services.map(s => {
    const scopeName = s.scopeName?.trim() || '';
    const scopeIdentity = JSON.stringify([s.contributionKey ?? null, scopeName]);
    if (!scopeKeys.has(scopeIdentity)) scopeKeys.set(scopeIdentity, nextKey());
    const serviceType = s.serviceType || 'LIMPEZA_QUIMICA';
    const allowed = allowedSystems(serviceType);
    return {
      key: nextKey(),
      scopeKey: scopeKeys.get(scopeIdentity)!, scopeName,
      contributionKey: s.contributionKey, note: s.note,
      serviceType,
      weight: s.weight === null || s.weight === undefined ? '' : toStr(s.weight),
      systems: (s.systems ?? [])
        .filter(sys => allowed.includes(sys.systemType))
        .map(sys => ({
          key: nextKey(),
          projectSystemId: sys.projectSystemId || null,
          equipment: toStr(sys.equipment), systemName: toStr(sys.systemName),
          systemType: sys.systemType,
          description: toStr(sys.description),
          diameter: sys.systemType === 'TUBULACAO' ? toStr(sys.diameter) : '',
          diameterUnit: toDiameterUnit(sys.diameterUnit),
          quantity: toStr(sys.quantity)
        }))
    };
  });
  return {
    services: services.some(s => s.contributionKey) ? services : rescaleTo100(services), // garante soma 100% (corrige dados antigos)
    normalHours: (scope.normalHours ?? []).map(o => ({
      key: nextKey(),
      jobRoleId: o.jobRoleId || '',
      roleName: o.roleName,
      hours: toStr(o.hours)
    })),
    overtime: (scope.overtime ?? []).map(o => ({
      key: nextKey(),
      jobRoleId: o.jobRoleId || '',
      roleName: o.roleName,
      hours: toStr(o.hours)
    }))
  };
}

function normalize(services: ServiceRow[], normalHours: HoursRow[], overtime: HoursRow[]) {
  return JSON.stringify({
    services: services.map(s => ({
      contributionKey: s.contributionKey ?? null,
      scopeName: (s.scopeName ?? '').trim(),
      serviceType: s.serviceType,
      weight: s.weight,
      systems: s.systems.map(sys => ({
        projectSystemId: sys.projectSystemId, equipment: sys.equipment.trim(), systemName: sys.systemName.trim(),
        systemType: sys.systemType,
        description: sys.description.trim(),
        diameter: sys.systemType === 'TUBULACAO' ? sys.diameter.trim() : '',
        diameterUnit: sys.systemType === 'TUBULACAO' ? sys.diameterUnit : null,
        quantity: sys.quantity
      }))
    })),
    normalHours: normalHours.map(o => ({ jobRoleId: o.jobRoleId, hours: o.hours })),
    overtime: overtime.map(o => ({ jobRoleId: o.jobRoleId, hours: o.hours }))
  });
}

export interface ScopeEditorHandle { save: () => void }

// Editor do escopo previsto (vendido): serviços com seus sistemas + previsão de horas.
// Horas comerciais automáticas ou cadastro manual. Sem botão próprio de salvar:
// expõe save() via ref e reporta dirty; o modal do cronograma tem o único Salvar/Cancelar.
export const ProjectPlannedScopeEditor = forwardRef<ScopeEditorHandle, {
  projectId: string;
  onDirtyChange?: (dirty: boolean) => void;
  onSavingChange?: (saving: boolean) => void;
  beforeOvertime?: ReactNode;
  canManage?: boolean;
  resolutionDisabled?: boolean;
}>(function ProjectPlannedScopeEditor({ projectId, onDirtyChange, onSavingChange, beforeOvertime, canManage = true, resolutionDisabled = false }, ref) {
  const queryClient = useQueryClient();
  const showToast = useToast();
  const queryKey = ['planned-scope', projectId];

  const { data, isLoading, isError } = useQuery({ queryKey, queryFn: () => getPlannedScope(projectId) });
  const { data: proposalScopes } = useQuery({ queryKey: ['proposal-scopes', projectId], queryFn: () => fetchProposalScopes(projectId) });
  const { data: roles } = useQuery({ queryKey: ['job-roles'], queryFn: () => listJobRoles() });

  const [services, setServices] = useState<ServiceRow[]>([]);
  const [collapsedServices, setCollapsedServices] = useState<Set<string>>(new Set());
  const [normalHours, setNormalHours] = useState<HoursRow[]>([]);
  const [overtime, setOvertime] = useState<HoursRow[]>([]);
  const [baseline, setBaseline] = useState('');
  const [servicesBaseline, setServicesBaseline] = useState('');
  const [loadedFingerprint, setLoadedFingerprint] = useState<string>();
  const dirtyRef = useRef(false);
  const forceLoadRef = useRef(false);
  // Serviços cujo peso o usuário já editou manualmente (ficam fixos no reequilíbrio).
  const touchedWeights = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!data || (dirtyRef.current && !forceLoadRef.current)) return;
    forceLoadRef.current = false;
    const next = fromScope(data);
    setServices(next.services);
    setCollapsedServices(new Set(next.services.map(service => service.key)));
    setNormalHours(next.normalHours);
    setOvertime(next.overtime);
    setBaseline(normalize(next.services, next.normalHours, next.overtime));
    setServicesBaseline(normalize(next.services, [], []));
    setLoadedFingerprint(data.hoursPlan?.fingerprint);
    // Dados carregados já têm pesos definidos: trata como fixos (edição livre, sem "brigar").
    touchedWeights.current = new Set(next.services.map(s => s.key));
  }, [data]);

  const dirty = useMemo(() => baseline !== '' && normalize(services, normalHours, overtime) !== baseline, [services, normalHours, overtime, baseline]);
  dirtyRef.current = dirty;
  const staleHours = dirty && loadedFingerprint !== data?.hoursPlan?.fingerprint;
  const commercialHours = data?.hoursPlan?.source === 'COMMERCIAL';
  const scopeGroups = useMemo(() => {
    const groups = new Map<string, { key: string; name: string; services: ServiceRow[] }>();
    for (const service of services) {
      if (!groups.has(service.scopeKey)) groups.set(service.scopeKey, { key: service.scopeKey, name: service.scopeName, services: [] });
      groups.get(service.scopeKey)!.services.push(service);
    }
    return [...groups.values()];
  }, [services]);

  // Handle estável que sempre chama o save mais recente (só quando há mudança).
  const runSave = useRef<() => void>(() => {});
  runSave.current = () => { if (dirty) save(); };
  useImperativeHandle(ref, () => ({ save: () => runSave.current() }), []);
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);

  const mutation = useMutation({
    mutationFn: (payload: PlannedScopeInput) => setPlannedScope(projectId, payload),
    onSuccess: (saved) => {
      showToast('Escopo previsto salvo.');
      forceLoadRef.current = true;
      queryClient.setQueryData(queryKey, saved);
      queryClient.invalidateQueries({ queryKey: ['commercial-dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['project-cards'] });
      queryClient.invalidateQueries({ queryKey: ['project-detail', projectId] });
      queryClient.invalidateQueries({ queryKey: ['mission-group-detail'] });
      queryClient.invalidateQueries({ queryKey: ['project-progress', projectId] });
      queryClient.invalidateQueries({ queryKey: ['proposal-scopes', projectId] });
      queryClient.invalidateQueries({ queryKey: ['databook'] });
      queryClient.invalidateQueries({ queryKey: ['project-systems'] });
      queryClient.invalidateQueries({ queryKey: ['system-reconciliation', projectId] });
    },
    onError: (error: Error) => {
      if (error instanceof ApiClientError && error.status === 409) queryClient.invalidateQueries({ queryKey });
      showToast(error.message || 'Não foi possível salvar o escopo previsto.', 'error');
    }
  });

  const resolutionMutation = useMutation({
    mutationFn: (choice: 'COMMERCIAL' | 'MANUAL') => resolvePlannedHours(projectId, choice, data!.hoursPlan!.fingerprint),
    onSuccess: saved => {
      forceLoadRef.current = true;
      queryClient.setQueryData(queryKey, saved);
      queryClient.invalidateQueries({ queryKey: ['project-cards'] });
      queryClient.invalidateQueries({ queryKey: ['project-detail'] });
      queryClient.invalidateQueries({ queryKey: ['mission-group-detail'] });
      showToast('Previsão de horas confirmada.');
    },
    onError: (error: Error) => {
      queryClient.invalidateQueries({ queryKey });
      showToast(error.message, 'error');
    }
  });

  useEffect(() => { onSavingChange?.(mutation.isPending || resolutionMutation.isPending); }, [mutation.isPending, resolutionMutation.isPending, onSavingChange]);

  function save() {
    if (!canManage || !data || staleHours || resolutionMutation.isPending) return;
    const names = new Set<string>();
    for (const group of scopeGroups) {
      const name = JSON.stringify([group.services?.[0]?.contributionKey ?? null, group.name.trim()]);
      if (names.has(name)) {
        showToast('Há escopos com o mesmo nome ou mais de um sem nome. Renomeie-os ou mova os serviços para um único escopo.', 'error');
        return;
      }
      names.add(name);
    }
    if (services.some(service => service.systems.some(row => ['SISTEMA', 'MANGOTE', 'MECANICA_UN'].includes(row.systemType) && (
      !row.equipment.trim() || !row.systemName.trim() || !Number.isSafeInteger(toNum(row.quantity)) || (toNum(row.quantity) ?? 0) <= 0
    )))) {
      showToast('Sistemas e mangueiras por unidade exigem equipamento do cliente, nome do sistema e quantidade inteira positiva.');
      return;
    }
    const payload: PlannedScopeInput = {
      hoursFingerprint: loadedFingerprint,
      commercialScopeFingerprint: data.commercialScopeImport?.fingerprint ?? null,
      contributionsFingerprint: data.contributionsFingerprint,
      services: services.map(s => ({
        contributionKey: s.contributionKey, note: s.note,
        scopeName: s.scopeName.trim() || null,
        serviceType: s.serviceType,
        weight: toNum(s.weight) ?? 0,
        systems: s.systems.map(sys => ({
          projectSystemId: sys.projectSystemId, equipment: sys.equipment.trim() || null, systemName: sys.systemName.trim() || null,
          systemType: sys.systemType,
          description: sys.description.trim() || null,
          diameter: sys.systemType === 'TUBULACAO' ? (sys.diameter.trim() || null) : null,
          diameterUnit: sys.systemType === 'TUBULACAO' ? sys.diameterUnit : null,
          quantity: toNum(sys.quantity),
          unit: SYSTEM_UNIT[sys.systemType]
        }))
      })),
      normalHours: normalHours
        .filter(o => o.jobRoleId || toNum(o.hours) !== null)
        .map(o => ({
          jobRoleId: o.jobRoleId || null,
          roleName: o.jobRoleId ? null : o.roleName,
          hours: toNum(o.hours) ?? 0
        })),
      overtime: overtime
        .filter(o => o.jobRoleId || toNum(o.hours) !== null)
        .map(o => ({
          jobRoleId: o.jobRoleId || null,
          roleName: o.jobRoleId ? null : o.roleName,
          hours: toNum(o.hours) ?? 0
        }))
    };
    if (commercialHours) {
      delete payload.normalHours;
      delete payload.overtime;
    }
    if (normalize(services, [], []) === servicesBaseline) delete payload.services;
    mutation.mutate(payload);
  }

  // Edita o peso: o campo mexido vira "fixo" e só os NÃO editados absorvem o que falta p/ 100%.
  // Assim dá para digitar os 3 manualmente (ex.: 10, 30, 60) sem o app mexer nos já preenchidos.
  function changeWeight(key: string, raw: string) {
    const parsed = toNum(raw);
    const value = parsed === null ? raw : parsed > 100 ? '100' : parsed < 0 ? '0' : raw; // trava 0–100
    touchedWeights.current.add(key);
    setServices(prev => rebalanceUntouched(
      prev.map(s => (s.key === key ? { ...s, weight: value } : s)),
      touchedWeights.current
    ));
  }

  // Adiciona um serviço (não editado): os não editados dividem igualmente o que sobra dos fixos.
  // Sem nenhum fixo, dá a divisão igual clássica (1→100, 2→50/50, 3→34/33/33…).
  function addService(scopeKey?: string) {
    const group = scopeGroups.find(item => item.key === scopeKey) ?? scopeGroups.at(-1);
    setServices(prev => rebalanceUntouched(
      [...prev, { key: nextKey(), scopeKey: group?.key ?? nextKey(), scopeName: group?.name ?? '', contributionKey: group?.services?.[0]?.contributionKey, serviceType: 'LIMPEZA_QUIMICA', weight: '', systems: [] } as ServiceRow],
      touchedWeights.current
    ));
  }

  function addScope() {
    const scopeKey = nextKey();
    setServices(prev => rebalanceUntouched(
      [...prev, { key: nextKey(), scopeKey, scopeName: '', serviceType: 'LIMPEZA_QUIMICA', weight: '', systems: [] }],
      touchedWeights.current
    ));
  }

  function changeScopeProposal(scopeKey: string, contributionKey: string) {
    setServices(prev => prev.map(service => service.scopeKey === scopeKey ? { ...service, contributionKey: contributionKey || null } : service));
  }

  function changeScopeName(scopeKey: string, name: string) {
    setServices(prev => prev.map(service => service.scopeKey === scopeKey ? { ...service, scopeName: name } : service));
  }

  function moveService(key: string, scopeKey: string) {
    const group = scopeGroups.find(item => item.key === scopeKey);
    if (!group) return;
    setServices(prev => prev.map(service => service.key === key ? { ...service, scopeKey, scopeName: group.name, contributionKey: group.services?.[0]?.contributionKey } : service));
  }

  function duplicateService(key: string) {
    const source = services.find(s => s.key === key);
    if (!source) return;
    const copy: ServiceRow = {
      ...source,
      key: nextKey(),
      systems: source.systems.map(sys => ({ ...sys, key: nextKey() }))
    };
    // A cópia mantém o peso preenchido, sem redistribuir os pesos dos serviços existentes.
    // O aviso da soma continua orientando o ajuste manual para 100%.
    touchedWeights.current.add(copy.key);
    setServices(prev => prev.flatMap(s => s.key === key ? [s, copy] : [s]));
  }

  function toggleService(key: string) {
    setCollapsedServices(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  // Remove um serviço e deixa os não editados reabsorverem o que sobra.
  function removeService(key: string) {
    touchedWeights.current.delete(key);
    setCollapsedServices(prev => {
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
    setServices(prev => rebalanceUntouched(prev.filter(s => s.key !== key), touchedWeights.current));
  }

  // Troca o serviço: descarta sistemas não permitidos pelo novo tipo.
  function changeServiceType(key: string, serviceType: string) {
    const allowed = allowedSystems(serviceType);
    setServices(prev => prev.map(s => (
      s.key === key ? { ...s, serviceType, systems: s.systems.filter(sys => allowed.includes(sys.systemType)) } : s
    )));
  }

  function addSystem(serviceKey: string) {
    setServices(prev => prev.map(s => {
      if (s.key !== serviceKey) return s;
      // A primeira modalidade é a padrão; não alternar conforme as linhas já existentes.
      const next = allowedSystems(s.serviceType)[0];
      return {
        ...s,
        systems: [
          ...s.systems,
          { key: nextKey(), projectSystemId: null, equipment: s.systems.at(-1)?.equipment || '', systemName: '', systemType: next, description: '', diameter: '', diameterUnit: 'pol', quantity: '' }
        ]
      };
    }));
  }

  function changeSystemType(serviceKey: string, sysKey: string, systemType: PlannedSystemType) {
    setServices(prev => prev.map(s => (
      s.key === serviceKey
        ? {
            ...s,
            systems: s.systems.map(sys => (
              sys.key === sysKey
                ? {
                    ...sys,
                    systemType,
                    quantity: sys.systemType === systemType ? sys.quantity : '',
                    diameter: systemType === 'TUBULACAO' ? sys.diameter : '',
                    diameterUnit: systemType === 'TUBULACAO' && sys.diameterUnit === 'mm' ? 'mm' : 'pol'
                  }
                : sys
            ))
          }
        : s
    )));
  }

  function changeSystem(serviceKey: string, sysKey: string, patch: Partial<SystemRow>) {
    setServices(prev => prev.map(s => (
      s.key === serviceKey
        ? { ...s, systems: s.systems.map(sys => (sys.key === sysKey ? { ...sys, ...patch } : sys)) }
        : s
    )));
  }

  function removeSystem(serviceKey: string, sysKey: string) {
    setServices(prev => prev.map(s => (
      s.key === serviceKey ? { ...s, systems: s.systems.filter(sys => sys.key !== sysKey) } : s
    )));
  }

  if (isLoading) return <Skeleton variant="text" lines={4} label="Carregando escopo" />;
  if (isError || !data) return <Alert tone="warning">Não foi possível carregar o escopo. Reabra o cronograma para tentar novamente.</Alert>;

  const weightSum = services.reduce((sum, s) => sum + (toNum(s.weight) ?? 0), 0);

  return (
    <div className="acp-scope">
      <details className="acp-schedule-ds__scope-details" data-acp-schedule-scope-details>
        <summary className="acp-schedule-ds__scope-summary">
          <span className="acp-schedule-ds__scope-heading">
            <span>Detalhes do escopo previsto</span>
            <small aria-hidden="true">
              <span className="acp-schedule-ds__scope-expand">Expandir serviços e quantitativos</span>
              <span className="acp-schedule-ds__scope-collapse">Recolher detalhes</span>
            </small>
          </span>
          {data.commercialScopeImport?.issues?.length ? <Badge tone="warning" multiline>{data.commercialScopeImport.issues.length} {data.commercialScopeImport.issues.length === 1 ? 'item para conferir' : 'itens para conferir'}</Badge>
            : data.commercialScopeImport?.pendingExternalId ? <Badge tone="warning">Conferir importação</Badge> : null}
        </summary>
        <div className="acp-schedule-ds__scope-content">
      <h3 className="acp-schedule-ds__section-title">Serviços previstos (vendido)</h3>
      <p className="acp-schedule-ds__muted">
        {data.commercialScopeImport?.pendingExternalId
          ? 'A revisão comercial selecionada precisa de conferência. O escopo da revisão anterior foi mantido.'
          : data.commercialScopeImport?.externalId
          ? 'Escopo importado da revisão comercial. Confira os quantitativos antes de acompanhar o avanço.'
          : 'Para cada serviço, adicione os sistemas vendidos e seus quantitativos.'}
      </p>
      {(data.hoursPlan?.proposalPercentage ?? 100) !== 100 ? <p className="acp-schedule-ds__muted">Valores integrais para cadastro e conferência. Os indicadores consideram {(data.hoursPlan?.proposalPercentage ?? 100).toLocaleString('pt-BR')}% das horas e dos quantitativos previstos, conforme o cronograma.</p> : null}
      {data.commercialScopeImport?.issues?.length ? <Alert tone="warning">
        <strong>Itens do levantamento que precisam de conferência:</strong>
        <ul>{data.commercialScopeImport.issues.map(item => <li key={item}>{item}</li>)}</ul>
      </Alert> : null}

      {services.length === 0 ? (
        <p className="acp-schedule-ds__muted">Nenhum serviço previsto.</p>
      ) : (
        <div className="acp-scope-groups">
          {scopeGroups.map(group => <details className="acp-scope-group" key={group.key}>
            <summary className="acp-scope-group-toggle">
              <span>{group.name.trim() || 'Escopo sem nome'}</span>
              <small>{group.services[0]?.contributionKey?.replace('COMERCIAL_APP:', 'ComercialAPP · Proposta ') ?? 'Manual'} · {group.services.length} serviço{group.services.length === 1 ? '' : 's'}</small>
            </summary>
            <div className="acp-scope-group-content" role="region" aria-label={`Serviços do escopo ${group.name.trim() || 'sem nome'}`} tabIndex={0}>
            <div className="field-group acp-scope-group-name">
              <label htmlFor={`scope-name-${group.key}`}>Escopo <HelpTip icon help="Nome livre para organizar os serviços no cronograma, no avanço e no ritmo necessário. Não é usado nos relatórios nem altera o cálculo geral." /></label>
              <Input id={`scope-name-${group.key}`} type="text" maxLength={180} placeholder="Ex.: Unidade Geradora 01 — serviços contratados" value={group.name} onChange={event => changeScopeName(group.key, event.target.value)} />
              {!group.name.trim() ? <small>Sem escopo definido — os serviços existentes foram preservados.</small> : null}
            </div>
            {proposalScopes ? <div className="field-group">
              <label htmlFor={`scope-proposal-${group.key}`}>Proposta de origem</label>
              <Select id={`scope-proposal-${group.key}`} value={group.services[0]?.contributionKey || ''}
                disabled={!canManage} onChange={event => changeScopeProposal(group.key, event.target.value)}>
                <option value="">Principal / manual legado</option>
                {proposalScopes.scopes.map(proposal => <option key={proposal.key} value={proposal.key}>{proposal.label}</option>)}
              </Select>
            </div> : null}
            <div className="acp-svc-list">
          {group.services.map(svc => {
            const collapsed = collapsedServices.has(svc.key);
            const serviceLabel = SERVICE_TYPES.find(type => type.value === svc.serviceType)?.label ?? svc.serviceType;
            return (
            <div className="acp-svc-card" key={svc.key}>
              <button
                type="button"
                className="acp-svc-toggle"
                aria-expanded={!collapsed}
                aria-controls={`scope-service-${svc.key}`}
                aria-label={`${collapsed ? 'Expandir' : 'Recolher'} serviço ${serviceLabel}`}
                onClick={() => toggleService(svc.key)}
              >
                <svg className="acp-svc-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="m9 5 7 7-7 7" />
                </svg>
                <span className="acp-svc-summary">
                  <strong>{serviceLabel}</strong>
                  <span>Peso: {svc.weight || '0'}% · {svc.systems.length} {svc.systems.length === 1 ? 'sistema' : 'sistemas'}</span>
                </span>
                <span className="acp-svc-toggle-label" aria-hidden="true">{collapsed ? 'Expandir' : 'Recolher'}</span>
              </button>
              <div id={`scope-service-${svc.key}`} className="acp-svc-content" hidden={collapsed}>
              <div className="acp-svc-head">
                <div className="field-group acp-svc-type-fg">
                  <label htmlFor={`scope-service-type-${svc.key}`}>Serviço <HelpTip icon help="Tipo de serviço vendido nesta obra (limpeza química, teste de pressão, flushing, filtragem)." /></label>
                  <Select id={`scope-service-type-${svc.key}`} value={svc.serviceType} onChange={e => changeServiceType(svc.key, e.target.value)}>
                    {SERVICE_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </Select>
                </div>
                <div className="field-group acp-svc-weight-fg">
                  <label htmlFor={`scope-weight-${svc.key}`}>Peso <HelpTip icon help="Quanto este serviço representa do avanço da obra (%). Ao adicionar serviços, eles dividem 100% igualmente. Quando você digita um valor, ele fica fixo e só os que você ainda não mexeu se ajustam — assim dá para definir os três manualmente (ex.: 10, 30, 60). Ao duplicar, o peso é copiado sem alterar os demais. O ideal é somar 100%." /></label>
                  <div className="acp-pct-field">
                    <Input suffix="%"
                      id={`scope-weight-${svc.key}`}
                      type="number" min="0" max="100" step="1" inputMode="numeric" placeholder="0"
                      value={svc.weight}
                      onChange={e => changeWeight(svc.key, e.target.value)}
                    />
                  </div>
                </div>
                <div className="acp-svc-actions">
                  <Button variant="secondary" size="sm" onClick={() => duplicateService(svc.key)}>
                    Duplicar serviço
                  </Button>
                  <RemoveIconButton label="Remover serviço" onClick={() => removeService(svc.key)} />
                </div>
              </div>

              {scopeGroups.length > 1 ? <div className="field-group acp-svc-move">
                <label htmlFor={`scope-move-${svc.key}`}>Mover serviço para outro escopo</label>
                <Select id={`scope-move-${svc.key}`} value={svc.scopeKey} onChange={event => moveService(svc.key, event.target.value)}>
                  {scopeGroups.map((item, index) => <option key={item.key} value={item.key}>{item.name.trim() || `Sem escopo definido (${index + 1})`}</option>)}
                </Select>
              </div> : null}
              {svc.systems.length === 0 ? (
                <p className="acp-schedule-ds__muted">Nenhum sistema adicionado.</p>
              ) : (
                <div className="acp-sys-list">
                  {svc.systems.map(sys => {
                    const isTube = sys.systemType === 'TUBULACAO';
                    const isUnit = SYSTEM_UNIT[sys.systemType] === 'UN';
                    const inchDiameters = sys.diameter && !COMMON_INCH_DIAMETERS.includes(sys.diameter)
                      ? [sys.diameter, ...COMMON_INCH_DIAMETERS]
                      : COMMON_INCH_DIAMETERS;
                    return (
                      <div key={sys.key}>
                      <div className="acp-system-identity">
                        {(['equipmentId', 'system'] as const).map(field => <div className="field-group" key={field}>
                          <label htmlFor={`scope-${field}-${sys.key}`}>{field === 'equipmentId' ? 'Equipamento do cliente' : 'Sistema do cliente'}</label>
                          <ProjectSystemInput id={`scope-${field}-${sys.key}`} projectId={projectId} source="scope" field={field}
                            data={{ equipmentId: sys.equipment, system: sys.systemName, __projectSystemId: sys.projectSystemId }}
                            suggestions={services.flatMap(s => s.systems).filter(row => row.equipment && row.systemName).map(row => ({ id: row.projectSystemId || '', projectId, equipment: row.equipment, name: row.systemName, revision: 1 }))}
                            onChange={patch => changeSystem(svc.key, sys.key, {
                              ...(typeof patch.equipmentId === 'string' ? { equipment: patch.equipmentId } : {}),
                              ...(typeof patch.system === 'string' ? { systemName: patch.system } : {}),
                              projectSystemId: typeof patch.__projectSystemId === 'string' ? patch.__projectSystemId : null
                            })} />
                        </div>)}
                      </div>
                      <div className={`acp-sys-row ${isTube ? 'tube' : 'oil'}`}>
                        <div className="field-group">
                          <label htmlFor={`scope-system-type-${sys.key}`}>Tipo de medição <HelpTip icon help="Selecione a medição do serviço. Na limpeza mecânica, esta escolha define a unidade disponível no relatório para o equipamento/sistema." /></label>
                          <Select id={`scope-system-type-${sys.key}`}
                            value={sys.systemType}
                            onChange={e => changeSystemType(svc.key, sys.key, e.target.value as PlannedSystemType)}
                          >
                            {allowedSystems(svc.serviceType).map(t => <option key={t} value={t}>{SYSTEM_LABELS[t]}</option>)}
                          </Select>
                        </div>
                        <div className="field-group acp-sys-desc">
                          <label htmlFor={`scope-description-${sys.key}`}>Detalhes / trecho (opcional)</label>
                          <Input id={`scope-description-${sys.key}`}
                            type="text"
                            maxLength={180}
                            value={sys.description}
                            onChange={e => changeSystem(svc.key, sys.key, { description: e.target.value })}
                          />
                        </div>
                        {isTube ? (
                          <div className="field-group acp-sys-diameter">
                            <label htmlFor={`scope-diameter-${sys.key}`}>Diâmetro <HelpTip icon help="Mesmo padrão do RDO: polegadas por seleção comum ou milímetros digitados." /></label>
                            <div className="num-unit acp-diameter-field">
                              {sys.diameterUnit === 'pol' ? (
                                <Select
                                  id={`scope-diameter-${sys.key}`}
                                  value={sys.diameter}
                                  onChange={e => changeSystem(svc.key, sys.key, { diameter: e.target.value })}
                                  aria-label="Diâmetro em polegadas"
                                >
                                  <option value="">—</option>
                                  {inchDiameters.map(value => <option key={value} value={value}>{value}</option>)}
                                </Select>
                              ) : (
                                <Input
                                  id={`scope-diameter-${sys.key}`}
                                  type="number"
                                  min="0"
                                  step="any"
                                  inputMode="decimal"
                                  placeholder="0"
                                  value={sys.diameter}
                                  onChange={e => changeSystem(svc.key, sys.key, { diameter: e.target.value })}
                                />
                              )}
                              <Select
                                value={sys.diameterUnit}
                                onChange={e => changeSystem(svc.key, sys.key, { diameterUnit: e.target.value as PlannedDiameterUnit, diameter: '' })}
                                aria-label="Unidade do diâmetro"
                              >
                                {Object.entries(DIAMETER_UNIT_LABELS).map(([value, label]) => (
                                  <option key={value} value={value}>{label}</option>
                                ))}
                              </Select>
                            </div>
                          </div>
                        ) : null}
                        <div className="field-group">
                          <label htmlFor={`scope-quantity-${sys.key}`}>
                            {QUANTITY_LABELS[sys.systemType]} <HelpTip icon help="Quantitativo vendido/previsto deste sistema. É o denominador do avanço (realizado ÷ previsto)." />
                          </label>
                          <div className="num-unit">
                            <Input
                              id={`scope-quantity-${sys.key}`}
                              type="number" min={isUnit ? '1' : '0'} step={isUnit ? '1' : 'any'} inputMode={isUnit ? 'numeric' : 'decimal'} placeholder="0"
                              value={sys.quantity}
                              onChange={e => changeSystem(svc.key, sys.key, { quantity: e.target.value })}
                            />
                            <span className="acp-unit-tag">{UNIT_LABELS[SYSTEM_UNIT[sys.systemType]]}</span>
                          </div>
                        </div>
                        <RemoveIconButton className="acp-sys-del" label="Remover sistema" onClick={() => removeSystem(svc.key, sys.key)} />
                      </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <Button variant="secondary" size="sm" className="acp-add-sys" onClick={() => addSystem(svc.key)}>
                + Adicionar sistema
              </Button>
              </div>
            </div>
            );
          })}
            </div>
            <Button variant="secondary" size="sm" className="acp-add-sys" onClick={() => addService(group.key)}>+ Adicionar serviço</Button>
            </div>
          </details>)}
        </div>
      )}
      <Button variant="secondary" size="sm" className="acp-add-sys"
        onClick={addScope}
      >
        + Adicionar escopo
      </Button>
      {services.length > 0 ? (
        <div className={`acp-weight-sum ${services.some(service => service.contributionKey) || Math.round(weightSum) === 100 ? 'ok' : 'warn'}`}>
          Soma dos pesos: {weightSum.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%
          {services.some(service => service.contributionKey) ? ' — pesos tratados separadamente por proposta' : Math.round(weightSum) !== 100 ? ' — o ideal é somar 100%' : ''}
        </div>
      ) : null}

      <p className="acp-schedule-ds__muted">Preencha uma linha por equipamento do cliente, sistema e bitola. Deixe os dois nomes vazios somente para uma meta global. Não repita um total agrupado em cada equipamento.</p>
        </div>
      </details>
      {beforeOvertime}

      {staleHours ? <Alert tone="warning">
        As horas ou a proposta mudaram durante a edição. Atualize antes de salvar.
        <Button variant="secondary" size="sm" onClick={() => {
          const next = fromScope(data);
          dirtyRef.current = false;
          setServices(next.services); setNormalHours(next.normalHours); setOvertime(next.overtime);
          setCollapsedServices(new Set(next.services.map(service => service.key)));
          touchedWeights.current = new Set(next.services.map(service => service.key));
          setBaseline(normalize(next.services, next.normalHours, next.overtime));
          setLoadedFingerprint(data.hoursPlan?.fingerprint);
        }}>Descartar alterações do escopo e atualizar</Button>
      </Alert> : null}
      <PlannedHoursReview plan={data.hoursPlan} canManage={canManage}
        disabled={dirty || resolutionDisabled || mutation.isPending || resolutionMutation.isPending}
        onResolve={choice => resolutionMutation.mutate(choice)} />
      <fieldset className="acp-schedule-ds__hours-fields" disabled={!canManage || commercialHours || staleHours || resolutionMutation.isPending}>
      <div className="acp-schedule-ds__hours-block">
      <h3 className="acp-schedule-ds__section-title">Previsão de horas normais</h3>
      <p className="acp-schedule-ds__muted">
        {commercialHours ? 'Total de horas normais da equipe, fornecido pelo comercial.' : 'Informe o total de horas normais previstas. O valor já deve incluir todos os colaboradores; se houver mais de uma linha, elas são somadas.'}
      </p>

      {normalHours.length === 0 ? (
        <p className="acp-schedule-ds__muted">Nenhuma hora normal prevista.</p>
      ) : (
        <div className="acp-ot-list">
          {normalHours.map(row => (
            <div className="acp-ot-row" key={row.key}>
              <div className="field-group acp-ot-role">
                <label htmlFor={`scope-normal-role-${row.key}`}>Cargo (opcional) <HelpTip icon help="Use apenas se quiser quebrar o total previsto por cargo. O cálculo soma todas as linhas." /></label>
                <Select id={`scope-normal-role-${row.key}`} value={row.jobRoleId} onChange={e => updateRow(setNormalHours, row.key, { jobRoleId: e.target.value })}>
                  <option value="">— selecione —</option>
                  {(roles ?? []).map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                </Select>
              </div>
              <div className="field-group">
                <label htmlFor={`scope-normal-hours-${row.key}`}>Horas previstas <HelpTip icon help="Total de horas normais previstas (vendidas). Não multiplica por colaborador." /></label>
                <Input
                  id={`scope-normal-hours-${row.key}`}
                  type="number" min="0" step="any" inputMode="decimal" placeholder="0"
                  value={row.hours}
                  onChange={e => updateRow(setNormalHours, row.key, { hours: e.target.value })}
                />
              </div>
              <RemoveIconButton className="acp-sys-del" label="Remover horas normais" onClick={() => removeRow(setNormalHours, row.key)} />
            </div>
          ))}
        </div>
      )}
      <Button variant="secondary" size="sm" className="acp-add-sys"
        onClick={() => setNormalHours(prev => [...prev, { key: nextKey(), jobRoleId: '', hours: '' }])}
      >
        + Adicionar horas normais
      </Button>
      </div>

      <div className="acp-schedule-ds__hours-block">
      <h3 className="acp-schedule-ds__section-title">Previsão de hora extra</h3>
      <p className="acp-schedule-ds__muted">
        {commercialHours ? 'Total comercial de horas extras e de fim de semana da equipe.' : 'Informe o total de horas extras previstas. O valor já deve incluir todos os colaboradores; se houver mais de uma linha, elas são somadas.'}
      </p>

      {overtime.length === 0 ? (
        <p className="acp-schedule-ds__muted">Nenhuma hora extra prevista.</p>
      ) : (
        <div className="acp-ot-list">
          {overtime.map(row => (
            <div className="acp-ot-row" key={row.key}>
              <div className="field-group acp-ot-role">
                <label htmlFor={`scope-overtime-role-${row.key}`}>Cargo (opcional) <HelpTip icon help="Use apenas se quiser quebrar o total previsto por cargo. O cálculo soma todas as linhas." /></label>
                <Select id={`scope-overtime-role-${row.key}`} value={row.jobRoleId} onChange={e => updateRow(setOvertime, row.key, { jobRoleId: e.target.value })}>
                  <option value="">— selecione —</option>
                  {(roles ?? []).map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                </Select>
              </div>
              <div className="field-group">
                <label htmlFor={`scope-overtime-hours-${row.key}`}>Horas previstas <HelpTip icon help="Total de horas extras previstas (vendidas). Não multiplica por colaborador." /></label>
                <Input
                  id={`scope-overtime-hours-${row.key}`}
                  type="number" min="0" step="any" inputMode="decimal" placeholder="0"
                  value={row.hours}
                  onChange={e => updateRow(setOvertime, row.key, { hours: e.target.value })}
                />
              </div>
              <RemoveIconButton className="acp-sys-del" label="Remover hora extra" onClick={() => removeRow(setOvertime, row.key)} />
            </div>
          ))}
        </div>
      )}
      <Button variant="secondary" size="sm" className="acp-add-sys"
        onClick={() => setOvertime(prev => [...prev, { key: nextKey(), jobRoleId: '', hours: '' }])}
      >
        + Adicionar hora extra
      </Button>
      </div>
      </fieldset>
    </div>
  );
});

function updateRow<T extends { key: string }>(
  setter: React.Dispatch<React.SetStateAction<T[]>>,
  key: string,
  patch: Partial<T>
) {
  setter(prev => prev.map(r => (r.key === key ? { ...r, ...patch } : r)));
}

function removeRow<T extends { key: string }>(setter: React.Dispatch<React.SetStateAction<T[]>>, key: string) {
  setter(prev => prev.filter(r => r.key !== key));
}
