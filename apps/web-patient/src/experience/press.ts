/**
 * Pressão líquida em elementos interativos (plano de experiência §3):
 * ao pressionar, nasce uma onda radial no ponto do toque e o elemento
 * "cede" como uma superfície macia, voltando com física de mola (spring).
 * Respeita as preferências de animação; em telas sem animação o elemento
 * só recebe o recuo de pressão via CSS (classe .press-spring, sem JS).
 */

import { useCallback, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { useExperience } from './settings';

export type LiquidPressProps = {
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
};

export function useLiquidPress(): LiquidPressProps {
  const { effectiveAnimations } = useExperience();
  const pressed = useRef(false);

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (!effectiveAnimations) return;
      const host = event.currentTarget;
      if (pressed.current || !host) return;
      pressed.current = true;
      requestAnimationFrame(() => {
        pressed.current = false;
      });

      const rect = host.getBoundingClientRect();
      const size = Math.max(rect.width, rect.height) * 1.15;
      const ripple = document.createElement('span');
      ripple.setAttribute('aria-hidden', 'true');
      Object.assign(ripple.style, {
        position: 'absolute',
        left: `${event.clientX - rect.left - size / 2}px`,
        top: `${event.clientY - rect.top - size / 2}px`,
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: '999px',
        pointerEvents: 'none',
        background:
          'radial-gradient(circle, rgba(123, 156, 196, 0.34) 0%, rgba(180, 163, 214, 0.18) 55%, rgba(255, 255, 255, 0) 75%)',
      });
      host.appendChild(ripple);
      ripple
        .animate(
          [
            { transform: 'scale(0.18)', opacity: 0.9 },
            { transform: 'scale(1)', opacity: 0 },
          ],
          { duration: 620, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        )
        .addEventListener('finish', () => ripple.remove());
    },
    [effectiveAnimations],
  );

  return { onPointerDown };
}
