import * as React from 'react';
import { Slider as SliderPrimitive } from 'radix-ui';
import { cn } from '@/lib/utils';

// One thumb per value; each thumb needs its own label for screen readers.
function Slider({
  className,
  labels,
  ...props
}: React.ComponentProps<typeof SliderPrimitive.Root> & { labels: string[] }) {
  return (
    <SliderPrimitive.Root
      data-slot="slider"
      className={cn(
        'relative mx-2.5 flex h-5 touch-none items-center select-none data-disabled:opacity-50',
        className,
      )}
      {...props}
    >
      <SliderPrimitive.Track className="relative h-1 grow rounded-full bg-(--line)">
        <SliderPrimitive.Range className="absolute h-full rounded-full bg-primary" />
      </SliderPrimitive.Track>
      {labels.map((l) => (
        <SliderPrimitive.Thumb
          key={l}
          aria-label={l}
          className="block size-4 rounded-full border-2 border-primary bg-white shadow-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        />
      ))}
    </SliderPrimitive.Root>
  );
}

export { Slider };
