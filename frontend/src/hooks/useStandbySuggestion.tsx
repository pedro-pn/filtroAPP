import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { analyzeStandby, fetchStandbyAnalysisConfig } from '../api/standbyAnalysis';
import { StandbySuggestionDialog, StandbySuggestionReview, type StandbyReviewResult } from '../components/reports/StandbySuggestionReview';
import { useToast } from '../components/ui/ToastContext';
import { useDebouncedValue } from './useDebouncedValue';
import {
  standbyAnalysisRequest,
  standbySuggestionWithoutTime,
  suggestStandby,
  suggestStandbyFromAnalysis,
  type StandbyAnalysisPause,
  type StandbyAnalysisRequest,
  type StandbyFields,
  type StandbyReportInput,
  type StandbySuggestion
} from '../utils/standbySuggestion';

// A análise pela IA roda quando a anotação para de mudar por este tempo (e na hora de enviar/salvar).
const ANALYSIS_DELAY_MS = 2000;
// Ao enviar, não segura o relatório indefinidamente: passado este tempo, usa a identificação local.
const SUBMIT_TIMEOUT_MS = 20000;
const WITHOUT_TIME_NOTICE = 'Possível pausa nas anotações, sem horário ou duração. O relatório segue sem standby; o revisor verá a sugestão.';
const WITHOUT_TIME_REVIEWER_NOTICE = 'Possível pausa nas anotações, sem horário ou duração. Se houve standby, informe o tempo em Condições especiais.';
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

/**
 * Sugestão de standby a partir das anotações. Com a OpenAI configurada no servidor, as pausas são identificadas
 * pelo GPT; sem ela (ou se a chamada falhar), pela identificação local por palavras-chave.
 */
export function useStandbySuggestion({ input, scope, enabled, disabled = false, reviewer, onApply }: {
  input: StandbyReportInput;
  scope: string;
  enabled: boolean;
  disabled?: boolean;
  reviewer: boolean;
  onApply: (fields: StandbyFields) => void;
}) {
  const queryClient = useQueryClient();
  const showToast = useToast();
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
  const [acknowledgedKey, setAcknowledgedKey] = useState('');
  const [open, setOpen] = useState<{ suggestion: StandbySuggestion; key: string; mode: 'inline' | 'submit' } | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const resolver = useRef<((result: StandbyReviewResult) => void) | null>(null);
  const visible = suggestion !== null && key !== acknowledgedKey;

  useEffect(() => {
    setOpen(null);
    return () => {
      resolver.current?.('cancel');
      resolver.current = null;
    };
  }, [scope]);

  // A revisão aberta pelo aviso fecha se a sugestão mudar por fora (ex.: relatório recarregado).
  // Na revisão do envio, a sugestão fica fixa até a decisão.
  useEffect(() => {
    if (open?.mode === 'inline' && open.key !== key) setOpen(null);
  }, [open, key]);

  function resolve(result: StandbyReviewResult) {
    const pending = resolver.current;
    const reviewedKey = open?.key;
    resolver.current = null;
    if (typeof result === 'object') onApply(result);
    if (result !== 'cancel' && reviewedKey) setAcknowledgedKey(reviewedKey);
    setOpen(null);
    pending?.(result);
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
    if (!current || currentKey === acknowledgedKey) return 'skip';
    // Sem horário nem duração não há conta a conferir: só avisa e segue o envio, sem preencher o standby.
    if (standbySuggestionWithoutTime(current)) {
      setAcknowledgedKey(currentKey);
      showToast(reviewer ? WITHOUT_TIME_REVIEWER_NOTICE : WITHOUT_TIME_NOTICE, 'info');
      return 'skip';
    }
    const reviewed = current;
    setOpen({ suggestion: reviewed, key: currentKey, mode: 'submit' });
    return new Promise(resolvePromise => { resolver.current = resolvePromise; });
  }

  return {
    reviewBeforeSubmit,
    /** A revisão do envio está esperando a análise da IA (o botão de enviar mostra o carregamento). */
    analyzing,
    review: (
      <>
        {visible && suggestion && !analyzing ? (
          <StandbySuggestionReview
            suggestion={suggestion}
            reviewer={reviewer}
            disabled={disabled}
            onOpen={() => setOpen({ suggestion, key, mode: 'inline' })}
            onDismiss={() => setAcknowledgedKey(key)}
          />
        ) : null}
        {open ? (
          <StandbySuggestionDialog
            key={open.key}
            suggestion={open.suggestion}
            existing={input}
            submitting={open.mode === 'submit'}
            onResolve={resolve}
          />
        ) : null}
      </>
    )
  };
}
