const EMPTY = "__empty__";

export function toSelectValue(value: string): string {
  return value === "" ? EMPTY : value;
}

export function fromSelectValue<T extends string>(value: string): T {
  return (value === EMPTY ? "" : value) as T;
}
