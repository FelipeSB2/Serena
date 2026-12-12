/**
 * Feedback sensorial opcional (plano de experiência §3, §8):
 * - Sons gerados por WebAudio (pentatônica calma, sem assets) — padrão DESLIGADO.
 * - Vibração curta (navigator.vibrate) — padrão DESLIGADO.
 * Tudo é no-op quando a preferência correspondente está off ou a API não existe.
 * O ExperienceProvider sincroniza as flags; ninguém mais chama configureFeedback.
 */

type FeedbackKind = 'tap' | 'success' | 'navigation' | 'error';

/** Notas pentatônicas (C maior pentatônica) — suaves, sem tensão. */
const TONE_HZ: Record<FeedbackKind, number | number[]> = {
  tap: 523.25, // C5
  navigation: 392.0, // G4
  success: [523.25, 659.25, 783.99], // C5 · E5 · G5 (arpejo)
  error: 311.13, // Eb4 (mais grave, sem agressividade)
};

const VIBRATE_MS: Record<FeedbackKind, number | number[]> = {
  tap: 8,
  navigation: 6,
  success: [14, 60, 22],
  error: [20, 50, 20],
};

let soundsEnabled = false;
let hapticsEnabled = false;
let audioContext: AudioContext | null = null;

/** Chamado pelo ExperienceProvider a cada mudança de preferência. */
export function configureFeedback(flags: { sounds: boolean; haptics: boolean }): void {
  soundsEnabled = flags.sounds;
  hapticsEnabled = flags.haptics;
}

function playSound(kind: FeedbackKind): void {
  try {
    const Ctor =
      window.AudioContext ??
      (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    audioContext ??= new Ctor();
    // Política de autoplay: retomar se o navegador suspendeu o contexto.
    if (audioContext.state === 'suspended') void audioContext.resume();
    const notes = Array.isArray(TONE_HZ[kind]) ? (TONE_HZ[kind] as number[]) : [TONE_HZ[kind] as number];
    notes.forEach((hz, index) => {
      const oscillator = audioContext!.createOscillator();
      const gain = audioContext!.createGain();
      oscillator.type = kind === 'error' ? 'sine' : 'triangle';
      oscillator.frequency.value = hz;
      const start = audioContext!.currentTime + index * 0.09;
      // Envelope curto e quieto (pianíssimo): nasce, decai, some.
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(kind === 'tap' ? 0.035 : 0.055, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.34);
      oscillator.connect(gain).connect(audioContext!.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.36);
    });
  } catch {
    // Áudio é opcional por definição — falha silenciosa.
  }
}

function playHaptic(kind: FeedbackKind): void {
  try {
    if (typeof navigator.vibrate === 'function') navigator.vibrate(VIBRATE_MS[kind]);
  } catch {
    // Tátil é opcional — falha silenciosa.
  }
}

/** Dispara som + vibração conforme as preferências ativas. */
export function feedback(kind: FeedbackKind): void {
  if (soundsEnabled) playSound(kind);
  if (hapticsEnabled) playHaptic(kind);
}

/**
 * Delegação global: um único listener dá "toque líquido" a botões/links/switches
 * sem instrumentar cada componente (plano §3 — microinterações everywhere).
 */
export function initTapFeedback(): () => void {
  const onSelect = (event: PointerEvent): void => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (target.closest('button, a, [role="switch"], [role="tab"], summary')) feedback('tap');
  };
  document.addEventListener('pointerdown', onSelect, { passive: true });
  return () => document.removeEventListener('pointerdown', onSelect);
}
