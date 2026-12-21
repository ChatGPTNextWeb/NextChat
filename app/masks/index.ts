import { create } from "zustand";
import type { Mask } from "../store/mask";

import { type BuiltinMask } from "./typing";
export { type BuiltinMask } from "./typing";

export const BUILTIN_MASK_ID = 100000;

export const BUILTIN_MASK_STORE = {
  buildinId: BUILTIN_MASK_ID,
  masks: {} as Record<string, BuiltinMask>,
  get(id?: string) {
    if (!id) return undefined;
    return this.masks[id] as Mask | undefined;
  },
  add(m: BuiltinMask) {
    const mask = { ...m, id: this.buildinId++, builtin: true };
    this.masks[mask.id] = mask;
    return mask;
  },
};

export const BUILTIN_MASKS: BuiltinMask[] = [];

type LoadStatus = "idle" | "loading" | "ready" | "error";
export const useBuiltinMaskStatus = create<LoadStatus>(() => "idle");

export async function loadBuiltinMasks() {
  const status = useBuiltinMaskStatus.getState();
  if (status === "loading" || status === "ready") return;

  useBuiltinMaskStatus.setState("loading");
  try {
    const response = await fetch("/masks.json");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const { cn = [], tw = [], en = [] } = await response.json();
    if (![cn, tw, en].every(Array.isArray)) {
      throw new Error("Invalid mask catalog");
    }
    for (const mask of [...cn, ...tw, ...en]) {
      BUILTIN_MASKS.push(BUILTIN_MASK_STORE.add(mask));
    }
    useBuiltinMaskStatus.setState("ready");
  } catch (error) {
    console.error("[Fetch] failed to fetch masks", error);
    useBuiltinMaskStatus.setState("error");
  }
}

if (typeof window !== "undefined") {
  void loadBuiltinMasks();
}
