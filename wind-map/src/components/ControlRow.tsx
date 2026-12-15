import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

interface Props {
  icon: LucideIcon;
  title: string;
  className?: string;
  children: ReactNode;
}

export function ControlRow({
  icon: Icon,
  title,
  className = "",
  children,
}: Props) {
  return (
    <div className={`flex items-center gap-[9px] ${className}`} title={title}>
      <Icon className="size-[15px] flex-none text-muted" />
      {children}
    </div>
  );
}
