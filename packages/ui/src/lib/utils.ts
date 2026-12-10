import { clsx, type ClassValue } from 'clsx';

/** Une classes condicionais (padrão shadcn/ui). */
export function cn(...inputs: ClassValue[]): string {
  return clsx(inputs);
}
