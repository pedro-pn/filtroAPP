import { useContext, useEffect } from 'react';

import { AuthContext } from '../../auth/AuthContext';
import { driver, type DriveStep } from '../../utils/driverTour';
import { markRdoParticleCountNoveltySeen, shouldShowRdoParticleCountNovelty } from '../../utils/rdoParticleCountNovelty';

const PHOTOS = '[data-tour="particle-count-photos"]';
const RESULT = '[data-tour="particle-count-result"]';

// Novidade + tutorial da leitura automática das contagens (feature 045): primeira abertura de um serviço de flushing
// ou filtragem com contagem "Sim", dentro da janela de 10 dias. Outro guia aberto tem prioridade; este tenta depois.
export function RdoParticleCountNovelty({ enabled }: { enabled: boolean }) {
  const userId = useContext(AuthContext)?.user?.id || '';
  useEffect(() => {
    if (!enabled || !userId) return;
    let cancelled = false;
    let timer: number | undefined;
    let guide: ReturnType<typeof driver> | null = null;
    const start = (attempt = 0) => {
      if (cancelled || !shouldShowRdoParticleCountNovelty(userId)) return;
      if (document.body.classList.contains('driver-active') || !document.querySelector(PHOTOS)) {
        if (attempt < 20) timer = window.setTimeout(() => start(attempt + 1), 1500);
        return;
      }
      markRdoParticleCountNoveltySeen(userId);
      const steps: DriveStep[] = [
        { popover: { title: '✨ Novidade: contagem lida das fotos', description: 'Agora o app lê os tickets do contador de partículas e preenche NAS/ISO inicial e final. A tabela com as contagens de cada faixa entra no RCPU.' } },
        { element: PHOTOS, popover: { title: 'Envie as fotos dos tickets', description: 'Cada foto é lida sozinha: veja o selo ao lado de cada uma. A primeira contagem é a inicial e a última, a final, pela data e hora impressas.', side: 'top', align: 'start' } }
      ];
      if (document.querySelector(RESULT)) {
        steps.push({ element: RESULT, popover: { title: 'Confira o resultado', description: 'Inicial e final aparecem aqui, com avisos quando algo pede conferência. Se precisar, use "Preencher manualmente".', side: 'top', align: 'start' } });
      }
      guide = driver({
        showProgress: true,
        progressText: '{{current}} de {{total}}',
        nextBtnText: 'Próximo',
        prevBtnText: 'Voltar',
        doneBtnText: 'Entendi',
        allowClose: true,
        overlayOpacity: 0.6,
        steps
      });
      guide.drive();
    };
    timer = window.setTimeout(() => start(), 1200);
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
      guide?.destroy();
    };
  }, [enabled, userId]);
  return null;
}
