/**
 * Campo líquido ambiente (plano de experiência §2 + §3):
 * - Gradientes dinâmicos: orbes sálvia/lavanda/pêssego/azul que deriva e respira.
 * - Partículas que seguem um campo vetorial (pseudo-curl por senoides camadas)
 *   e reagem ao movimento do ponteiro — "água mexida".
 * - Ondas e propagações a partir do ponto de toque (ripples) + impulso nas
 *   partículas vizinhas (pressão de superfície líquida).
 * Desempenho (plano §7): Canvas 2D sem assets, DPR limitado a 1.75, contagem
 * de partículas proporcional à área (24–80), loop pausa com aba oculta e
 * DEGRADA para um quadro estático quando animações estão desligadas
 * (preferência do usuário ou prefers-reduced-motion).
 */

import { useEffect, useRef } from 'react';

type Blob = {
  baseX: number; // fração da largura
  baseY: number; // fração da altura
  radiusRatio: number; // fração de min(w, h)
  color: [number, number, number];
  alpha: number;
  phase: number;
  speed: number; // rad/s
  driftX: number; // amplitude horizontal em px
  driftY: number;
};

type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
  alpha: number;
};

type Ripple = { x: number; y: number; radius: number; max: number; alpha: number };

const BLOBS: Blob[] = [
  { baseX: 0.12, baseY: 0.18, radiusRatio: 0.52, color: [168, 188, 161], alpha: 0.5, phase: 0.0, speed: 0.11, driftX: 60, driftY: 34 },
  { baseX: 0.9, baseY: 0.1, radiusRatio: 0.46, color: [180, 163, 214], alpha: 0.42, phase: 1.7, speed: 0.09, driftX: -52, driftY: 40 },
  { baseX: 0.82, baseY: 0.85, radiusRatio: 0.5, color: [239, 189, 158], alpha: 0.46, phase: 3.1, speed: 0.1, driftX: -44, driftY: -36 },
  { baseX: 0.2, baseY: 0.92, radiusRatio: 0.44, color: [123, 156, 196], alpha: 0.34, phase: 4.4, speed: 0.08, driftX: 48, driftY: -30 },
  { baseX: 0.55, baseY: 0.5, radiusRatio: 0.4, color: [184, 201, 176], alpha: 0.3, phase: 2.3, speed: 0.07, driftX: 70, driftY: -46 },
  { baseX: 0.5, baseY: 0.06, radiusRatio: 0.34, color: [233, 224, 244], alpha: 0.4, phase: 5.2, speed: 0.12, driftX: -60, driftY: 30 },
];

const PARTICLE_COLORS = ['#7FA88A', '#9C8CC9', '#E5A87C', '#6E8FB5', '#A9BFA1'];

function makeParticles(width: number, height: number): Particle[] {
  const count = Math.min(80, Math.max(24, Math.round((width * height) / 16000)));
  return Array.from({ length: count }, () => ({
    x: Math.random() * width,
    y: Math.random() * height,
    vx: 0,
    vy: 0,
    radius: 1.1 + Math.random() * 1.9,
    color: PARTICLE_COLORS[Math.floor(Math.random() * PARTICLE_COLORS.length)]!,
    alpha: 0.22 + Math.random() * 0.2,
  }));
}

export function LiquidField({ animated }: { animated: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;

    let width = 0;
    let height = 0;
    let raf = 0;
    let running = true;
    let particles: Particle[] = [];
    const ripples: Ripple[] = [];
    const pointer = { x: -1, y: -1, vx: 0, vy: 0, active: false };

    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);

    function resize(): void {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas!.width = Math.round(width * dpr);
      canvas!.height = Math.round(height * dpr);
      canvas!.style.width = `${width}px`;
      canvas!.style.height = `${height}px`;
      context!.setTransform(dpr, 0, 0, dpr, 0, 0);
      particles = makeParticles(width, height);
    }

    /** Campo vetorial pseudo-curl: ângulo suave em função de posição e tempo. */
    function flowAngle(x: number, y: number, t: number): number {
      return (
        Math.sin(x * 0.0028 + t * 0.35) * 1.9 +
        Math.cos(y * 0.0032 - t * 0.28) * 1.9 +
        Math.sin((x + y) * 0.0011 + t * 0.12) * 0.8
      );
    }

    function drawBlobs(t: number): void {
      const minSide = Math.min(width, height);
      for (const blob of BLOBS) {
        const cx = blob.baseX * width + Math.sin(t * blob.speed + blob.phase) * blob.driftX;
        const cy = blob.baseY * height + Math.cos(t * blob.speed * 0.9 + blob.phase) * blob.driftY;
        const radius = minSide * blob.radiusRatio * (1 + Math.sin(t * 0.18 + blob.phase) * 0.07);
        const gradient = context!.createRadialGradient(cx, cy, 0, cx, cy, radius);
        const [r, g, b] = blob.color;
        gradient.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${blob.alpha})`);
        gradient.addColorStop(0.65, `rgba(${r}, ${g}, ${b}, ${blob.alpha * 0.38})`);
        gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
        context!.fillStyle = gradient;
        context!.beginPath();
        context!.arc(cx, cy, radius, 0, Math.PI * 2);
        context!.fill();
      }
    }

    function drawParticles(dt: number, t: number): void {
      for (const particle of particles) {
        // Aceleração pelo campo vetorial (suave, ~10 px/s²).
        const angle = flowAngle(particle.x, particle.y, t);
        particle.vx += Math.cos(angle) * 10 * dt;
        particle.vy += Math.sin(angle) * 10 * dt;

        // Reação ao movimento do ponteiro: "correnteza" onde o dedo passou.
        if (pointer.active) {
          const dx = particle.x - pointer.x;
          const dy = particle.y - pointer.y;
          const distanceSq = dx * dx + dy * dy;
          if (distanceSq < 140 * 140) {
            const influence = 1 - Math.sqrt(distanceSq) / 140;
            particle.vx += pointer.vx * influence * 0.045;
            particle.vy += pointer.vy * influence * 0.045;
          }
        }

        // Amortecimento + limite de velocidade (flutuação calma, nunca frenética).
        particle.vx *= 0.985;
        particle.vy *= 0.985;
        const speed = Math.hypot(particle.vx, particle.vy);
        if (speed > 30) {
          particle.vx = (particle.vx / speed) * 30;
          particle.vy = (particle.vy / speed) * 30;
        }
        particle.x += particle.vx * dt;
        particle.y += particle.vy * dt;

        // Margens orgânicas: reaparece do outro lado com folga.
        if (particle.x < -20) particle.x = width + 20;
        if (particle.x > width + 20) particle.x = -20;
        if (particle.y < -20) particle.y = height + 20;
        if (particle.y > height + 20) particle.y = -20;

        context!.globalAlpha = particle.alpha;
        context!.fillStyle = particle.color;
        context!.beginPath();
        context!.arc(particle.x, particle.y, particle.radius, 0, Math.PI * 2);
        context!.fill();
      }
      context!.globalAlpha = 1;
    }

    function drawRipples(dt: number): void {
      context!.lineWidth = 2;
      for (let i = ripples.length - 1; i >= 0; i--) {
        const ripple = ripples[i]!;
        ripple.radius += (ripple.max - ripple.radius) * 3.2 * dt + 18 * dt;
        ripple.alpha -= dt * 0.9;
        if (ripple.alpha <= 0 || ripple.radius >= ripple.max - 0.5) {
          ripples.splice(i, 1);
          continue;
        }
        context!.strokeStyle = `rgba(70, 104, 143, ${ripple.alpha * 0.5})`;
        context!.beginPath();
        context!.arc(ripple.x, ripple.y, ripple.radius, 0, Math.PI * 2);
        context!.stroke();
        // Segunda onda, mais discreta — propagação como numa superfície líquida.
        context!.strokeStyle = `rgba(156, 140, 201, ${ripple.alpha * 0.3})`;
        context!.beginPath();
        context!.arc(ripple.x, ripple.y, ripple.radius * 0.62, 0, Math.PI * 2);
        context!.stroke();
      }
    }

    function frame(now: number): void {
      if (!running) return;
      if (document.hidden) {
        raf = requestAnimationFrame(frame);
        return;
      }
      const t = now / 1000;
      const dt = Math.min(0.05, frame.last === 0 ? 0.016 : (now - frame.last) / 1000);
      frame.last = now;

      context!.clearRect(0, 0, width, height);
      drawBlobs(t);
      drawParticles(dt, t);
      drawRipples(dt);
      // Decaimento da velocidade do ponteiro (a "correnteza" esfria sozinha).
      pointer.vx *= 0.9;
      pointer.vy *= 0.9;

      raf = requestAnimationFrame(frame);
    }
    frame.last = 0;

    function onPointerMove(event: PointerEvent): void {
      if (!pointer.active) {
        pointer.active = true;
        pointer.x = event.clientX;
        pointer.y = event.clientY;
        return;
      }
      pointer.vx += (event.clientX - pointer.x) * 0.5;
      pointer.vy += (event.clientY - pointer.y) * 0.5;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
    }

    function onPointerDown(event: PointerEvent): void {
      if (ripples.length < 6) {
        ripples.push({ x: event.clientX, y: event.clientY, radius: 4, max: 150, alpha: 1 });
      }
      // Pressão: impulso radial nas partículas vizinhas ao toque.
      for (const particle of particles) {
        const dx = particle.x - event.clientX;
        const dy = particle.y - event.clientY;
        const distance = Math.hypot(dx, dy);
        if (distance < 160 && distance > 0.001) {
          const impulse = (1 - distance / 160) * 55;
          particle.vx += (dx / distance) * impulse;
          particle.vy += (dy / distance) * impulse;
        }
      }
    }

    function onPointerLeave(): void {
      pointer.active = false;
      pointer.x = -1;
      pointer.y = -1;
    }

    resize();
    window.addEventListener('resize', resize);

    if (animated) {
      window.addEventListener('pointermove', onPointerMove, { passive: true });
      window.addEventListener('pointerdown', onPointerDown, { passive: true });
      window.addEventListener('pointerleave', onPointerLeave);
      raf = requestAnimationFrame(frame);
    } else {
      // Modo calmo: um único quadro estático — a aurora sem movimento.
      context.clearRect(0, 0, width, height);
      drawBlobs(1.2);
    }

    return () => {
      running = false;
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerleave', onPointerLeave);
    };
  }, [animated]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10"
    />
  );
}
