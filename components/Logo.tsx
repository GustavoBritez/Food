import { ClocheIcon } from '@/components/ClocheIcon';
import { cn } from '@/lib/utils';

export function Logo({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-2 whitespace-nowrap font-semibold tracking-tight text-ink',
        className
      )}
    >
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-ink text-white shadow-sm">
        <ClocheIcon className="h-4 w-4 text-white" />
      </span>
      <span className="whitespace-nowrap text-[16px] sm:text-[17px] font-bold tracking-tight">
        Carta App
      </span>
    </span>
  );
}
