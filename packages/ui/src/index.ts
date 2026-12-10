/**
 * @serena/ui — design system ConexãoBem.
 * Tokens em ./theme.css (Tailwind v4 @theme); primitivos acessíveis (Radix) só onde
 * a acessibilidade é cara (Dialog, Tabs) — o resto é HTML + classes.
 */
export { Button } from './components/button';
export type { ButtonProps } from './components/button';
export { Field, Input } from './components/input';
export type { FieldProps, InputProps } from './components/input';
export { Card, CardTitle } from './components/card';
export { Badge, DemoBadge } from './components/badge';
export { Avatar } from './components/avatar';
export type { AvatarProps } from './components/avatar';
export { Progress } from './components/progress';
export type { ProgressProps } from './components/progress';
export { Tabs, TabsList, TabsTrigger, TabsContent } from './components/tabs';
export { Dialog, DialogTrigger, DialogClose, DialogContent } from './components/dialog';
export { Logo } from './components/logo';
export type { LogoProps } from './components/logo';
export { Alert, EmptyState } from './components/alert';
export type { AlertProps, EmptyStateProps } from './components/alert';
export { cn } from './lib/utils';
