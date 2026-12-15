interface Props<T> {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

export function Segmented<T extends number | boolean>({
  label,
  options,
  value,
  onChange,
  className = "w-full",
}: Props<T>) {
  const index = options.findIndex((o) => o.value === value);
  const width = `(100% - 6px) / ${options.length}`;

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={`relative flex flex-none rounded-full bg-white/6 p-[3px] ring-1 ring-white/10 ring-inset ${className}`}
    >
      <span
        className="absolute top-[3px] bottom-[3px] rounded-full bg-(--glass-pill) shadow-[inset_0_0_0_1px_rgb(255_255_255/0.12)] transition-[left] duration-300 ease-out motion-reduce:transition-none"
        style={{
          left: `calc(3px + ${index} * ${width})`,
          width: `calc(${width})`,
        }}
      />
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className={`relative flex-1 cursor-pointer rounded-full py-[5px] text-xs tabular-nums transition-colors ${o.value === value ? "text-ink" : "text-muted hover:text-ink-soft"}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
