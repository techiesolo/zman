import { createContext, useContext, useMemo } from "react";
import { varsFor } from "../lib/localValues";
import type { VarMap } from "../lib/variables";
import { useApp } from "../store/app";

const EMPTY: VarMap = new Map();

/**
 * The variables in scope for whatever is being edited, so inputs can show
 * which `{{names}}` resolve. Null means "do not highlight variables here".
 */
export const VarsContext = createContext<VarMap | null>(null);

export function useVars(): VarMap | null {
  return useContext(VarsContext);
}

/** Globals, then the collection's variables, then the active environment's. */
export function useScopeVars(collectionId: string | null | undefined): VarMap {
  const globals = useApp((s) => s.globals);
  const collection = useApp((s) => (collectionId ? s.collections.find((c) => c.id === collectionId) : undefined));
  const environment = useApp((s) => s.environments.find((e) => e.id === s.activeEnvId));
  const local = useApp((s) => s.local);
  return useMemo(() => varsFor(globals, collection, environment, local), [globals, collection, environment, local]);
}

export { EMPTY as NO_VARS };
