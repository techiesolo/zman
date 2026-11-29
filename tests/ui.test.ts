import { describe, expect, it } from "vitest";
import { clampKvKey, KV_KEY_DEFAULT, KV_KEY_MAX, KV_KEY_MIN, kvKeyFromPointer } from "../src/lib/layout";
import { fromSelectValue, toSelectValue } from "@/lib/selectValue";
import { cn } from "@/lib/utils";
import { clampZoom, stepZoom, ZOOM_MAX, ZOOM_MIN, zoomForKey } from "../src/lib/zoom";

describe("zoom", () => {
  it("steps up and down by a tenth", () => {
    expect(stepZoom(1, 1)).toBe(1.1);
    expect(stepZoom(1, -1)).toBe(0.9);
  });

  it("stops at the limits", () => {
    expect(stepZoom(ZOOM_MAX, 1)).toBe(2);
    expect(stepZoom(ZOOM_MIN, -1)).toBe(0.5);
  });

  it("returns to exactly 1 after ten steps up and ten down", () => {
    let zoom = 1;
    for (let i = 0; i < 10; i++) zoom = stepZoom(zoom, 1);
    expect(zoom).toBe(2);
    for (let i = 0; i < 10; i++) zoom = stepZoom(zoom, -1);
    expect(zoom).toBe(1);
  });

  it("visits every tenth between the limits without drift", () => {
    const seen: number[] = [];
    for (let zoom = ZOOM_MIN; zoom < ZOOM_MAX; zoom = stepZoom(zoom, 1)) seen.push(zoom);
    expect(seen).toEqual([0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9]);
  });

  it("falls back to 1 for values that are not finite numbers", () => {
    for (const value of [NaN, "1.5", undefined, null, Infinity, -Infinity, {}]) expect(clampZoom(value)).toBe(1);
  });

  it("clamps out-of-range numbers", () => {
    expect(clampZoom(9)).toBe(2);
    expect(clampZoom(0.01)).toBe(0.5);
    expect(clampZoom(0)).toBe(0.5);
    expect(clampZoom(-3)).toBe(0.5);
  });

  it("maps the zoom keys, with or without Shift", () => {
    expect(zoomForKey("=", "Equal", 1)).toBe(1.1);
    expect(zoomForKey("+", "Equal", 1)).toBe(1.1);
    expect(zoomForKey("+", "NumpadAdd", 1)).toBe(1.1);
    expect(zoomForKey("-", "Minus", 1)).toBe(0.9);
    expect(zoomForKey("_", "Minus", 1)).toBe(0.9);
    expect(zoomForKey("0", "Digit0", 1.7)).toBe(1);
    expect(zoomForKey(")", "Digit0", 1.7)).toBe(1);
    expect(zoomForKey("0", "Numpad0", 0.5)).toBe(1);
  });

  it("leaves every other key to the remaining shortcuts", () => {
    for (const [key, code] of [["s", "KeyS"], ["w", "KeyW"], ["t", "KeyT"], ["Enter", "Enter"], ["1", "Digit1"], ["9", "Digit9"]]) {
      expect(zoomForKey(key!, code!, 1)).toBeNull();
    }
  });

  it("rounds to one decimal", () => {
    expect(clampZoom(1.26)).toBe(1.3);
    expect(clampZoom(1.2000000000000002)).toBe(1.2);
  });
});

describe("kv columns", () => {
  it("maps the pointer to the key column's share of the key and value area", () => {
    expect(kvKeyFromPointer(430, 100, 660, 30, 30)).toBe(0.5);
    expect(kvKeyFromPointer(280, 100, 660, 30, 30)).toBe(0.25);
  });

  it("works for tables without side columns", () => {
    expect(kvKeyFromPointer(300, 100, 400, 0, 0)).toBe(0.5);
    expect(kvKeyFromPointer(400, 100, 400, 0, 0)).toBe(0.75);
  });

  it("stops at the limits when the pointer leaves the table", () => {
    expect(kvKeyFromPointer(0, 100, 660, 30, 30)).toBe(KV_KEY_MIN);
    expect(kvKeyFromPointer(5000, 100, 660, 30, 30)).toBe(KV_KEY_MAX);
    expect(kvKeyFromPointer(131, 100, 660, 30, 30)).toBe(KV_KEY_MIN);
  });

  it("returns the default when there is no room between the side columns", () => {
    expect(kvKeyFromPointer(120, 100, 60, 30, 30)).toBe(KV_KEY_DEFAULT);
    expect(kvKeyFromPointer(120, 100, 40, 30, 30)).toBe(KV_KEY_DEFAULT);
    expect(kvKeyFromPointer(120, 100, 0, 0, 0)).toBe(KV_KEY_DEFAULT);
  });

  it("falls back to the default for values that are not finite numbers", () => {
    for (const value of [NaN, "0.5", undefined, null, Infinity]) expect(clampKvKey(value)).toBe(KV_KEY_DEFAULT);
  });

  it("clamps out-of-range ratios and keeps valid ones", () => {
    expect(clampKvKey(2)).toBe(KV_KEY_MAX);
    expect(clampKvKey(-1)).toBe(KV_KEY_MIN);
    expect(clampKvKey(0.6)).toBe(0.6);
  });
});

describe("cn", () => {
  it("resolves through the @ alias and lets a later class win", () => {
    expect(cn("p-2", false, "p-4")).toBe("p-4");
    expect(cn("text-sm", undefined, "font-medium")).toBe("text-sm font-medium");
  });
});

describe("select values", () => {
  it("round-trips the empty value, which the select itself cannot hold", () => {
    expect(toSelectValue("")).not.toBe("");
    expect(fromSelectValue(toSelectValue(""))).toBe("");
  });

  it("passes every other value through unchanged", () => {
    for (const value of ["GET", "header", "3f2a-id", " ", "0"]) {
      expect(toSelectValue(value)).toBe(value);
      expect(fromSelectValue(value)).toBe(value);
      expect(fromSelectValue(toSelectValue(value))).toBe(value);
    }
  });
});
