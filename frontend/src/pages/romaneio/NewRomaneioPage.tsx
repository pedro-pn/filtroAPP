import { BrandLoading } from '../../components/brand/BrandLoading';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router';

import {
  createRomaneio,
  createRomaneioDraft,
  fetchRomaneioChecklistMap,
  getRomaneio,
  listRomaneioCatalog,
  listRomaneioDrafts,
  listRomaneioProjects,
  listRomaneioReturnItems,
  removeRomaneioDraft,
  updateRomaneio,
  updateRomaneioDraft,
  type Romaneio,
  type RomaneioCatalogItem,
  type RomaneioChecklistInfo,
  type RomaneioChecklistItemStatus,
  type RomaneioCreatePayload,
  type RomaneioDraftPayload,
  type RomaneioItemKind,
  type RomaneioMeasureType,
  type RomaneioReturnItem,
  type RomaneioType
} from '../../api/romaneio';

import { useAuth } from '../../auth/AuthContext';
import { RemoveIconButton } from '../../components/ui/RemoveIconButton';
import { Button } from '../../components/ui/ds';
import { SignatureDialog } from '../../components/reports/SignatureDialog';
import { useToast } from '../../components/ui/ToastContext';
import { Modal } from '../../components/ui/Modal';
import { SearchBar } from '../../components/ui/SearchBar';
import { SearchCombobox } from '../../components/ui/SearchCombobox';
import { PageHeader } from '../../layout/PageHeader';
import { OperationalModuleAppShell } from '../OperationalModuleAppShell';
import { autosaveDraftTargetId } from '../../utils/draftAutosave';
import { defaultRomaneioUnit, romaneioMeasureLabel, romaneioSelectedItemHasEditableQuantity, romaneioUsesVariableQuantity } from '../../utils/romaneioMeasure';
import { mergeRomaneioReturnSelection, romaneioReturnKey } from '../../utils/romaneioReturnItems';
import { RomaneioChecklistModal } from './RomaneioChecklistModal';
import { findCatalogItemForQrScan, romaneioQrRequiresQuantity, type RomaneioQrScan } from '../../utils/romaneioQr';
import { todayDateOnly } from '../../utils/dateOnly';
import { RomaneioProjectAvailabilityNovelty } from './RomaneioProjectAvailabilityNovelty';
import { RomaneioQrNovelty } from './RomaneioQrNovelty';
import { RomaneioQrScannerModal } from './RomaneioQrScannerModal';
import { RomaneioQuantityInput } from './RomaneioQuantityInput';
import './RomaneioPage.ds.css';

interface SelectedItem {
  key: string;
  catalogItemId?: string | null;
  itemCode?: string | null;
  itemName: string;
  categoryName: string;
  kind: RomaneioItemKind;
  measureType: RomaneioMeasureType;
  quantity: number;
  unitLabel: string;
  isCustom: boolean;
  isExtra?: boolean;
  returnMaxQuantity?: number;
}

const MANUAL_PROJECT_OPTION = '__manual_project__';
const DEFAULT_CHECKLIST_STATUS: RomaneioChecklistItemStatus = 'CONFORME';
const CHECKLIST_STATUS_VALUES: RomaneioChecklistItemStatus[] = ['CONFORME', 'NAO_CONFORME', 'NAO_APLICAVEL'];

type ChecklistStatusMap = Record<string, RomaneioChecklistItemStatus>;
type ChecklistStatusesByCatalogItem = Record<string, ChecklistStatusMap>;

function itemLabel(item: RomaneioCatalogItem) {
  return [item.code, item.name].filter(Boolean).join(' - ');
}

function catalogItemTypeLabel(item: RomaneioCatalogItem) {
  if (item.sourceType === 'STOCK') return 'Estoque';
  return item.kind === 'CONNECTION' ? 'Conexão' : 'Equipamento';
}

function projectLabel(project: { code: string; name?: string | null }) {
  const name = String(project.name || '').trim();
  return name ? `Missão ${project.code} - ${name}` : `Missão ${project.code}`;
}

function numericProjectCode(value: string) {
  return value.replace(/\D/g, '');
}

function romaneioItemsToSelectedItems(romaneio: Romaneio): SelectedItem[] {
  return (romaneio.items || []).map(item => ({
    key: item.id,
    catalogItemId: item.catalogItemId || null,
    itemCode: item.itemCode || null,
    itemName: item.itemName,
    categoryName: item.categoryName,
    kind: item.kind,
    measureType: item.measureType,
    quantity: Number(item.quantity),
    unitLabel: item.unitLabel,
    isCustom: item.isCustom,
    isExtra: item.isExtra
  }));
}

function normalizeChecklistItemStatus(value: unknown): RomaneioChecklistItemStatus {
  return CHECKLIST_STATUS_VALUES.includes(value as RomaneioChecklistItemStatus)
    ? value as RomaneioChecklistItemStatus
    : DEFAULT_CHECKLIST_STATUS;
}

function checklistStatusFromSnapshotItem(item: { checked?: boolean; status?: RomaneioChecklistItemStatus | null }): RomaneioChecklistItemStatus {
  if (item.status) return normalizeChecklistItemStatus(item.status);
  if (typeof item.checked === 'boolean') return item.checked ? 'CONFORME' : 'NAO_CONFORME';
  return DEFAULT_CHECKLIST_STATUS;
}

function checklistStatusesFromRomaneio(romaneio: Romaneio): ChecklistStatusesByCatalogItem {
  const statuses: ChecklistStatusesByCatalogItem = {};
  (romaneio.checklists || []).forEach(checklist => {
    if (!checklist.catalogItemId) return;
    statuses[checklist.catalogItemId] = checklist.items.reduce<ChecklistStatusMap>((acc, item) => {
      acc[item.text] = checklistStatusFromSnapshotItem(item);
      return acc;
    }, {});
  });
  return statuses;
}

function coerceChecklistStatusesPayload(value: unknown): ChecklistStatusesByCatalogItem {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const statuses: ChecklistStatusesByCatalogItem = {};
  Object.entries(value as Record<string, unknown>).forEach(([catalogItemId, rawStatusMap]) => {
    if (!rawStatusMap || typeof rawStatusMap !== 'object' || Array.isArray(rawStatusMap)) return;
    statuses[catalogItemId] = Object.entries(rawStatusMap as Record<string, unknown>)
      .reduce<ChecklistStatusMap>((acc, [text, status]) => {
        acc[text] = normalizeChecklistItemStatus(status);
        return acc;
      }, {});
  });
  return statuses;
}

function legacyChecklistSelectionsToStatuses(value: unknown): ChecklistStatusesByCatalogItem {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const statuses: ChecklistStatusesByCatalogItem = {};
  Object.entries(value as Record<string, unknown>).forEach(([catalogItemId, checkedTexts]) => {
    if (!Array.isArray(checkedTexts)) return;
    statuses[catalogItemId] = checkedTexts.reduce<ChecklistStatusMap>((acc, text) => {
      acc[String(text)] = 'CONFORME';
      return acc;
    }, {});
  });
  return statuses;
}

function returnItemsToSelectedItems(items: RomaneioReturnItem[]): SelectedItem[] {
  return (items || []).map(item => {
    const maxQuantity = Number(item.maxQuantity);
    return {
      key: item.key,
      catalogItemId: item.catalogItemId || null,
      itemCode: item.itemCode || null,
      itemName: item.itemName,
      categoryName: item.categoryName,
      kind: item.kind,
      measureType: item.measureType,
      quantity: Number.isFinite(maxQuantity) ? maxQuantity : Number(item.quantity),
      unitLabel: item.unitLabel,
      isCustom: item.isCustom,
      isExtra: false,
      returnMaxQuantity: Number.isFinite(maxQuantity) ? maxQuantity : Number(item.quantity)
    };
  });
}

function extraQuantityKey(itemId: string) {
  return `extra:${itemId}`;
}

function romaneioTypeLabel(type: RomaneioType) {
  return type === 'INBOUND' ? 'Entrada' : 'Saída';
}

function draftProjectDateKey(draft: { projectId?: string | null; reportDate?: string | null; payload?: Record<string, unknown> }) {
  const payload = draft.payload || {};
  const draftProjectId = draft.projectId || (typeof payload.projectId === 'string' ? payload.projectId : '');
  const draftProjectCode = typeof payload.projectCode === 'string' ? numericProjectCode(payload.projectCode) : '';
  const draftReportDate = draft.reportDate || (typeof payload.reportDate === 'string' ? payload.reportDate : '');
  const draftType = payload.romaneioType === 'INBOUND' ? 'INBOUND' : 'OUTBOUND';
  const projectKey = draftProjectId || (draftProjectCode ? `code:${draftProjectCode}` : '');
  return projectKey && draftReportDate ? `${draftType}|${projectKey}|${draftReportDate.slice(0, 10)}` : '';
}

export function NewRomaneioPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const showToast = useToast();
  const queryClient = useQueryClient();
  const draftSaveTimerRef = useRef<number | null>(null);
  const lastAutoSaveSignatureRef = useRef('');
  const hydratedDraftKeyRef = useRef('');
  const hydratedEditRef = useRef<{ id: string; fingerprint: string } | null>(null);
  const hydratedReturnItemsKeyRef = useRef('');
  const isSubmittingRef = useRef(false);
  const [romaneioType, setRomaneioType] = useState<RomaneioType>('OUTBOUND');
  const [projectId, setProjectId] = useState('');
  const [manualProjectMode, setManualProjectMode] = useState(false);
  const [manualProjectCode, setManualProjectCode] = useState('');
  const [romaneioDate, setRomaneioDate] = useState(todayDateOnly);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [driverName, setDriverName] = useState('');
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [cargoWeight, setCargoWeight] = useState('');
  const [cargoWeightUnit, setCargoWeightUnit] = useState<'kg' | 'ton'>('kg');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [extraCategoryFilter, setExtraCategoryFilter] = useState('');
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(() => new Set());
  const [selectedItems, setSelectedItems] = useState<SelectedItem[]>([]);
  const [draftHydrationSeq, setDraftHydrationSeq] = useState(0);
  const [checklistStatuses, setChecklistStatuses] = useState<ChecklistStatusesByCatalogItem>({});
  const [activeChecklistItem, setActiveChecklistItem] = useState<SelectedItem | null>(null);
  const [checklistSignatureImage, setChecklistSignatureImage] = useState('');
  const [checklistSignatureOpen, setChecklistSignatureOpen] = useState(false);
  const [extraItemModalOpen, setExtraItemModalOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [qrScannerOpen, setQrScannerOpen] = useState(false);
  const [qrQuantityItem, setQrQuantityItem] = useState<RomaneioCatalogItem | null>(null);
  const [qrQuantity, setQrQuantity] = useState('');
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [custom, setCustom] = useState({
    itemName: '',
    categoryName: 'Itens não listados',
    kind: 'EQUIPMENT' as RomaneioItemKind,
    measureType: 'UNIT' as RomaneioMeasureType,
    quantity: '1',
    unitLabel: 'unidade'
  });

  const draftParam = searchParams.get('draft') || '';
  const editId = searchParams.get('edit') || '';
  const isEditing = Boolean(editId);
  const projectsQuery = useQuery({
    queryKey: ['romaneio-projects', romaneioType],
    queryFn: () => listRomaneioProjects({ type: romaneioType })
  });
  const catalogQuery = useQuery({
    queryKey: ['romaneio-catalog'],
    queryFn: listRomaneioCatalog,
    enabled: romaneioType === 'OUTBOUND' || extraItemModalOpen
  });
  const checklistMapQuery = useQuery({
    queryKey: ['romaneio-checklist-map'],
    queryFn: fetchRomaneioChecklistMap,
    enabled: romaneioType === 'OUTBOUND'
  });
  const draftsQuery = useQuery({ queryKey: ['romaneio-drafts'], queryFn: listRomaneioDrafts, enabled: !isEditing });
  const editQuery = useQuery({
    queryKey: ['romaneio', editId],
    queryFn: () => getRomaneio(editId),
    enabled: isEditing
  });
  const saveMutation = useMutation({
    mutationFn: (payload: RomaneioCreatePayload) => (
      isEditing ? updateRomaneio(editId, payload) : createRomaneio(payload)
    )
  });

  const projectOptions = useMemo(() => {
    const projects = [...(projectsQuery.data || [])];
    const editProject = editQuery.data?.project;
    // Preserve the project attached to an existing romaneio while editing.
    // Archived or temporarily unavailable outbound projects may be absent from
    // the selectable-projects endpoint, but the backend still returns them with
    // the romaneio and permits the edit for authorized users.
    if (editProject && !projects.some(project => project.id === editProject.id)) projects.push(editProject);
    return projects;
  }, [editQuery.data?.project, projectsQuery.data]);

  const selectedProject = useMemo(
    () => projectOptions.find(project => project.id === projectId) || null,
    [projectId, projectOptions]
  );
  const typedProjectCode = manualProjectCode.trim();
  const projectSelectValue = projectId || (manualProjectMode ? MANUAL_PROJECT_OPTION : '');
  const projectReferenceLabel = selectedProject
    ? projectLabel(selectedProject)
    : typedProjectCode
      ? `Missão ${typedProjectCode}`
      : '-';
  const returnItemsQuery = useQuery({
    queryKey: ['romaneio-return-items', { projectId, projectCode: typedProjectCode, editId }],
    queryFn: () => listRomaneioReturnItems({
      projectId: projectId || null,
      projectCode: typedProjectCode || null,
      excludeRomaneioId: editId || null
    }),
    enabled: romaneioType === 'INBOUND' && Boolean(projectId || typedProjectCode)
  });

  const activeCatalog = useMemo(() => {
    const needle = catalogSearch.trim().toLowerCase();
    return (catalogQuery.data || [])
      .filter(item => item.isActive)
      .filter(item => !needle || `${item.code || ''} ${item.name} ${item.categoryName}`.toLowerCase().includes(needle));
  }, [catalogQuery.data, catalogSearch]);

  // Inclui itens inativos: o romaneio em edição pode ter item que saiu do catálogo depois.
  const catalogById = useMemo(
    () => new Map((catalogQuery.data || []).map(item => [item.id, item])),
    [catalogQuery.data]
  );

  const groupedCatalog = useMemo(() => {
    const map = new Map<string, RomaneioCatalogItem[]>();
    activeCatalog.forEach(item => {
      if (!map.has(item.categoryName)) map.set(item.categoryName, []);
      map.get(item.categoryName)?.push(item);
    });
    return Array.from(map.entries());
  }, [activeCatalog]);

  const extraCategoryOptions = useMemo(() => (
    Array.from(new Set((catalogQuery.data || [])
      .filter(item => item.isActive)
      .map(item => item.categoryName)
      .filter(Boolean)))
      .sort((a, b) => a.localeCompare(b, 'pt-BR'))
  ), [catalogQuery.data]);

  const extraCategoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    activeCatalog.forEach(item => {
      counts.set(item.categoryName, (counts.get(item.categoryName) || 0) + 1);
    });
    return counts;
  }, [activeCatalog]);

  const extraVisibleCategories = useMemo(() => (
    extraCategoryOptions
      .map(category => ({ category, count: extraCategoryCounts.get(category) || 0 }))
      .filter(item => item.count > 0)
  ), [extraCategoryCounts, extraCategoryOptions]);

  const selectedExtraCategory = extraCategoryFilter || extraVisibleCategories[0]?.category || '';
  const extraCategoryItems = useMemo(() => (
    selectedExtraCategory
      ? activeCatalog.filter(item => item.categoryName === selectedExtraCategory)
      : []
  ), [activeCatalog, selectedExtraCategory]);

  useEffect(() => {
    if (!extraItemModalOpen) return;
    if (extraCategoryFilter && extraVisibleCategories.some(item => item.category === extraCategoryFilter)) return;
    setExtraCategoryFilter(extraVisibleCategories[0]?.category || '');
  }, [extraCategoryFilter, extraItemModalOpen, extraVisibleCategories]);

  function clearSelectedItemsForContextChange() {
    setSelectedItems([]);
    setQuantities({});
    setChecklistStatuses({});
    setActiveChecklistItem(null);
    setExtraItemModalOpen(false);
    setExtraCategoryFilter('');
    setQrScannerOpen(false);
    setQrQuantityItem(null);
    setQrQuantity('');
    hydratedReturnItemsKeyRef.current = '';
  }

  function handleRomaneioTypeChange(nextType: RomaneioType) {
    if (nextType === romaneioType) return;
    setRomaneioType(nextType);
    setProjectId('');
    setManualProjectMode(false);
    setManualProjectCode('');
    clearSelectedItemsForContextChange();
  }

  useEffect(() => {
    if (romaneioType !== 'OUTBOUND' || projectsQuery.isLoading || !projectId) return;
    if (projectOptions.some(project => project.id === projectId)) return;
    setProjectId('');
    setSelectedItems([]);
    setQuantities({});
    setChecklistStatuses({});
    hydratedReturnItemsKeyRef.current = '';
  }, [projectId, projectOptions, projectsQuery.isLoading, romaneioType]);

  function updateSelectedItemQuantity(key: string, quantityText: string) {
    const quantity = Number(quantityText);
    setSelectedItems(current => current.map(item => {
      if (item.key !== key) return item;
      return {
        ...item,
        quantity: Number.isFinite(quantity) ? quantity : 0
      };
    }));
  }

  function addCatalogItemWithQuantity(item: RomaneioCatalogItem, quantity: number) {
    if (!Number.isFinite(quantity) || quantity <= 0) {
      showToast('Informe a quantidade do item.');
      return false;
    }
    if (!romaneioUsesVariableQuantity(item.measureType) && item.isSerialized && selectedItems.some(selected => selected.catalogItemId === item.id)) {
      showToast('Este item único já foi adicionado.');
      return false;
    }

    const next: SelectedItem = {
      key: item.id,
      catalogItemId: item.id,
      itemCode: item.code || null,
      itemName: item.name,
      categoryName: item.categoryName,
      kind: item.kind,
      measureType: item.measureType,
      quantity,
      unitLabel: item.defaultUnitLabel || defaultRomaneioUnit(item.measureType),
      isCustom: false
    };
    setSelectedItems(current => {
      const existing = current.find(selected => selected.catalogItemId === item.id);
      if (!existing) return [...current, next];
      return current.map(selected => selected.catalogItemId === item.id
        ? { ...selected, quantity, unitLabel: item.defaultUnitLabel || defaultRomaneioUnit(item.measureType) }
        : selected
      );
    });
    setQuantities(current => ({ ...current, [item.id]: '' }));
    if (checklistMapQuery.data?.map[item.id]) {
      setActiveChecklistItem(next);
    }
    return true;
  }

  function addCatalogItem(item: RomaneioCatalogItem) {
    const variableQuantity = romaneioUsesVariableQuantity(item.measureType);
    const quantity = Number(quantities[item.id] || (variableQuantity ? '' : item.isSerialized ? 1 : ''));
    addCatalogItemWithQuantity(item, quantity);
  }

  function handleScannedCatalogItem(scan: RomaneioQrScan) {
    setQrScannerOpen(false);
    // Aceita o QR antigo (id do item) e o novo (URL da página pública, pelo token do item).
    const item = findCatalogItemForQrScan(catalogQuery.data || [], scan);
    if (!item) {
      showToast('Equipamento não encontrado ou inativo no catálogo do romaneio.');
      return;
    }

    if (romaneioQrRequiresQuantity(item)) {
      setQrQuantityItem(item);
      setQrQuantity('');
      return;
    }

    if (addCatalogItemWithQuantity(item, 1)) {
      showToast('Equipamento adicionado pelo QR code.');
    }
  }

  function confirmScannedItemQuantity(event: FormEvent) {
    event.preventDefault();
    if (!qrQuantityItem) return;
    const quantity = Number(qrQuantity);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      showToast('Informe uma quantidade válida.');
      return;
    }
    if (!addCatalogItemWithQuantity(qrQuantityItem, quantity)) return;
    setQrQuantityItem(null);
    setQrQuantity('');
    showToast('Equipamento adicionado pelo QR code.');
  }

  function addExtraCatalogItem(item: RomaneioCatalogItem) {
    const variableQuantity = romaneioUsesVariableQuantity(item.measureType);
    const showQuantityInput = variableQuantity || !item.isSerialized;
    const quantity = showQuantityInput ? Number(quantities[extraQuantityKey(item.id)] || '') : 1;
    if (!quantity || quantity <= 0) {
      showToast('Informe a quantidade do item extra.');
      return;
    }

    setSelectedItems(current => [...current, {
      key: `extra-${item.id}-${Date.now()}`,
      catalogItemId: item.id,
      itemCode: item.code || null,
      itemName: item.name,
      categoryName: item.categoryName,
      kind: item.kind,
      measureType: item.measureType,
      quantity,
      unitLabel: item.defaultUnitLabel || defaultRomaneioUnit(item.measureType),
      isCustom: false,
      isExtra: true
    }]);
    setQuantities(current => ({ ...current, [extraQuantityKey(item.id)]: '' }));
    showToast('Item extra adicionado.');
  }

  function addCustomItem() {
    const quantity = Number(custom.quantity);
    if (!custom.itemName.trim() || !custom.categoryName.trim() || !quantity || quantity <= 0) {
      showToast('Preencha o item não listado.');
      return;
    }
    setSelectedItems(current => [...current, {
      key: `custom-${Date.now()}`,
      itemName: custom.itemName.trim(),
      categoryName: custom.categoryName.trim(),
      kind: custom.kind,
      measureType: custom.measureType,
      quantity,
      unitLabel: custom.unitLabel || defaultRomaneioUnit(custom.measureType),
      isCustom: true
    }]);
    setCustom({
      itemName: '',
      categoryName: 'Itens não listados',
      kind: 'EQUIPMENT',
      measureType: 'UNIT',
      quantity: '1',
      unitLabel: 'unidade'
    });
  }

  function removeSelectedItem(key: string) {
    const item = selectedItems.find(selected => selected.key === key);
    setSelectedItems(current => current.filter(selected => selected.key !== key));
    if (item?.catalogItemId) {
      setChecklistStatuses(current => {
        const next = { ...current };
        delete next[item.catalogItemId || ''];
        return next;
      });
    }
  }

  function liveChecklistInfo(item: SelectedItem): RomaneioChecklistInfo | null {
    return item.catalogItemId ? checklistMapQuery.data?.map[item.catalogItemId] || null : null;
  }

  function snapshotChecklistInfo(item: SelectedItem): RomaneioChecklistInfo | null {
    if (!isEditing || !item.catalogItemId) return null;
    const checklist = (editQuery.data?.checklists || []).find(entry => entry.catalogItemId === item.catalogItemId);
    if (!checklist) return null;
    return {
      equipmentId: checklist.equipmentId || '',
      equipmentCode: checklist.equipmentCode,
      equipmentName: checklist.equipmentName,
      categoryName: checklist.categoryName || '',
      displayNameOrTag: checklist.displayNameOrTag || checklist.equipmentCode || checklist.equipmentName,
      displayMode: checklist.displayMode || 'AUTO',
      items: checklist.items.map(entry => entry.text)
    };
  }

  function checklistInfoForItem(item: SelectedItem): RomaneioChecklistInfo | null {
    return snapshotChecklistInfo(item) || liveChecklistInfo(item);
  }

  function statusesForItem(item: SelectedItem): ChecklistStatusMap {
    if (!item.catalogItemId) return {};
    const currentStatuses = checklistStatuses[item.catalogItemId] || {};
    const checklistInfo = checklistInfoForItem(item);
    if (!checklistInfo?.items?.length) return currentStatuses;
    return checklistInfo.items.reduce<ChecklistStatusMap>((acc, text) => {
      acc[text] = normalizeChecklistItemStatus(currentStatuses[text]);
      return acc;
    }, {});
  }

  function saveChecklist(item: SelectedItem, statuses: ChecklistStatusMap) {
    if (!item.catalogItemId) return;
    setChecklistStatuses(current => ({ ...current, [item.catalogItemId || '']: statuses }));
    setActiveChecklistItem(null);
  }

  function toggleCategory(category: string) {
    setExpandedCategories(current => {
      const next = new Set(current);
      if (next.has(category)) {
        next.delete(category);
      } else {
        next.add(category);
      }
      return next;
    });
  }

  const currentDraftKey = useCallback(() => {
    const projectKey = projectId || (typedProjectCode ? `code:${typedProjectCode.toUpperCase()}` : '');
    return projectKey && romaneioDate ? `${romaneioType}|${projectKey}|${romaneioDate.slice(0, 10)}` : '';
  }, [projectId, romaneioDate, romaneioType, typedProjectCode]);

  const matchingDraftIds = useCallback(() => {
    const key = currentDraftKey();
    if (!key) return [];
    return (draftsQuery.data || []).filter(draft => draftProjectDateKey(draft) === key).map(draft => draft.id);
  }, [currentDraftKey, draftsQuery.data]);

  const buildDraftPayload = useCallback((): RomaneioDraftPayload => {
    return {
      projectId: projectId || null,
      projectCode: typedProjectCode || null,
      reportDate: romaneioDate,
      title: selectedProject
        ? `Romaneio de ${romaneioTypeLabel(romaneioType).toLowerCase()} - ${projectLabel(selectedProject)}`
        : typedProjectCode
          ? `Romaneio de ${romaneioTypeLabel(romaneioType).toLowerCase()} - ${typedProjectCode}`
          : 'Romaneio em andamento',
      payload: {
        __module: 'romaneio',
        romaneioType,
        projectId,
        projectCode: typedProjectCode,
        romaneioDate,
        driverName,
        vehiclePlate,
        cargoWeight,
        cargoWeightUnit,
        selectedItems,
        checklistStatuses,
        checklistSignatureImage,
        quantities,
        custom
      }
    };
  }, [
    cargoWeight,
    cargoWeightUnit,
    custom,
    driverName,
    projectId,
    quantities,
    romaneioDate,
    romaneioType,
    selectedItems,
    checklistStatuses,
    checklistSignatureImage,
    selectedProject,
    typedProjectCode,
    vehiclePlate
  ]);

  const hydrateDraft = useCallback((draft: { id: string; projectId?: string | null; reportDate?: string | null; payload?: Record<string, unknown> }) => {
    const payload = draft.payload || {};
    const nextProjectId = typeof payload.projectId === 'string' ? payload.projectId : draft.projectId || '';
    const nextProjectCode = typeof payload.projectCode === 'string' ? numericProjectCode(payload.projectCode) : '';
    const nextDate = typeof payload.romaneioDate === 'string'
      ? payload.romaneioDate
      : typeof payload.reportDate === 'string'
        ? payload.reportDate
        : draft.reportDate || todayDateOnly();

    setDraftId(draft.id);
    const nextType = payload.romaneioType === 'INBOUND' ? 'INBOUND' : 'OUTBOUND';
    setRomaneioType(nextType);
    setProjectId(nextProjectId);
    const usesManualProjectCode = nextType === 'INBOUND' && !nextProjectId && Boolean(nextProjectCode);
    setManualProjectMode(usesManualProjectCode);
    setManualProjectCode(usesManualProjectCode ? nextProjectCode : '');
    setRomaneioDate(nextDate.slice(0, 10));
    setDriverName(typeof payload.driverName === 'string' ? payload.driverName : '');
    setVehiclePlate(typeof payload.vehiclePlate === 'string' ? payload.vehiclePlate : '');
    setCargoWeight(typeof payload.cargoWeight === 'string' || typeof payload.cargoWeight === 'number' ? String(payload.cargoWeight) : '');
    setCargoWeightUnit(payload.cargoWeightUnit === 'ton' ? 'ton' : 'kg');
    setSelectedItems(Array.isArray(payload.selectedItems) ? payload.selectedItems as SelectedItem[] : []);
    setChecklistStatuses(Object.keys(coerceChecklistStatusesPayload(payload.checklistStatuses)).length
      ? coerceChecklistStatusesPayload(payload.checklistStatuses)
      : legacyChecklistSelectionsToStatuses(payload.checklistSelections));
    setChecklistSignatureImage(typeof payload.checklistSignatureImage === 'string' ? payload.checklistSignatureImage : '');
    setQuantities(
      payload.quantities && typeof payload.quantities === 'object' && !Array.isArray(payload.quantities)
        ? payload.quantities as Record<string, string>
        : {}
    );
    setCustom(current => (
      payload.custom && typeof payload.custom === 'object' && !Array.isArray(payload.custom)
        ? { ...current, ...(payload.custom as typeof custom) }
        : current
    ));
    const nextProjectKey = nextProjectId || (nextProjectCode.trim() ? `code:${nextProjectCode.trim().toUpperCase()}` : '');
    hydratedDraftKeyRef.current = nextProjectKey && nextDate ? `${nextType}|${nextProjectKey}|${nextDate.slice(0, 10)}` : '';
    setDraftHydrationSeq(current => current + 1);
  }, []);

  useEffect(() => {
    if (isEditing || !draftParam || !draftsQuery.data?.length) return;
    if (draftId === draftParam) return;
    const draft = draftsQuery.data.find(item => item.id === draftParam);
    if (!draft) return;
    hydrateDraft(draft);
    showToast('Rascunho carregado.');
  }, [isEditing, draftParam, draftsQuery.data, draftId, hydrateDraft, showToast]);

  const currentEditFingerprintRef = useRef('');
  currentEditFingerprintRef.current = JSON.stringify([romaneioType, projectId, manualProjectMode, manualProjectCode, romaneioDate, driverName, vehiclePlate, cargoWeight, cargoWeightUnit, selectedItems, checklistStatuses, checklistSignatureImage]);
  useEffect(() => {
    const romaneio = editQuery.data;
    if (!romaneio || !isEditing) return;
    if (hydratedEditRef.current?.id === romaneio.id && hydratedEditRef.current.fingerprint !== currentEditFingerprintRef.current) return;
    hydratedEditRef.current = {
      id: romaneio.id,
      fingerprint: JSON.stringify([romaneio.type || 'OUTBOUND', romaneio.projectId, false, '', romaneio.romaneioDate.slice(0, 10), romaneio.driverName || '', romaneio.vehiclePlate || '', romaneio.cargoWeight == null ? '' : String(romaneio.cargoWeight), romaneio.cargoWeightUnit === 'ton' ? 'ton' : 'kg', romaneioItemsToSelectedItems(romaneio), checklistStatusesFromRomaneio(romaneio), ''])
    };
    setRomaneioType(romaneio.type || 'OUTBOUND');
    setProjectId(romaneio.projectId);
    setManualProjectMode(false);
    setManualProjectCode('');
    setRomaneioDate(romaneio.romaneioDate.slice(0, 10));
    setDriverName(romaneio.driverName || '');
    setVehiclePlate(romaneio.vehiclePlate || '');
    setCargoWeight(romaneio.cargoWeight == null ? '' : String(romaneio.cargoWeight));
    setCargoWeightUnit(romaneio.cargoWeightUnit === 'ton' ? 'ton' : 'kg');
    setSelectedItems(romaneioItemsToSelectedItems(romaneio));
    setChecklistStatuses(checklistStatusesFromRomaneio(romaneio));
    setChecklistSignatureImage('');
    setDraftId(null);
  }, [editQuery.data, isEditing]);

  useEffect(() => {
    if (romaneioType !== 'INBOUND') return;
    const returnItems = returnItemsQuery.data?.items || [];
    const hydrationKey = [
      projectId || '',
      typedProjectCode || '',
      editId || '',
      // O rascunho hidrata a lista inteira; a sequência força a lista de retorno
      // a ser reaplicada depois dele para nenhum item da saída ficar de fora.
      String(draftHydrationSeq),
      returnItems.map(item => `${item.key}:${item.maxQuantity}`).join(',')
    ].join('|');
    if (!returnItemsQuery.data || hydratedReturnItemsKeyRef.current === hydrationKey) return;
    hydratedReturnItemsKeyRef.current = hydrationKey;

    if (isEditing) {
      const maxByKey = new Map(returnItems.map(item => [item.key, Number(item.maxQuantity)]));
      setSelectedItems(current => current.map(item => {
        if (item.isExtra) return item;
        const maxQuantity = maxByKey.get(romaneioReturnKey(item));
        return maxQuantity == null ? item : { ...item, returnMaxQuantity: maxQuantity };
      }));
      return;
    }

    setSelectedItems(current => mergeRomaneioReturnSelection(returnItemsToSelectedItems(returnItems), current));
  }, [romaneioType, returnItemsQuery.data, projectId, typedProjectCode, editId, isEditing, draftHydrationSeq]);

  useEffect(() => {
    if (isEditing || draftParam || draftId) return;
    const key = currentDraftKey();
    if (!key || hydratedDraftKeyRef.current === key) return;
    const draft = (draftsQuery.data || []).find(item => draftProjectDateKey(item) === key);
    hydratedDraftKeyRef.current = key;
    if (!draft) return;

    hydrateDraft(draft);
    showToast('Rascunho carregado.');
  }, [isEditing, romaneioType, projectId, manualProjectCode, romaneioDate, draftsQuery.data, draftParam, draftId, currentDraftKey, hydrateDraft, showToast]);

  useEffect(() => {
    if (isEditing) return;
    if (isSubmittingRef.current) return;
    if (draftSaveTimerRef.current) window.clearTimeout(draftSaveTimerRef.current);

    if ((!projectId && !typedProjectCode) || !romaneioDate) {
      return;
    }

    draftSaveTimerRef.current = window.setTimeout(() => {
      const payload = buildDraftPayload();
      const sameProjectDateIds = matchingDraftIds();
      const targetId = autosaveDraftTargetId(draftId, sameProjectDateIds);
      const signature = JSON.stringify({ targetId: targetId || '', payload });
      if (signature === lastAutoSaveSignatureRef.current) return;
      lastAutoSaveSignatureRef.current = signature;

      void (async () => {
        try {
          const saved = targetId
            ? await updateRomaneioDraft(targetId, payload)
            : await createRomaneioDraft(payload);
          if (draftId !== saved.id) setDraftId(saved.id);
          await Promise.all(
            sameProjectDateIds
              .filter(id => id !== saved.id)
              .map(id => removeRomaneioDraft(id).catch(() => undefined))
          );
          queryClient.invalidateQueries({ queryKey: ['romaneio-drafts'] });
        } catch {
          // Autosave is intentionally silent.
        }
      })();
    }, 400);

    return () => {
      if (draftSaveTimerRef.current) window.clearTimeout(draftSaveTimerRef.current);
    };
  }, [
    projectId,
    romaneioType,
    manualProjectCode,
    typedProjectCode,
    romaneioDate,
    driverName,
    vehiclePlate,
    cargoWeight,
    cargoWeightUnit,
    selectedItems,
    checklistStatuses,
    checklistSignatureImage,
    quantities,
    custom,
    selectedProject,
    draftId,
    draftsQuery.data,
    buildDraftPayload,
    matchingDraftIds,
    queryClient,
    isEditing
  ]);

  function selectedItemsPayload() {
    return selectedItems.filter(item => Number(item.quantity) > 0).map(item => ({
      catalogItemId: item.catalogItemId || null,
      itemName: item.itemName,
      itemCode: item.itemCode || null,
      categoryName: item.categoryName,
      kind: item.kind,
      measureType: item.measureType,
      quantity: item.quantity,
      unitLabel: item.unitLabel,
      isCustom: item.isCustom,
      isExtra: Boolean(item.isExtra)
    }));
  }

  function checklistsPayload() {
    if (romaneioType !== 'OUTBOUND') return [];
    return selectedItems
      .flatMap(item => {
        const checklistInfo = checklistInfoForItem(item);
        if (!item.catalogItemId || !checklistInfo?.items.length) return [];
        const statuses = statusesForItem(item);
        return [{
          catalogItemId: item.catalogItemId,
          statuses: checklistInfo.items.map(text => ({
            text,
            status: normalizeChecklistItemStatus(statuses[text])
          }))
        }];
      });
  }

  function hasChecklistSignatureForSubmit() {
    return Boolean(checklistSignatureImage)
      || Boolean(isEditing && editQuery.data?.checklistSignatureImage)
      || checklistMapQuery.data?.hasSavedSignature === true;
  }

  function canSubmitRomaneio() {
    if (!projectId && !typedProjectCode) {
      showToast('Selecione o projeto ou informe o código da missão.');
      return false;
    }
    if (!romaneioDate || !driverName.trim() || !vehiclePlate.trim()) {
      showToast('Preencha os dados do cabeçalho.');
      return false;
    }
    if (cargoWeight && Number(cargoWeight) <= 0) {
      showToast('Informe um peso de carga válido.');
      return false;
    }
    if (romaneioType === 'OUTBOUND' && selectedItems.some(item => !(Number(item.quantity) > 0))) {
      showToast('Informe a quantidade de todos os itens ou remova o item da lista.');
      return false;
    }
    const payloadItems = selectedItemsPayload();
    if (!payloadItems.length) {
      showToast('Adicione ao menos um item.');
      return false;
    }
    if (romaneioType === 'INBOUND') {
      if (returnItemsQuery.isFetching) {
        showToast('Aguarde carregar os itens da saída.');
        return false;
      }
      const invalidItem = selectedItems.find(item => {
        if (item.isExtra) return false;
        const maxQuantity = item.returnMaxQuantity;
        return maxQuantity != null && Number(item.quantity) - maxQuantity > 0.0005;
      });
      if (invalidItem) {
        showToast('A quantidade de entrada não pode ser maior que a saída.');
        return false;
      }
    }
    return true;
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (saveMutation.isPending || isSubmittingRef.current) return;
    if (!canSubmitRomaneio()) return;
    setReviewOpen(true);
  }

  async function confirmSubmit() {
    if (saveMutation.isPending || isSubmittingRef.current) return;
    if (!canSubmitRomaneio()) return;
    const checklistPayload = checklistsPayload();
    if (checklistPayload.length && !hasChecklistSignatureForSubmit()) {
      showToast('Adicione a assinatura do responsável para gerar o checklist.');
      setChecklistSignatureOpen(true);
      return;
    }
    setReviewOpen(false);
    isSubmittingRef.current = true;
    if (draftSaveTimerRef.current) {
      window.clearTimeout(draftSaveTimerRef.current);
      draftSaveTimerRef.current = null;
    }

    try {
      await saveMutation.mutateAsync({
        projectId: projectId || null,
        projectCode: typedProjectCode || null,
        type: romaneioType,
        romaneioDate,
        driverName,
        vehiclePlate,
        cargoWeight: cargoWeight ? Number(cargoWeight) : null,
        cargoWeightUnit,
        checklists: checklistPayload,
        checklistSignatureImage: checklistSignatureImage || null,
        items: selectedItemsPayload()
      });
      if (!isEditing) {
        const draftIdsToRemove = matchingDraftIds();
        if (draftId && !draftIdsToRemove.includes(draftId)) draftIdsToRemove.push(draftId);
        await Promise.all(draftIdsToRemove.map(id => removeRomaneioDraft(id).catch(() => undefined)));
        queryClient.invalidateQueries({ queryKey: ['romaneio-drafts'] });
      }
      queryClient.invalidateQueries({ queryKey: ['romaneios'] });
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      queryClient.invalidateQueries({ queryKey: ['bootstrap'] });
      if (isEditing) queryClient.invalidateQueries({ queryKey: ['romaneio', editId] });
      setDraftId(null);
      lastAutoSaveSignatureRef.current = '';
      showToast(isEditing ? 'Romaneio atualizado.' : 'Romaneio criado.');
      navigate('/romaneio');
    } catch (error) {
      isSubmittingRef.current = false;
      const message = error instanceof Error
        ? error.message
        : (isEditing ? 'Não foi possível atualizar o romaneio.' : 'Não foi possível criar o romaneio.');
      showToast(message);
    }
  }

  const activeChecklistInfo = activeChecklistItem ? checklistInfoForItem(activeChecklistItem) : null;
  const selectedChecklistPayload = checklistsPayload();
  const existingChecklistSignatureImage = isEditing ? editQuery.data?.checklistSignatureImage || '' : '';
  const reviewChecklistSignatureImage = checklistSignatureImage || existingChecklistSignatureImage;
  const needsChecklistSignature = selectedChecklistPayload.length > 0 && checklistMapQuery.data?.hasSavedSignature === false;
  const formTitle = isEditing ? `Editar romaneio de ${romaneioTypeLabel(romaneioType).toLowerCase()}` : `Novo romaneio de ${romaneioTypeLabel(romaneioType).toLowerCase()}`;
  const formHref = `/romaneio/novo${searchParams.toString() ? `?${searchParams.toString()}` : ''}`;
  const subNavigation = [
    { id: 'form', label: isEditing ? 'Editar romaneio' : 'Criar romaneio', shortLabel: isEditing ? 'Editar' : 'Criar', href: formHref, active: true },
    { id: 'romaneios', label: 'Romaneios', href: '/romaneio', active: false },
    { id: 'equipamentos', label: 'Equipamentos', href: '/romaneio?tab=equipamentos', active: false },
    ...(user?.moduleRoles?.includes('romaneio:manager') ? [{ id: 'notificacoes', label: 'E-mails', href: '/romaneio?tab=notificacoes', active: false }] : [])
  ];

  return (
    <OperationalModuleAppShell moduleId="romaneio" title="Romaneio" sectionLabel={formTitle} subNavigation={subNavigation}>
      <main className="fv-ds romaneio-page-v2 romaneio-form-page-v2">
        <PageHeader title={formTitle} description={romaneioType === 'INBOUND' ? 'Retorno de equipamentos e consumíveis.' : 'Saída de equipamentos e materiais.'} actions={
          <Button variant="secondary" size="sm" onClick={() => navigate('/romaneio')}>Voltar</Button>
        } />
      {isEditing && editQuery.isLoading ? <BrandLoading label="Carregando romaneio para edição" /> : null}
      <form className="romaneio-form-v2" onSubmit={submit} aria-busy={isEditing && editQuery.isLoading} inert={isEditing && editQuery.isLoading || undefined}>
        <section className="page-card romaneio-panel">
          <div className="admin-toolbar">
            <div>
              <div className="sec">Cabeçalho</div>
              {!isEditing && draftId && <div className="rel-meta">Rascunho salvo na nuvem</div>}
            </div>
          </div>
          <div className="admin-form-grid manager-header-grid">
            <label className="field-group" data-romaneio-project-type>
              <span>Tipo</span>
              <select value={romaneioType} onChange={event => handleRomaneioTypeChange(event.target.value as RomaneioType)}>
                <option value="OUTBOUND">Saída</option>
                <option value="INBOUND">Entrada</option>
              </select>
            </label>
            <div className="field-group-wide" data-romaneio-project-select>
              <SearchCombobox
                id="romaneio-project-select"
                label="Projeto"
                value={projectSelectValue}
                variant="select"
                portal
                placeholder="Pesquisar projeto"
                options={[
                  { value: '', label: 'Selecione' },
                  ...projectOptions.map(project => ({ value: project.id, label: projectLabel(project) })),
                  ...(romaneioType === 'INBOUND' ? [{ value: MANUAL_PROJECT_OPTION, label: 'Não encontrei a missão na lista' }] : [])
                ]}
                onChange={value => {
                  if (value === MANUAL_PROJECT_OPTION) {
                    setProjectId('');
                    setManualProjectMode(true);
                    if (romaneioType === 'INBOUND') clearSelectedItemsForContextChange();
                    return;
                  }
                  setProjectId(value);
                  setManualProjectMode(false);
                  setManualProjectCode('');
                  if (romaneioType === 'INBOUND') clearSelectedItemsForContextChange();
                }}
              />
              <small className="form-hint">
                {romaneioType === 'OUTBOUND'
                  ? 'Obras ativas ficam disponíveis para saída, mesmo antes da mobilização.'
                  : 'Todas as obras acessíveis ficam disponíveis para entrada.'}
              </small>
            </div>
            {manualProjectMode ? (
              <label className="field-group">
                <span>Código da missão</span>
                <input
                  value={manualProjectCode}
                  onChange={event => {
                    const nextCode = numericProjectCode(event.target.value);
                    setManualProjectCode(nextCode);
                    if (nextCode) setProjectId('');
                    if (romaneioType === 'INBOUND') clearSelectedItemsForContextChange();
                  }}
                  inputMode="numeric"
                  pattern="[0-9]*"
                  placeholder="Digite apenas números"
                />
                {romaneioType === 'OUTBOUND' && (
                  <small className="form-hint">
                    Ao enviar, a missão será criada como cadastro pendente para revisão do gestor.
                  </small>
                )}
              </label>
            ) : null}
            <label className="field-group">
              <span>Data</span>
              <input type="date" value={romaneioDate} onChange={event => setRomaneioDate(event.target.value)} required />
            </label>
            <label className="field-group">
              <span>Motorista</span>
              <input value={driverName} onChange={event => setDriverName(event.target.value)} required />
            </label>
            <label className="field-group">
              <span>Placa do veículo</span>
              <input value={vehiclePlate} onChange={event => setVehiclePlate(event.target.value.toUpperCase())} required />
            </label>
            <div className="romaneio-cargo-weight-field">
              <label className="field-group">
                <span>Peso da carga</span>
                <input type="number" min="0" step="1" value={cargoWeight} onChange={event => setCargoWeight(event.target.value)} />
              </label>
              <label className="field-group romaneio-cargo-unit-field">
                <span>Unidade</span>
                <select value={cargoWeightUnit} onChange={event => setCargoWeightUnit(event.target.value as 'kg' | 'ton')}>
                  <option value="kg">kg</option>
                  <option value="ton">ton</option>
                </select>
              </label>
            </div>
          </div>
        </section>

        <section className="page-card romaneio-panel">
          <div className="admin-section-head">
            <div>
              <div className="sec">{romaneioType === 'INBOUND' ? 'Itens retornando' : 'Itens selecionados'}</div>
              <div className="rel-meta">{selectedItems.length} item(ns)</div>
            </div>
            {romaneioType === 'INBOUND' ? (
              <button className="secondary-button" type="button" onClick={() => setExtraItemModalOpen(true)}>
                Adicionar item extra
              </button>
            ) : null}
          </div>
          {!selectedItems.length && (
            <div className="rel-meta">
              {romaneioType === 'INBOUND'
                ? (returnItemsQuery.isLoading ? 'Carregando itens da saída...' : 'Nenhum item de saída disponível para retorno.')
                : 'Nenhum item adicionado.'}
            </div>
          )}
          <div className="romaneio-selected-list">
            {selectedItems.map(item => {
              const checklistInfo = checklistInfoForItem(item);
              const statusMap = checklistInfo ? statusesForItem(item) : {};
              const conformeCount = checklistInfo ? checklistInfo.items.filter(text => statusMap[text] === 'CONFORME').length : 0;
              const naoConformeCount = checklistInfo ? checklistInfo.items.filter(text => statusMap[text] === 'NAO_CONFORME').length : 0;
              const quantityEditable = romaneioType === 'INBOUND'
                || romaneioSelectedItemHasEditableQuantity(item, item.catalogItemId ? catalogById.get(item.catalogItemId) : null);
              return (
                <div className="romaneio-selected-row" key={item.key}>
                  <div>
                    <strong>{[item.itemCode, item.itemName].filter(Boolean).join(' - ')}</strong>
                    <div className="rel-meta">
                      {item.categoryName} · {item.quantity} {item.unitLabel}
                      {romaneioType === 'INBOUND' && !item.isExtra && item.returnMaxQuantity != null ? ` de ${item.returnMaxQuantity} ${item.unitLabel}` : ''}
                    </div>
                    {item.isExtra ? <span className="romaneio-extra-badge">Item extra</span> : null}
                    {checklistInfo && (
                      <button className="mini-btn alt romaneio-checklist-chip" type="button" onClick={() => setActiveChecklistItem(item)}>
                        Checklist {conformeCount}/{checklistInfo.items.length}{naoConformeCount ? ` · ${naoConformeCount} não conf.` : ''}
                      </button>
                    )}
                  </div>
                  <div className="romaneio-selected-actions">
                    {quantityEditable && (
                      <>
                        <RomaneioQuantityInput
                          value={item.quantity}
                          max={romaneioType === 'INBOUND' && !item.isExtra ? item.returnMaxQuantity : undefined}
                          variableQuantity={romaneioUsesVariableQuantity(item.measureType)}
                          ariaLabel={`Quantidade de ${item.itemCode || item.itemName} (${item.unitLabel})`}
                          onChange={quantityText => updateSelectedItemQuantity(item.key, quantityText)}
                        />
                        <span className="rel-meta">{item.unitLabel}</span>
                      </>
                    )}
                    <RemoveIconButton label={`Remover item ${item.itemCode || item.itemName}`} onClick={() => removeSelectedItem(item.key)} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {romaneioType === 'OUTBOUND' && <section className="page-card romaneio-panel">
          <div className="admin-toolbar">
            <div className="sec">Materiais disponíveis</div>
            <button
              className="secondary-button romaneio-scan-button"
              type="button"
              data-romaneio-qr-scanner-trigger
              disabled={catalogQuery.isLoading}
              onClick={() => setQrScannerOpen(true)}
            >
              Escanear QR code
            </button>
          </div>
          <label className="field-group">
            <span>Pesquisar item</span>
            <SearchBar value={catalogSearch} onChange={setCatalogSearch} placeholder="Código, item ou categoria" />
          </label>
        </section>}

        {romaneioType === 'OUTBOUND' && catalogQuery.isLoading && <section className="page-card romaneio-panel"><BrandLoading label="Carregando catálogo" /></section>}
        {romaneioType === 'OUTBOUND' && !catalogQuery.isLoading && !groupedCatalog.length && (
          <section className="page-card romaneio-panel">Nenhum item encontrado.</section>
        )}
        {romaneioType === 'OUTBOUND' && !!groupedCatalog.length && (
          <section className="page-card romaneio-panel">
            <div className="romaneio-accordion-list">
              {groupedCatalog.map(([category, items]) => {
                const expanded = expandedCategories.has(category);
                return (
                  <div className="romaneio-accordion" key={category}>
                    <button
                      className="romaneio-accordion-head"
                      type="button"
                      aria-expanded={expanded}
                      onClick={() => toggleCategory(category)}
                    >
                      <span className="romaneio-accordion-title">{category}</span>
                      <span className="romaneio-accordion-count">{items.length}</span>
                      <span className="romaneio-accordion-icon" aria-hidden="true">{expanded ? '-' : '+'}</span>
                    </button>
                    {expanded && (
                      <div className="romaneio-catalog-list">
                        {items.map(item => {
                          const variableQuantity = romaneioUsesVariableQuantity(item.measureType);
                          const disabled = !variableQuantity && item.isSerialized && selectedItems.some(selected => selected.catalogItemId === item.id);
                          const showQuantityInput = variableQuantity || !item.isSerialized;
                          return (
                            <div className="romaneio-catalog-row" key={item.id}>
                              <div>
                                <strong>{itemLabel(item)}</strong>
                                <div className="rel-meta">{catalogItemTypeLabel(item)} · {romaneioMeasureLabel(item.measureType)}</div>
                              </div>
                              <div className="romaneio-add-control">
                                {showQuantityInput && (
                                  <input
                                    type="number"
                                    min="0"
                                    step={variableQuantity ? '0.1' : '1'}
                                    value={quantities[item.id] || ''}
                                    onChange={event => setQuantities(current => ({ ...current, [item.id]: event.target.value }))}
                                    placeholder={item.defaultUnitLabel || defaultRomaneioUnit(item.measureType)}
                                  />
                                )}
                                {showQuantityInput ? (
                                  <span className="rel-meta">{item.defaultUnitLabel || defaultRomaneioUnit(item.measureType)}</span>
                                ) : null}
                                <button className="mini-btn" type="button" disabled={disabled} onClick={() => addCatalogItem(item)}>
                                  {disabled ? 'Adicionado' : 'Adicionar'}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {romaneioType === 'OUTBOUND' && <section className="page-card romaneio-panel">
          <div className="sec">Item não listado</div>
          <div className="admin-form-grid manager-header-grid">
            <label className="field-group field-group-wide">
              <span>Item</span>
              <input value={custom.itemName} onChange={event => setCustom({ ...custom, itemName: event.target.value })} />
            </label>
            <label className="field-group">
              <span>Categoria</span>
              <input value={custom.categoryName} onChange={event => setCustom({ ...custom, categoryName: event.target.value })} />
            </label>
            <label className="field-group">
              <span>Unidade variável</span>
              <select value={custom.measureType} onChange={event => {
                const measureType = event.target.value as RomaneioMeasureType;
                setCustom({ ...custom, measureType, unitLabel: defaultRomaneioUnit(measureType) });
              }}>
                <option value="UNIT">Unidade</option>
                <option value="LENGTH">Comprimento</option>
                <option value="WEIGHT">Peso</option>
              </select>
            </label>
            <label className="field-group">
              <span>Quantidade</span>
              <input type="number" min="0" step="1" value={custom.quantity} onChange={event => setCustom({ ...custom, quantity: event.target.value })} />
            </label>
            <label className="field-group">
              <span>Unidade</span>
              <input value={custom.unitLabel} onChange={event => setCustom({ ...custom, unitLabel: event.target.value })} />
            </label>
            <div className="admin-form-actions field-group-wide">
              <button className="secondary-button" type="button" onClick={addCustomItem}>Adicionar item livre</button>
            </div>
          </div>
        </section>}

        <section className="bottom-bar-react">
          <button className="primary-button" type="submit" disabled={saveMutation.isPending || (isEditing && editQuery.isLoading)}>
            {isEditing ? 'Salvar alterações' : `Enviar ${romaneioTypeLabel(romaneioType).toLowerCase()}`}
          </button>
        </section>
      </form>
      </main>
      <RomaneioQrNovelty
        user={user}
        enabled={romaneioType === 'OUTBOUND' && !catalogQuery.isLoading}
        variant="form"
      />
      <RomaneioProjectAvailabilityNovelty user={user} enabled={!projectsQuery.isLoading} />
      <RomaneioQrScannerModal
        open={qrScannerOpen}
        onClose={() => setQrScannerOpen(false)}
        onDetectedQr={handleScannedCatalogItem}
      />
      <Modal
        open={Boolean(qrQuantityItem)}
        onClose={() => { setQrQuantityItem(null); setQrQuantity(''); }}
        appearance="design-system"
        title="Informar quantidade"
        size="sm"
        ariaDescribedBy="romaneio-qr-quantity-description"
        panelClassName="romaneio-dialog romaneio-qr-quantity-modal"
      >
        <form onSubmit={confirmScannedItemQuantity}>
          <p className="placeholder-copy" id="romaneio-qr-quantity-description">
            {[qrQuantityItem?.code, qrQuantityItem?.name].filter(Boolean).join(' - ')}
          </p>
          <label className="field-group">
            <span>Quantidade ({qrQuantityItem?.defaultUnitLabel || (qrQuantityItem ? defaultRomaneioUnit(qrQuantityItem.measureType) : 'unidade')})</span>
            <input
              autoFocus
              type="number"
              min="0"
              step={qrQuantityItem && romaneioUsesVariableQuantity(qrQuantityItem.measureType) ? '0.1' : '1'}
              value={qrQuantity}
              onChange={event => setQrQuantity(event.target.value)}
              required
            />
          </label>
          <div className="admin-form-actions">
            <button className="secondary-button" type="button" onClick={() => { setQrQuantityItem(null); setQrQuantity(''); }}>
              Cancelar
            </button>
            <button className="primary-button" type="submit">Adicionar ao romaneio</button>
          </div>
        </form>
      </Modal>
      <Modal
        open={extraItemModalOpen}
        onClose={() => setExtraItemModalOpen(false)}
        appearance="design-system"
        title="Adicionar item extra"
        size="lg"
        fullscreenOnMobile={false}
        backdropClassName="romaneio-extra-backdrop"
        panelClassName="romaneio-dialog romaneio-extra-dialog"
      >
        <div className="romaneio-extra-filters">
          <label className="field-group">
            <span>Pesquisar item</span>
            <SearchBar value={catalogSearch} onChange={setCatalogSearch} placeholder="Código ou item" />
          </label>
        </div>
        {catalogQuery.isLoading ? (
          <div className="placeholder-copy"><BrandLoading label="Carregando catálogo" /></div>
        ) : !extraVisibleCategories.length ? (
          <div className="placeholder-copy">Nenhum item encontrado.</div>
        ) : (
          <div className="romaneio-extra-browser">
            <div className="romaneio-extra-sidebar" aria-label="Categorias de itens extras">
              {extraVisibleCategories.map(({ category, count }) => (
                <button
                  type="button"
                  key={category}
                  className={`romaneio-extra-category-btn${category === selectedExtraCategory ? ' active' : ''}`}
                  onClick={() => setExtraCategoryFilter(category)}
                >
                  <span>{category}</span>
                  <strong>{count}</strong>
                </button>
              ))}
            </div>
            <div className="romaneio-extra-mobile-category">
              <SearchCombobox
                label="Categoria"
                value={selectedExtraCategory}
                onChange={setExtraCategoryFilter}
                variant="select"
                portal
                placeholder="Pesquisar categoria"
                options={extraVisibleCategories.map(({ category, count }) => ({ value: category, label: `${category} (${count})` }))}
              />
            </div>
            <div className="romaneio-extra-list">
              <div className="romaneio-extra-category">
                <div className="romaneio-extra-category-title">
                  <span>{selectedExtraCategory}</span>
                  <span>{extraCategoryItems.length}</span>
                </div>
                <div className="romaneio-extra-items">
                  {extraCategoryItems.map(item => {
                    const variableQuantity = romaneioUsesVariableQuantity(item.measureType);
                    const showQuantityInput = variableQuantity || !item.isSerialized;
                    const quantityKey = extraQuantityKey(item.id);
                    return (
                      <div className="romaneio-catalog-row" key={item.id}>
                        <div>
                          <strong>{itemLabel(item)}</strong>
                          <div className="rel-meta">{catalogItemTypeLabel(item)} · {romaneioMeasureLabel(item.measureType)}</div>
                        </div>
                        <div className="romaneio-add-control">
                          {showQuantityInput ? (
                            <input
                              type="number"
                              min="0"
                              step={variableQuantity ? '0.1' : '1'}
                              value={quantities[quantityKey] || ''}
                              onChange={event => setQuantities(current => ({ ...current, [quantityKey]: event.target.value }))}
                              placeholder={item.defaultUnitLabel || defaultRomaneioUnit(item.measureType)}
                            />
                          ) : null}
                          {showQuantityInput ? (
                            <span className="rel-meta">{item.defaultUnitLabel || defaultRomaneioUnit(item.measureType)}</span>
                          ) : null}
                          <button className="mini-btn" type="button" onClick={() => addExtraCatalogItem(item)}>
                            Adicionar
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}
        <div className="admin-form-actions">
          <button className="secondary-button" type="button" onClick={() => setExtraItemModalOpen(false)}>Fechar</button>
        </div>
      </Modal>
      <Modal
        open={reviewOpen}
        onClose={() => setReviewOpen(false)}
        appearance="design-system"
        title={`Revisar romaneio de ${romaneioTypeLabel(romaneioType).toLowerCase()}`}
        size="lg"
        ariaDescribedBy="romaneio-review-description"
        panelClassName="romaneio-dialog"
      >
        <p className="placeholder-copy" id="romaneio-review-description">
          Confira os itens adicionados antes de confirmar o envio.
        </p>
        <div className="det-section">
          <div className="det-row">
            <span className="det-label">Projeto</span>
            <span className="det-val">{projectReferenceLabel}</span>
          </div>
          <div className="det-row"><span className="det-label">Tipo</span><span className="det-val">{romaneioTypeLabel(romaneioType)}</span></div>
          <div className="det-row"><span className="det-label">Data</span><span className="det-val">{romaneioDate}</span></div>
          <div className="det-row"><span className="det-label">Motorista</span><span className="det-val">{driverName || '-'}</span></div>
          <div className="det-row"><span className="det-label">Placa</span><span className="det-val">{vehiclePlate || '-'}</span></div>
          <div className="det-row"><span className="det-label">Peso da carga</span><span className="det-val">{cargoWeight ? `${cargoWeight} ${cargoWeightUnit}` : '-'}</span></div>
        </div>
        <div className="romaneio-review-list" aria-label="Itens adicionados ao romaneio">
          {selectedItems.filter(item => Number(item.quantity) > 0).map(item => (
            <div className="romaneio-review-row" key={item.key}>
              <div>
                <strong>{[item.itemCode, item.itemName].filter(Boolean).join(' - ')}</strong>
                <div className="rel-meta">{item.categoryName}{item.isExtra ? ' · item extra' : ''}</div>
              </div>
              <span>{item.quantity} {item.unitLabel}</span>
            </div>
          ))}
        </div>
        {needsChecklistSignature && (
          <div className="romaneio-signature-summary">
            <div>
              <strong>Assinatura do responsável</strong>
              <div className="rel-meta">{reviewChecklistSignatureImage ? 'Assinatura adicionada ao checklist.' : 'Checklist sem assinatura cadastrada.'}</div>
            </div>
            {reviewChecklistSignatureImage ? <img src={reviewChecklistSignatureImage} alt="Assinatura do responsável" /> : null}
            <button className="secondary-button" type="button" onClick={() => setChecklistSignatureOpen(true)}>
              {reviewChecklistSignatureImage ? 'Alterar assinatura' : 'Adicionar assinatura'}
            </button>
          </div>
        )}
        <div className="admin-form-actions">
          <button className="secondary-button" type="button" onClick={() => setReviewOpen(false)}>
            Cancelar
          </button>
          <button className="primary-button" type="button" disabled={saveMutation.isPending} onClick={() => void confirmSubmit()}>
            {isEditing ? 'Confirmar alterações' : `Confirmar ${romaneioTypeLabel(romaneioType).toLowerCase()}`}
          </button>
        </div>
      </Modal>
      {activeChecklistItem && activeChecklistInfo && (
        <RomaneioChecklistModal
          open={Boolean(activeChecklistItem)}
          title={[
            activeChecklistInfo.categoryName,
            activeChecklistInfo.displayNameOrTag || activeChecklistInfo.equipmentCode,
            activeChecklistInfo.equipmentName
          ].filter(Boolean).join(' - ')}
          items={activeChecklistInfo.items}
          statuses={statusesForItem(activeChecklistItem)}
          onClose={() => setActiveChecklistItem(null)}
          onSave={statuses => saveChecklist(activeChecklistItem, statuses)}
        />
      )}
      <SignatureDialog
        open={checklistSignatureOpen}
        appearance="design-system"
        title="Assinatura do responsável"
        initialSignerName={user?.name || ''}
        allowCachedSignerName={false}
        onCancel={() => setChecklistSignatureOpen(false)}
        onConfirm={payload => {
          setChecklistSignatureImage(payload.signatureImageDataUrl);
          setChecklistSignatureOpen(false);
        }}
      />
    </OperationalModuleAppShell>
  );
}
