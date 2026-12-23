import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { selectInitialFinal, type ParticleSelection } from '../../../shared/modules/particle-count.js';
import { lookupParticleCountPhotos, readParticleCountPhoto, type ParticleCountReading } from '../api/particleCounts';
import type { UploadedFile } from '../api/uploads';

// Leitura automática das fotos do laudo da contagem de partículas (feature 045): consulta o que já foi lido e lê,
// uma vez, as fotos novas. A conferência e a escolha de inicial/final são feitas aqui, sem IA.

export type ParticlePhotoStatus =
  | { kind: 'pending' }
  | { kind: 'reading' }
  | { kind: 'read'; confirmed: number; unconfirmed: number }
  | { kind: 'not-ticket' }
  | { kind: 'failed'; message: string };

const MAX_SIMULTANEAS = 3;

function isImage(file: UploadedFile) {
  if ((file.mimeType || '').startsWith('image/')) return true;
  return /\.(jpe?g|png|webp)(?:[?#].*)?$/i.test(file.fileName || file.url || '');
}

/** Caminhos das fotos (sem PDF e sem imagem ainda não enviada). */
export function particlePhotoPaths(files: UploadedFile[]) {
  return [...new Set(files.filter(isImage).map(file => String(file.url || '').trim()).filter(path => path && !path.startsWith('data:')))];
}

function errorMessage(error: unknown) {
  return error instanceof Error && error.message ? error.message : 'Não foi possível ler esta foto agora.';
}

export function useParticleCountReadings({ files, active, editable, reportDate = null, serviceStartDate = null, counterSerial = null }: {
  files: UploadedFile[];
  /** Modo automático com contagem "Sim": sem isso não consulta nem lê. */
  active: boolean;
  /** Formulário editável: só então lê fotos novas. */
  editable: boolean;
  reportDate?: string | null;
  serviceStartDate?: string | null;
  counterSerial?: string | null;
}) {
  const paths = useMemo(() => particlePhotoPaths(files), [files]);
  const pathsKey = paths.join('\n');
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [readings, setReadings] = useState<Record<string, ParticleCountReading>>({});
  const [checked, setChecked] = useState<Record<string, true>>({});
  const [running, setRunning] = useState<Record<string, true>>({});
  const [failures, setFailures] = useState<Record<string, string>>({});
  const lookedUp = useRef(new Set<string>());
  const attempted = useRef(new Set<string>());
  const queue = useRef<Array<{ path: string; redo: boolean }>>([]);
  const inFlight = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  // 1) Consulta, sem IA, as fotos ainda não consultadas.
  useEffect(() => {
    if (!active) return;
    const unknown = pathsKey ? pathsKey.split('\n').filter(path => !lookedUp.current.has(path)) : [];
    if (!unknown.length) return;
    unknown.forEach(path => lookedUp.current.add(path));
    lookupParticleCountPhotos(unknown)
      .then(({ leituras, habilitada }) => {
        if (!mounted.current) return;
        setEnabled(habilitada);
        if (leituras.length) setReadings(current => ({ ...current, ...Object.fromEntries(leituras.map(item => [item.storagePath, item])) }));
      })
      .catch(error => {
        if (!mounted.current) return;
        setFailures(current => ({ ...current, ...Object.fromEntries(unknown.map(path => [path, errorMessage(error)])) }));
      })
      .finally(() => {
        if (mounted.current) setChecked(current => ({ ...current, ...Object.fromEntries(unknown.map(path => [path, true as const])) }));
      });
  }, [active, pathsKey]);

  const pump = useCallback(() => {
    while (inFlight.current < MAX_SIMULTANEAS && queue.current.length) {
      const { path, redo } = queue.current.shift()!;
      inFlight.current += 1;
      setRunning(current => ({ ...current, [path]: true }));
      setFailures(current => {
        if (!(path in current)) return current;
        const next = { ...current };
        delete next[path];
        return next;
      });
      readParticleCountPhoto(path, redo)
        .then(reading => {
          if (mounted.current) setReadings(current => ({ ...current, [path]: reading }));
        })
        .catch(error => {
          if (mounted.current) setFailures(current => ({ ...current, [path]: errorMessage(error) }));
        })
        .finally(() => {
          inFlight.current -= 1;
          if (mounted.current) {
            setRunning(current => {
              const next = { ...current };
              delete next[path];
              return next;
            });
          }
          pump();
        });
    }
  }, []);

  // 2) Lê, uma vez, as fotos consultadas que ainda não têm leitura.
  useEffect(() => {
    if (!active || !editable || enabled !== true) return;
    const missing = paths.filter(path => checked[path] && !readings[path] && !failures[path] && !attempted.current.has(path));
    if (!missing.length) return;
    missing.forEach(path => {
      attempted.current.add(path);
      queue.current.push({ path, redo: false });
    });
    pump();
  }, [active, editable, enabled, paths, checked, readings, failures, pump]);

  const retry = useCallback((path: string) => {
    attempted.current.add(path);
    queue.current.push({ path, redo: Boolean(readings[path]) });
    pump();
  }, [readings, pump]);

  const statuses = useMemo(() => {
    const map = new Map<string, ParticlePhotoStatus>();
    for (const path of paths) {
      const reading = readings[path];
      if (running[path]) map.set(path, { kind: 'reading' });
      else if (failures[path]) map.set(path, { kind: 'failed', message: failures[path] });
      else if (reading?.estado === 'NAO_E_TICKET') map.set(path, { kind: 'not-ticket' });
      else if (reading) {
        const confirmed = reading.tickets.filter(ticket => ticket.checks?.confirmed).length;
        map.set(path, { kind: 'read', confirmed, unconfirmed: reading.tickets.length - confirmed });
      } else if (active && (!checked[path] || (editable && enabled === true))) map.set(path, { kind: 'pending' });
    }
    return map;
  }, [paths, readings, running, failures, active, enabled, checked, editable]);

  const selection: ParticleSelection = useMemo(() => selectInitialFinal(
    paths.flatMap(path => (readings[path]?.tickets || []).map(ticket => ({ storagePath: path, ticket }))),
    { reportDate, serviceStartDate, counterSerial }
  ), [paths, readings, reportDate, serviceStartDate, counterSerial]);

  // Tudo resolvido: cada foto lida, sem ticket ou com falha (ou não dá para ler e nada está em andamento).
  const settled = [...statuses.values()].every(status => status.kind !== 'pending' && status.kind !== 'reading')
    && paths.every(path => checked[path]);
  const reading = [...statuses.values()].filter(status => status.kind === 'reading' || status.kind === 'pending').length;

  return { enabled, statuses, selection, settled, reading, retry, editable };
}
