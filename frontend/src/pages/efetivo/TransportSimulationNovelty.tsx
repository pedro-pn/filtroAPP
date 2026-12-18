import { useEffect, useRef } from 'react';
import { driver } from '../../utils/driverTour';

import { releaseEfetivoGuide, reserveEfetivoGuide } from '../../utils/efetivoGuideCoordinator';
import type { EfetivoPlanningSection } from '../../utils/planningNavigation';
import { markTransportSimulationNoveltySeen, shouldShowTransportSimulationNovelty } from '../../utils/transportSimulationNovelty';

// Novidade + tutorial do simulador de transporte (feature 044): primeiro acesso dentro da janela de 10 dias, para quem
// tem acesso à seção. Outro guia aberto tem prioridade; este tenta de novo depois.
export function TransportSimulationNovelty({ userId, goToSection }: {
  userId: string;
  goToSection: (section: EfetivoPlanningSection) => void;
}) {
  // A função muda a cada troca de URL; a referência evita reiniciar o guia quando ele mesmo abre a seção.
  const openSectionRef = useRef(goToSection);
  useEffect(() => { openSectionRef.current = goToSection; }, [goToSection]);
  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    let guide: ReturnType<typeof driver> | null = null;
    const openSection = (attempt = 0) => {
      if (cancelled) return;
      if (document.querySelector('[data-transport-trip]')) return void guide?.moveNext();
      if (attempt < 20) timer = window.setTimeout(() => openSection(attempt + 1), 250);
      else guide?.destroy();
    };
    const start = (attempt = 0) => {
      if (cancelled || !shouldShowTransportSimulationNovelty(userId)) return;
      if (!document.querySelector('[data-efetivo-content]') || !reserveEfetivoGuide()) {
        if (attempt < 20) timer = window.setTimeout(() => start(attempt + 1), 1500);
        return;
      }
      markTransportSimulationNoveltySeen(userId);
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
        steps: [
          { popover: { title: '✨ Simulador de transporte', description: 'Compare ônibus e avião para mobilizar a equipe. Para cada colaborador, o cálculo soma a passagem e o custo das horas em viagem: a passagem mais barata nem sempre é a viagem mais barata.', nextBtnText: 'Conhecer', onNextClick: () => { openSectionRef.current('transporte'); openSection(); } } },
          { element: '[data-transport-trip]', popover: { title: 'Origem, destino e data', description: 'Escolha os endereços na lista de sugestões e busque as passagens.', side: 'bottom', align: 'start' } },
          { element: '[data-transport-team]', popover: { title: 'Equipe', description: 'Marque quem vai viajar. O custo das horas é o do cargo em viagem, na data informada.', side: 'top', align: 'start' } },
          { element: '[data-transport-modes]', popover: { title: 'Ônibus e avião', description: 'Todas as opções encontradas entram na conta, e cada colaborador fica com a mais barata para ele. Selecione uma opção para ajustar os valores à mão. Confira o preço na fonte antes de comprar.', side: 'top', align: 'start' } }
        ]
      });
      guide.drive();
    };
    timer = window.setTimeout(() => start(), 1200);
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
      guide?.destroy();
    };
  }, [userId]);
  return null;
}
