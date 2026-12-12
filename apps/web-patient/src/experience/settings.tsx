/**
 * Preferências de experiência (plano de experiência §8):
 * permitir configurar ou desativar sons, animações e feedback tátil.
 * Persistência local (nada sensível), padrões calmos: animações ON,
 * sons OFF, tátil OFF — "evitar estímulos excessivos" manda no default.
 * O sistema operacional vence: prefers-reduced-motion desliga animações
 * mesmo se o usuário as deixou ligadas (o toggle avisa quando isso ocorre).
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { configureFeedback, initTapFeedback } from './feedback';

export type ExperienceSettings = {
  /** Canvas líquido, transições morphing e microinterações visuais. */
  animations: boolean;
  /** Efeitos sonoros suaves (WebAudio). */
  sounds: boolean;
  /** Vibração curta em interações (onde suportado). */
  haptics: boolean;
};

const DEFAULTS: ExperienceSettings = { animations: true, sounds: false, haptics: false };
const STORAGE_KEY = 'cb:experience-settings';

type ExperienceContextValue = {
  settings: ExperienceSettings;
  /** Animações efetivas = preferência do usuário E sistema sem reduced-motion. */
  effectiveAnimations: boolean;
  /** O SO pede menos movimento? (para avisar no painel de preferências) */
  systemReducedMotion: boolean;
  update: (patch: Partial<ExperienceSettings>) => void;
};

const ExperienceContext = createContext<ExperienceContextValue | null>(null);

function readSettings(): ExperienceSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULTS;
    const parsed = JSON.parse(raw) as Partial<ExperienceSettings>;
    return {
      animations: typeof parsed.animations === 'boolean' ? parsed.animations : DEFAULTS.animations,
      sounds: typeof parsed.sounds === 'boolean' ? parsed.sounds : DEFAULTS.sounds,
      haptics: typeof parsed.haptics === 'boolean' ? parsed.haptics : DEFAULTS.haptics,
    };
  } catch {
    return DEFAULTS;
  }
}

export function ExperienceProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<ExperienceSettings>(readSettings);
  const [systemReducedMotion, setSystemReducedMotion] = useState(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );

  // Sistema pode mudar a preferência com a tela ligada — acompanhar.
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event: MediaQueryListEvent): void => setSystemReducedMotion(event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  const update = useCallback((patch: Partial<ExperienceSettings>) => {
    setSettings((current) => {
      const next = { ...current, ...patch };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Sem localStorage (modo privado etc.) — preferência vale pela sessão.
      }
      return next;
    });
  }, []);

  const effectiveAnimations = settings.animations && !systemReducedMotion;

  // Espelha as flags no módulo de feedback e liga o "toque" global.
  useEffect(() => {
    configureFeedback({ sounds: settings.sounds, haptics: settings.haptics });
  }, [settings.sounds, settings.haptics]);

  useEffect(() => initTapFeedback(), []);

  // Atributo no <html> para o CSS cortar transições/view-transitions quando off.
  useEffect(() => {
    document.documentElement.dataset.anim = effectiveAnimations ? 'on' : 'off';
  }, [effectiveAnimations]);

  const value = useMemo<ExperienceContextValue>(
    () => ({ settings, effectiveAnimations, systemReducedMotion, update }),
    [settings, effectiveAnimations, systemReducedMotion, update],
  );

  return <ExperienceContext.Provider value={value}>{children}</ExperienceContext.Provider>;
}

export function useExperience(): ExperienceContextValue {
  const context = useContext(ExperienceContext);
  if (!context) throw new Error('useExperience exige ExperienceProvider');
  return context;
}
