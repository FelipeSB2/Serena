import * as TabsPrimitive from '@radix-ui/react-tabs';
import { cn } from '../lib/utils';

export const Tabs = TabsPrimitive.Root;

export function TabsList({ className, ...rest }: TabsPrimitive.TabsListProps) {
  return (
    <TabsPrimitive.List
      className={cn('flex items-center gap-5 border-b border-ink/8', className)}
      {...rest}
    />
  );
}

export function TabsTrigger({ className, ...rest }: TabsPrimitive.TabsTriggerProps) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        '-mb-px border-b-2 border-transparent pb-2.5 pt-1 text-sm font-semibold text-ink-muted',
        'transition-colors hover:text-ink',
        'data-[state=active]:border-primary data-[state=active]:text-primary',
        className,
      )}
      {...rest}
    />
  );
}

export function TabsContent({ className, ...rest }: TabsPrimitive.TabsContentProps) {
  return (
    <TabsPrimitive.Content className={cn('pt-4 focus-visible:outline-none', className)} {...rest} />
  );
}
