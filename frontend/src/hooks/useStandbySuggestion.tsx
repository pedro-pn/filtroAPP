import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { analyzeStandby, fetchStandbyAnalysisConfig } from '../api/standbyAnalysis';
import { StandbyDialog, type StandbyReviewResult } from '../components/reports/StandbyDialog';
import { StandbyBalloon, StandbyNotice, type StandbyOutcome } from '../components/reports/StandbyNotice';
import { useDebouncedValue } from './useDebouncedValue';
import { parseDurationToMinutes } from '../utils/reportOvertime';
import {
  reviewedStandbyFields,
  standbyAnalysisRequest,
  standbySuggestionWithoutTime,
  suggestStandby,
  suggestStandbyFromAnalysis,
  withoutStandbyFields,
  type StandbyAnalysisPause,
  type StandbyAnalysisRequest,
  type StandbyFields,
  type StandbyPause,
  type StandbyReportInput,
  type StandbySuggestion
} from '../utils/standbySuggestion';
import { standbyTotals } from '../utils/standbyTotals';

// A análise pela IA roda quando a anotação para de mudar por este tempo (e na hora de enviar/salvar).
const ANALYSIS_DELAY_MS = 2000;
// Ao enviar, não segura o relatório indefinidamente: passado este tempo, usa a identificação local.
const SUBMIT_TIMEOUT_MS = 20000;
const CONFIG_KEY = ['standby-analysis-config'] as const;
const analysisQueryKey = (requestKey: string) => ['standby-analysis', requestKey] as const;
const analysisQuery = (request: StandbyAnalysisRequest, requestKey: string) => ({
  queryKey: analysisQueryKey(requestKey),
  queryFn: ({ signal }: { signal: AbortSignal }) => analyzeStandby(request, signal),
  staleTime: Infinity,
  gcTime: 30 * 60 * 1000,
  retry: false
});

function withTimeout<T>(promise: Promise<T>, ms: number) {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(value => { window.clearTimeout(timer); resolve(value); }, error => { window.clearTimeout(timer); reject(error); });
  });
}

function registeredFields(input: StandbyFields): StandbyFields {
  const { standby, standbyDuration, standbyMotivo, internalStandby, internalStandbyDuration, internalStandbyMotivo, standbySuggestionReview } = input;
  return { standby, standbyDuration, standbyMotivo, internalStandby, internalStandbyDuration, internalStandbyMotivo, standbySuggestionReview: standbySuggestionReview ?? null };
}

function registeredMinutes({ standby, standbyDuration, internalStandby, internalStandbyDuration }: StandbyFields) {
  return (standby ? parseDurationToMinutes(standbyDuration) : 0) + (internalStandby ? parseDurationToMinutes(internalStandbyDuration) : 0);
}

/**
 * Sugestão de standby a partir das anotações. Com a OpenAI configurada no servidor, as pausas são identificadas
 * pelo GPT; sem ela (ou se a chamada falhar), pela leitura local por palavras-chave.
 *
 * `notice` vai logo abaixo de Atividades do dia. `overlays` (diálogo e balão) pode ficar em qualquer lugar da tela: o
 * balão só aparece enquanto o aviso estiver fora dela.
 */
export function useStandbySuggestion({ input, scope, enabled, disabled = false, reviewer, submitLabel, onApply }: {
  input: StandbyReportInput;
  scope: string;
  enabled: boolean;
  disabled?: boolean;
  reviewer: boolean;
  /** Verbo do botão que espera a resposta ("Confirmar e salvar"). */
  submitLabel: string;
  onApply: (fields: StandbyFields) => void;
}) {
  const queryClient = useQueryClient();
  const config = useQuery({ queryKey: CONFIG_KEY, queryFn: fetchStandbyAnalysisConfig, enabled, staleTime: 10 * 60 * 1000, retry: false });
  const aiAvailable = Boolean(config.data?.disponivel);
  const request = enabled ? standbyAnalysisRequest(input) : null;
  const requestKey = request ? JSON.stringify(request) : '';
  const settledKey = useDebouncedValue(requestKey, ANALYSIS_DELAY_MS);
  const analysis = useQuery({
    ...analysisQuery(request as StandbyAnalysisRequest, requestKey),
    enabled: enabled && aiAvailable && request !== null && settledKey === requestKey
  });

  // Enquanto a IA analisa o texto atual, nada é sugerido (evita mostrar a análise do texto anterior).
  const suggestion: StandbySuggestion | null = !enabled || config.isPending ? null
    : !aiAvailable ? suggestStandby(input)
    : request === null ? suggestStandbyFromAnalysis(input, [])
    : analysis.data ? suggestStandbyFromAnalysis(input, analysis.data)
    : analysis.isError ? suggestStandby(input)
    : null;

  const key = suggestion ? `${scope}:${suggestion.key}` : '';
  const textKey = `${scope}:${requestKey}`;
  const [acknowledgedKey, setAcknowledgedKey] = useState('');
  const [open, setOpen] = useState<{ suggestion: StandbySuggestion; key: string; textKey: string; submitting: boolean } | null>(null);
  // Resposta dada nesta tela, para poder voltar atrás. Vale enquanto as anotações não mudarem.
  const [answer, setAnswer] = useState<{ textKey: string; suggestion: StandbySuggestion; registered: boolean; previous: StandbyFields } | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [noticeElement, setNoticeElement] = useState<HTMLElement | null>(null);
  const [offscreenKey, setOffscreenKey] = useState('');
  const [seenKey, setSeenKey] = useState('');
  const resolver = useRef<((result: StandbyReviewResult) => void) | null>(null);
  const visible = suggestion !== null && key !== acknowledgedKey;
  const answered = answer !== null && answer.textKey === textKey ? answer : null;
  // O tempo vem do relatório: se a pessoa mudar ou desmarcar o standby à mão, o aviso acompanha.
  const currentMinutes = registeredMinutes(input);
  const outcome: StandbyOutcome | null = !answered || answered.registered !== currentMinutes > 0 ? null
    : answered.registered ? { kind: 'registered', minutes: currentMinutes } : { kind: 'dismissed' };

  useEffect(() => {
    setOpen(null);
    return () => {
      resolver.current?.('cancel');
      resolver.current = null;
    };
  }, [scope]);

  // O diálogo aberto pelo aviso fecha se as anotações mudarem por fora (ex.: relatório recarregado).
  // No envio, a sugestão fica fixa até a decisão.
  useEffect(() => {
    if (open && !open.submitting && open.textKey !== textKey) setOpen(null);
  }, [open, textKey]);

  // O balão aparece só se o aviso nasceu fora da tela, e some de vez quando ele é visto.
  useEffect(() => {
    if (!visible || !noticeElement || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(([entry]) => (entry.isIntersecting ? setSeenKey(key) : setOffscreenKey(key)), { threshold: 0.4 });
    observer.observe(noticeElement);
    return () => observer.disconnect();
  }, [key, noticeElement, visible]);

  /** Registra a resposta. Objeto = campos do relatório; 'skip' = não mexe no standby. */
  function record(reviewed: StandbySuggestion, reviewedKey: string, result: StandbyFields | 'skip') {
    // "Manter como está" não é resposta nova: o standby do relatório já aparece em Condições especiais.
    const kept = result === 'skip' && (input.standby || input.internalStandby);
    setAcknowledgedKey(reviewedKey);
    setAnswer(reviewed.clears || kept ? null : { textKey, suggestion: reviewed, previous: registeredFields(input),
      registered: typeof result === 'object' && registeredMinutes(result) > 0 });
    if (typeof result === 'object') onApply(result);
  }

  function resolve(result: StandbyReviewResult) {
    const pending = resolver.current;
    resolver.current = null;
    if (open && result !== 'cancel') record(open.suggestion, open.key, result);
    setOpen(null);
    pending?.(result);
  }

  function openDialog(target: StandbySuggestion) {
    setOpen({ suggestion: target, key: `${scope}:${target.key}`, textKey, submitting: false });
  }

  /** Horário informado no próprio aviso. Só abre o diálogo se ainda faltar saber da janta. */
  function applyTypedTime(target: StandbySuggestion, start: string, end: string) {
    const pauses: StandbyPause[] = [{ ...target.pauses[0], start, end, startSource: 'written', endSource: 'written' }];
    const totals = standbyTotals(input, pauses);
    if (totals.questions.length || totals.exceedsShift || !totals.totalMinutes) openDialog({ ...target, pauses });
    else record({ ...target, pauses }, key, reviewedStandbyFields(target, pauses, totals));
  }

  function dismiss(target: StandbySuggestion) {
    // O "não" do revisor fica gravado; o do colaborador só fecha a pergunta, e o revisor ainda vê o aviso.
    const registered = input.standby || input.internalStandby;
    record(target, key, reviewer && !registered ? withoutStandbyFields(target) : 'skip');
  }

  function reopen() {
    if (!answered) return;
    if (answered.registered) { openDialog(answered.suggestion); return; }
    onApply(answered.previous);
    setAnswer(null);
    setAcknowledgedKey('');
  }

  function showNotice() {
    setSeenKey(key);
    if (!noticeElement) { if (suggestion) openDialog(suggestion); return; }
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    noticeElement.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
  }

  /** Sugestão para as anotações exatamente como estão agora, esperando a IA quando ela estiver disponível. */
  async function settleSuggestion(): Promise<StandbySuggestion | null> {
    const available = await queryClient.fetchQuery({ queryKey: CONFIG_KEY, queryFn: fetchStandbyAnalysisConfig, staleTime: 10 * 60 * 1000, retry: false })
      .then(data => Boolean(data?.disponivel), () => false);
    if (!available) return suggestStandby(input);
    if (request === null) return suggestStandbyFromAnalysis(input, []);
    try {
      const pauses: StandbyAnalysisPause[] = await withTimeout(queryClient.fetchQuery(analysisQuery(request, requestKey)), SUBMIT_TIMEOUT_MS);
      return suggestStandbyFromAnalysis(input, pauses);
    } catch {
      return suggestStandby(input);
    }
  }

  async function reviewBeforeSubmit(): Promise<StandbyReviewResult> {
    if (!enabled) return 'skip';
    resolver.current?.('cancel');
    resolver.current = null;
    setAnalyzing(true);
    let current: StandbySuggestion | null;
    try {
      current = await settleSuggestion();
    } finally {
      setAnalyzing(false);
    }
    const currentKey = current ? `${scope}:${current.key}` : '';
    // Sem horário nem duração não há conta a conferir: o aviso já pediu o horário no formulário, e o envio segue.
    if (!current || currentKey === acknowledgedKey || standbySuggestionWithoutTime(current)) return 'skip';
    setOpen({ suggestion: current, key: currentKey, textKey, submitting: true });
    return new Promise(resolvePromise => { resolver.current = resolvePromise; });
  }

  const shown = visible && !analyzing ? suggestion : null;
  const totalMinutes = shown ? standbyTotals(input, shown.pauses).totalMinutes : 0;
  const balloon = shown !== null && !open && !disabled && seenKey !== key && (!noticeElement || offscreenKey === key);

  return {
    reviewBeforeSubmit,
    /** A revisão do envio está esperando a análise da IA (o botão de enviar mostra o carregamento). */
    analyzing,
    notice: enabled ? (
      <StandbyNotice
        suggestion={shown}
        totalMinutes={totalMinutes}
        existing={input}
        analyzing={analysis.isFetching}
        outcome={outcome}
        disabled={disabled}
        noticeRef={setNoticeElement}
        onOpen={() => shown && openDialog(shown)}
        onDismiss={() => shown && dismiss(shown)}
        onClear={() => shown && record(shown, key, withoutStandbyFields(shown))}
        onUseTime={(start, end) => shown && applyTypedTime(shown, start, end)}
        onReopen={reopen}
      />
    ) : null,
    overlays: (
      <>
        {balloon ? <StandbyBalloon suggestion={shown} totalMinutes={totalMinutes} onOpen={showNotice} onClose={() => setSeenKey(key)} /> : null}
        {open ? (
          <StandbyDialog
            key={`${open.key}:${open.submitting}`}
            suggestion={open.suggestion}
            input={input}
            submitLabel={open.submitting ? submitLabel : null}
            reviewer={reviewer}
            onResolve={resolve}
          />
        ) : null}
      </>
    )
  };
}
