import { useEffect } from 'react';
import { driver, type DriveStep } from 'driver.js';
import 'driver.js/dist/driver.css';

import { markAllocationReviewLocationNoveltySeen, shouldShowAllocationReviewLocationNovelty } from '../../utils/allocationReviewLocationNovelty';
import { releaseEfetivoGuide, reserveEfetivoGuide } from '../../utils/efetivoGuideCoordinator';

// Tabela (desktop) e cards (celular) ficam os dois no DOM, e o CSS esconde um deles: o passo
// aponta para o primeiro elemento que está de fato na tela.
function firstVisible(selector: string) {
  return Array.from(document.querySelectorAll<HTMLElement>(selector)).find(element => element.getClientRects().length > 0) || null;
}

// Novidade + tutorial do GPS das batidas na Conferência de alocação (feature 043), só no primeiro
// acesso dentro da janela de 10 dias, para quem confere. Pode ser fechado a qualquer momento.
export function AllocationReviewLocationNovelty({ userId, enabled }: { userId: string; enabled: boolean }) {
  useEffect(() => {
    if (!enabled || !shouldShowAllocationReviewLocationNovelty(userId)) return;
    let cancelled = false;
    let timer: number | undefined;
    let guide: ReturnType<typeof driver> | null = null;
    const start = (attempt = 0) => {
      if (cancelled || !shouldShowAllocationReviewLocationNovelty(userId)) return;
      if (!document.querySelector('[data-allocation-review-summary]') || !reserveEfetivoGuide()) {
        if (attempt < 20) timer = window.setTimeout(() => start(attempt + 1), 400);
        return;
      }
      markAllocationReviewLocationNoveltySeen(userId);
      const allSteps: DriveStep[] = [
        { popover: { title: '✨ GPS das batidas na conferência', description: 'O Ponto Mais agora envia onde cada batida foi feita. O app compara esse ponto com o local da obra e mostra o resultado como uma 4ª fonte. É só informativo: não muda a sugestão do dia nem o custo.' } },
        { popover: { title: 'Fonte Localização', description: 'Ao abrir um dia, a fonte Localização mostra cada batida com o horário, a distância até o local da obra e o link "ver no mapa". Batida sem GPS ou imprecisa aparece como tal e não conta.' } },
        { element: '[data-allocation-review-cell]:has(.allocation-review-dot--location)', popover: { title: 'O 4º ponto', description: 'Depois de Ponto, RDO e Efetivo, o 4º ponto é o GPS: verde quando as batidas confirmam o local, laranja quando estão longe dele e cinza quando não há GPS ou não dá para concluir.', side: 'right', align: 'start' } },
        { element: '[data-allocation-review-gps-filter]', popover: { title: 'GPS diverge', description: 'Mostra só quem bateu ponto longe do local da obra alocada. O filtro fica no endereço, então continua aplicado ao recarregar a página.', side: 'bottom', align: 'start' } },
        { element: '[data-allocation-review-work-sites]', popover: { title: 'Locais das obras', description: 'Aqui você confere onde fica cada obra (vindo do orçamento no Precifica) e resolve as conciliações: quando as batidas se concentram em outro lugar, você decide qual local vale.', side: 'bottom', align: 'end' } }
      ];
      // Passos cujo controle não está na tela (ex.: semana sem GPS) são pulados.
      const steps = allSteps.flatMap(step => {
        if (typeof step.element !== 'string') return [step];
        const element = firstVisible(step.element);
        return element ? [{ ...step, element }] : [];
      });
      guide = driver({
        popoverClass: 'efetivo-guide-popover',
        showProgress: true,
        progressText: '{{current}} de {{total}}',
        nextBtnText: 'Próximo',
        prevBtnText: 'Voltar',
        doneBtnText: 'Entendi',
        allowClose: true,
        overlayOpacity: 0.6,
        onDestroyed: () => releaseEfetivoGuide(),
        steps
      });
      guide.drive();
    };
    timer = window.setTimeout(() => start(), 900);
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
      guide?.destroy();
    };
  }, [enabled, userId]);
  return null;
}
