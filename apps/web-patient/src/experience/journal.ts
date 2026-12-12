/**
 * Diário de reflexões do paciente (plano de experiência §5).
 *
 * Privacidade por design: as anotações vivem SOMENTE neste dispositivo
 * (localStorage) — não trafegam pela API, não entram em prontuário, não
 * viram métrica. A interface deixa isso explícito. Sem campos de humor ou
 * avaliação emocional (plano §4: evolução artística jamais depende disso).
 */

import { useSyncExternalStore } from 'react';

export type JournalEntry = {
  id: string;
  createdAt: string; // ISO
  text: string;
};

const STORAGE_KEY = 'cb:journal';
const EVENT = 'cb:journal-changed';

function read(): JournalEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is JournalEntry =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as JournalEntry).id === 'string' &&
        typeof (item as JournalEntry).text === 'string' &&
        typeof (item as JournalEntry).createdAt === 'string',
    );
  } catch {
    return [];
  }
}

function write(entries: JournalEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Armazenamento cheio/indisponível: a anotação vale só pela sessão.
  }
  window.dispatchEvent(new CustomEvent(EVENT));
}

function subscribe(listener: () => void): () => void {
  window.addEventListener(EVENT, listener);
  window.addEventListener('storage', listener); // outra aba do mesmo navegador
  return () => {
    window.removeEventListener(EVENT, listener);
    window.removeEventListener('storage', listener);
  };
}

let cache: JournalEntry[] | null = null;
function snapshot(): JournalEntry[] {
  cache ??= read();
  return cache;
}

export function addJournalEntry(text: string): JournalEntry {
  const entry: JournalEntry = {
    id: `j_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
    text: text.trim(),
  };
  cache = [entry, ...snapshot()];
  write(cache);
  return entry;
}

export function removeJournalEntry(id: string): void {
  cache = snapshot().filter((entry) => entry.id !== id);
  write(cache);
}

/** Hook reativo: lista (mais recente primeiro) + contagem, sincronizada. */
export function useJournal(): { entries: JournalEntry[]; count: number } {
  const entries = useSyncExternalStore(subscribe, snapshot, () => []);
  return { entries, count: entries.length };
}
