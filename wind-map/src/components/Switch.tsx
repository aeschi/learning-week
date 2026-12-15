interface Props {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export function Switch({ id, checked, onChange }: Props) {
  return (
    <label className="relative h-[18px] w-8 flex-none cursor-pointer">
      <input
        type="checkbox"
        id={id}
        className="peer sr-only"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="absolute inset-0 rounded-full bg-white/15 transition-colors duration-150 peer-checked:bg-accent" />
      <span className="absolute top-0.5 left-0.5 size-3.5 rounded-full bg-ink transition-transform duration-150 peer-checked:translate-x-3.5" />
    </label>
  );
}
