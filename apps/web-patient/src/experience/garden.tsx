/**
 * Jardim digital generativo (plano de experiência §4 — gamificação artística).
 *
 * Princípios do plano:
 * - NÃO competitivo: sem ranking, pontos ou recompensas — só a arte que cresce.
 * - Evolui com a INTERAÇÃO REAL do usuário na plataforma (sessões concluídas,
 *   agendamentos, visitas, anotações de reflexão) — nunca com avaliações
 *   emocionais ou métricas de saúde mental.
 * - Determinístico: o mesmo `seed` (id do usuário) gera sempre o mesmo jardim;
 *   aumentar `growth`/`reflections` apenas ACRESCENTA plantas — o jardim
 *   existente nunca se reorganiza (crescer sem sobressalto).
 *
 * Renderização: SVG puro (leve, escalável, animável por CSS) — sem canvas,
 * para não competir com o campo líquido pelo orçamento de performance (§7).
 */

import { useMemo } from 'react';
import { useExperience } from './settings';

/** PRNG determinístico (mulberry32) semeado por string. */
function seedRandom(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Plant = {
  x: number;
  height: number;
  lean: number;
  strokeWidth: number;
  petals: number;
  petalColor: string;
  coreColor: string;
  delay: number;
  scale: number;
  tilt: number;
};

type Sprig = { x: number; y: number; delay: number; scale: number };

const BLOOM_COLORS = ['#EFBD9E', '#B4A3D6', '#7B9CC4', '#3AA6A0', '#D98E9C'];
const STEM_COLOR = '#5F7D68';
const LAVENDER = '#B4A3D6';

/** Tufos de grama determinísticos no chão (textura orgânica). */
function generateGrass(seed: string): { x: number; h: number; lean: number }[] {
  const rng = seedRandom(`grass:${seed}`);
  return Array.from({ length: 10 }, () => ({
    x: 8 + rng() * 304,
    h: 5 + rng() * 7,
    lean: rng() > 0.5 ? 3 + rng() * 3 : -(3 + rng() * 3),
  }));
}

/** Plantas base + as que brotam com o crescimento (mesma ordem sempre). */
function generatePlants(seed: string, count: number): Plant[] {
  const rng = seedRandom(`plants:${seed}`);
  return Array.from({ length: count }, (_, index) => {
    const x = 24 + (index * 272) / Math.max(count - 1, 1) + (rng() - 0.5) * 26;
    const height = 36 + rng() * 66;
    return {
      x: Math.min(286, Math.max(34, x)),
      height,
      lean: (rng() - 0.5) * 34,
      strokeWidth: 1.6 + rng() * 1.1,
      petals: 4 + Math.floor(rng() * 6),
      petalColor: BLOOM_COLORS[Math.floor(rng() * BLOOM_COLORS.length)]!,
      coreColor: rng() > 0.5 ? '#F9E4D4' : '#FFFFFF',
      delay: 0.12 + index * 0.09,
      scale: 0.62 + rng() * 0.72,
      tilt: (rng() - 0.5) * 24,
    };
  });
}

/** Flores de lavanda — uma por anotação de reflexão (máx. 7 visíveis). */
function generateSprigs(seed: string, count: number): Sprig[] {
  const rng = seedRandom(`reflections:${seed}`);
  return Array.from({ length: count }, (_, index) => ({
    x: 34 + (index * 252) / Math.max(count - 1, 1) + (rng() - 0.5) * 18,
    y: 68 + rng() * 34,
    delay: index * 0.22,
    scale: 0.9 + rng() * 0.3,
  }));
}

export type GenerativeGardenProps = {
  /** Semente determinística (ex.: id do usuário) — o jardim é só dele. */
  seed: string;
  /** Crescimento 0–12: sessões, agendamentos e visitas alimentam o jardim. */
  growth: number;
  /** Quantidade de reflexões escritas — cada uma vira uma lavanda flutuante. */
  reflections: number;
  className?: string;
};

export function GenerativeGarden({
  seed,
  growth,
  reflections,
  className,
}: GenerativeGardenProps) {
  const { effectiveAnimations } = useExperience();
  const plants = useMemo(() => generatePlants(seed, Math.min(3 + growth, 15)), [seed, growth]);
  const sprigs = useMemo(() => generateSprigs(seed, Math.min(reflections, 7)), [seed, reflections]);
  const grass = useMemo(() => generateGrass(seed), [seed]);
  const animate = effectiveAnimations;

  return (
    <svg
      viewBox="0 0 320 180"
      role="img"
      aria-label="Jardim generativo que cresce com o seu cuidado"
      className={className}
    >
      {/* Bruma / sol respirando ao fundo */}
      <circle
        cx="252"
        cy="46"
        r="30"
        fill="#F9E4D4"
        opacity="0.55"
        className={animate ? 'animate-breathe' : undefined}
        style={{ transformOrigin: '252px 46px' }}
      />
      <circle cx="70" cy="34" r="16" fill="#E7E0F4" opacity="0.5" />

      {/* Chão em camadas orgânicas + tufos de grama */}
      <path
        d="M0 148 C 40 138, 76 156, 118 150 C 166 143, 204 158, 248 149 C 282 142, 302 150, 320 146 L320 180 L0 180 Z"
        fill="#DCE7D6"
      />
      {grass.map((blade, index) => (
        <path
          key={`grass-${index}`}
          d={`M ${blade.x} 158 q ${blade.lean} ${-blade.h}, ${blade.lean * 1.6} 0`}
          stroke="#7FA088"
          strokeWidth={1.4}
          strokeLinecap="round"
          fill="none"
          opacity={0.55}
        />
      ))}
      <path
        d="M0 162 C 52 154, 96 170, 148 163 C 202 156, 250 170, 320 160 L320 180 L0 180 Z"
        fill="#B8C9B0"
        opacity="0.9"
      />

      {/* Plantas: caule em bézier + folhas + flor no topo */}
      {plants.map((plant, index) => {
        const tipX = plant.x + plant.lean;
        const tipY = 150 - plant.height;
        const controlX = plant.x + plant.lean * 0.2;
        const controlY = 150 - plant.height * 0.55;
        return (
          <g
            key={index}
            className={animate ? 'animate-bloom' : undefined}
            style={{ animationDelay: `${plant.delay}s`, transformOrigin: `${plant.x}px 150px` }}
          >
            <path
              d={`M ${plant.x} 150 Q ${controlX} ${controlY}, ${tipX} ${tipY}`}
              stroke={STEM_COLOR}
              strokeWidth={plant.strokeWidth}
              fill="none"
              strokeLinecap="round"
              opacity="0.85"
            />
            {/* Folhas em dois terços da altura */}
            <ellipse
              cx={plant.x + plant.lean * 0.35 - 7}
              cy={150 - plant.height * 0.38}
              rx="7"
              ry="3"
              fill={STEM_COLOR}
              opacity="0.55"
              transform={`rotate(-18 ${plant.x + plant.lean * 0.35 - 7} ${150 - plant.height * 0.38})`}
            />
            <ellipse
              cx={plant.x + plant.lean * 0.45 + 7}
              cy={150 - plant.height * 0.55}
              rx="6"
              ry="2.6"
              fill={STEM_COLOR}
              opacity="0.45"
              transform={`rotate(16 ${plant.x + plant.lean * 0.45 + 7} ${150 - plant.height * 0.55})`}
            />
            {/* Flor: pétalas radiais + miolo (cada planta com sua rotação) */}
            <g transform={`translate(${tipX} ${tipY}) rotate(${plant.tilt}) scale(${plant.scale})`}>
              {Array.from({ length: plant.petals }, (_, petal) => {
                const angle = (360 / plant.petals) * petal + plant.tilt;
                return (
                  <ellipse
                    key={petal}
                    rx="4.6"
                    ry="8.5"
                    cy="-8"
                    fill={plant.petalColor}
                    opacity={0.72 + (petal % 2) * 0.2}
                    transform={`rotate(${angle})`}
                  />
                );
              })}
              <circle r="4" fill={plant.coreColor} />
              <circle r="1.8" fill="#E0A24A" opacity="0.9" />
            </g>
          </g>
        );
      })}

      {/* Lavandas das reflexões — flutuam como vagalumes serenos */}
      {sprigs.map((sprig, index) => (
        <g
          key={`sprig-${index}`}
          className={animate ? 'animate-float' : undefined}
          style={{ animationDelay: `${sprig.delay}s`, transformOrigin: `${sprig.x}px ${sprig.y}px` }}
        >
          <circle cx={sprig.x} cy={sprig.y} r="12" fill={LAVENDER} opacity="0.16" />
          <g transform={`translate(${sprig.x} ${sprig.y}) scale(${sprig.scale})`}>
            <circle cy="-6" r="3.2" fill={LAVENDER} />
            <circle cx="5" cy="2" r="2.6" fill={LAVENDER} opacity="0.85" />
            <circle cx="-5" cy="3" r="2.2" fill={LAVENDER} opacity="0.7" />
          </g>
        </g>
      ))}

      {/* Esporos à deriva */}
      <circle cx="40" cy="70" r="2" fill="#7FA88A" opacity="0.5" className={animate ? 'animate-drift' : undefined} />
      <circle
        cx="150"
        cy="48"
        r="1.6"
        fill="#9C8CC9"
        opacity="0.55"
        className={animate ? 'animate-drift' : undefined}
        style={{ animationDelay: '3s' }}
      />
      <circle
        cx="280"
        cy="86"
        r="1.8"
        fill="#E5A87C"
        opacity="0.5"
        className={animate ? 'animate-drift' : undefined}
        style={{ animationDelay: '6s' }}
      />
    </svg>
  );
}
