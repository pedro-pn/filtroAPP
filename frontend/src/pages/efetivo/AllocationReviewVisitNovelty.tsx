import { useEffect } from 'react';
import { driver, type DriveStep } from '../../utils/driverTour';

import { markAllocationReviewVisitNoveltySeen, shouldShowAllocationReviewVisitNovelty } from '../../utils/allocationReviewVisitNovelty';
import { releaseEfetivoGuide, reserveEfetivoGuide } from '../../utils/efetivoGuideCoordinator';

// Novidade + tutorial guiado da Visita técnica na Conferência de alocação, só no primeiro acesso
// dentro da janela de 10 dias e só para quem tem acesso à seção.
export function AllocationReviewVisitNovelty({ userId, enabled }: { userId: string; enabled: boolean }) {
  useEffect(() => {
    if (!enabled || !shouldShowAllocationReviewVisitNovelty(userId)) return;
    let cancelled = false;
    let timer: number | undefined;
    let guide: ReturnType<typeof driver> | null = null;
    const start = (attempt = 0) => {
      if (cancelled || !shouldShowAllocationReviewVisitNovelty(userId)) return;
      if (!document.querySelector('[data-allocation-review]') || !reserveEfetivoGuide()) {
        if (attempt < 20) timer = window.setTimeout(() => start(attempt + 1), 400);
        return;
      }
      markAllocationReviewVisitNoveltySeen(userId);
      const allSteps: DriveStep[] = [
        { popover: { title: '✨ Visita técnica na conferência', description: 'Agora dá para registrar o dia de quem visitou um lugar que ainda não tem missão. Abra o dia, escolha “Visita técnica” e digite o cliente e a cidade.' } },
        { element: '[data-allocation-review-cell]', popover: { title: 'Abra o dia', description: 'A opção “Visita técnica (ainda sem missão)” fica no fim da lista. Use o mesmo nome para todos os que foram à mesma visita.', side: 'right', align: 'start' } },
        { popover: { title: 'O vínculo com a missão', description: 'Quando a missão for cadastrada, o app vincula a visita sozinho se só uma combinar com o nome. Na dúvida, ele sugere e você decide. Acompanhe e desfaça em “Visitas técnicas”, acima da grade. Vinculada, a visita conta no custo da missão.' } }
      ];
      // Passos cujo controle não está na tela (ex.: semana fechada) são pulados.
      const steps = allSteps.filter(step => typeof step.element !== 'string' || Boolean(document.querySelector(step.element)));
      guide = driver({
        popoverClass: 'efetivo-guide-popover',
        showProgress: true,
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
    timer = window.setTimeout(() => start(), 700);
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
      guide?.destroy();
    };
  }, [enabled, userId]);
  return null;
}
