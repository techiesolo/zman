import { liftScripts } from "../lib/postman/scripts";
import { walk } from "../lib/tree";
import { emptyScripts } from "../model/factory";
import type { Collection, PostmanPassthrough, Scripts } from "../model/types";

function isScripts(value: unknown): value is Scripts {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Scripts).pre === "string" &&
    typeof (value as Scripts).post === "string"
  );
}

function liftFrom(owner: { postman?: PostmanPassthrough }): Scripts | undefined {
  if (!owner.postman) return undefined;
  const { scripts, rest } = liftScripts(owner.postman.event);
  if (rest) owner.postman.event = rest;
  else delete owner.postman.event;
  if (Object.keys(owner.postman).length === 0) delete owner.postman;
  return scripts;
}

export function migrateCollection(collection: Collection): Collection {
  if (collection.format === 2) {
    walk(collection.items, (item) => {
      if (item.type === "request" && !isScripts(item.request.scripts)) item.request.scripts = emptyScripts();
    });
    return collection;
  }
  const collectionScripts = liftFrom(collection);
  if (collectionScripts) collection.scripts = collectionScripts;
  walk(collection.items, (item) => {
    const lifted = liftFrom(item);
    if (item.type === "folder") {
      if (lifted) item.scripts = lifted;
      return;
    }
    if (!isScripts(item.request.scripts)) item.request.scripts = emptyScripts();
    if (lifted) item.request.scripts = lifted;
  });
  collection.format = 2;
  return collection;
}

export function scriptsOr(value: unknown, fallback: Scripts | undefined): Scripts {
  if (isScripts(value)) return value;
  return fallback ? { ...fallback } : emptyScripts();
}
