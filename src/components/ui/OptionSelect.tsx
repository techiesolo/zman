import type { ReactNode } from "react";
import { fromSelectValue, toSelectValue } from "../../lib/selectValue";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select";

export interface SelectOption<T extends string> {
  value: T;
  label: ReactNode;
}

interface OptionSelectProps<T extends string> {
  value: T;
  options: SelectOption<T>[];
  onChange(value: T): void;
  ariaLabel: string;
  size?: "sm" | "default";
  className?: string;
}

export function OptionSelect<T extends string>({ value, options, onChange, ariaLabel, size, className }: OptionSelectProps<T>) {
  return (
    <Select value={toSelectValue(value)} onValueChange={(next) => onChange(fromSelectValue<T>(next))}>
      <SelectTrigger
        aria-label={ariaLabel}
        size={size}
        className={className}
        onKeyDown={(event) => {
          if (event.ctrlKey || event.metaKey) event.preventDefault();
        }}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" align="start">
        {options.map((option) => (
          <SelectItem key={option.value} value={toSelectValue(option.value)}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
