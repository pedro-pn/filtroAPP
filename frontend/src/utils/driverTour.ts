import type { Config, Driver as DriverInstance } from 'driver.js';

export type { Config, DriveStep } from 'driver.js';

type CreateDriver = typeof import('driver.js')['driver'];

/**
 * Parte da API do driver.js que o app usa. Os tours carregam o driver.js (~17 KB gzip com o CSS)
 * só quando vão abrir, fora do bundle das páginas. Importe `driver` daqui, nunca de 'driver.js'.
 */
export type Driver = Pick<DriverInstance, 'drive' | 'moveNext' | 'destroy' | 'isActive'>;

const ACTIVE_CLASS = 'driver-active';
let loading: Promise<CreateDriver> | undefined;

export function loadDriver(): Promise<CreateDriver> {
  loading ??= Promise.all([import('driver.js'), import('driver.js/dist/driver.css')])
    .then(([module]) => module.driver)
    .catch(error => {
      loading = undefined;
      throw error;
    });
  return loading;
}

export function driver(config?: Config): Driver {
  return createLazyDriver(loadDriver, config);
}

/** O mesmo que driver(), com o carregador separado para os testes. */
export function createLazyDriver(load: () => Promise<CreateDriver>, config?: Config): Driver {
  let instance: DriverInstance | undefined;
  let pending = false;
  let pendingStep: number | undefined;
  let reserved = false;

  // Os tours olham `driver-active` no body para não abrirem dois ao mesmo tempo. Enquanto o
  // driver.js carrega, a classe fica reservada aqui, como o drive() síncrono já faria.
  const release = () => {
    if (!reserved) return;
    reserved = false;
    document.body.classList.remove(ACTIVE_CLASS);
  };

  return {
    drive(stepIndex) {
      if (instance) {
        instance.drive(stepIndex);
        return;
      }
      pendingStep = stepIndex;
      if (pending) return;
      pending = true;
      if (!document.body.classList.contains(ACTIVE_CLASS)) {
        document.body.classList.add(ACTIVE_CLASS);
        reserved = true;
      }
      load().then(
        create => {
          if (!pending) return;
          pending = false;
          release();
          instance = create(config);
          instance.drive(pendingStep);
        },
        error => {
          pending = false;
          release();
          console.error('Não foi possível carregar o tour.', error);
        }
      );
    },
    moveNext() {
      instance?.moveNext();
    },
    destroy() {
      if (instance) {
        instance.destroy();
        return;
      }
      // Destruído antes de o driver.js chegar: o tour não abre.
      pending = false;
      release();
    },
    isActive() {
      return instance ? instance.isActive() : pending;
    }
  };
}
