// Live cameras shared by the Spotcheck pages, plus the camera chosen on the globe for the Ask page.
import { createContext, useContext } from "react";
import type { Camera, Stats } from "@/spotcheck-data";

export type SpotcheckState = { stats: Stats | null; cameras: Camera[]; picked: string | null; pick: (label: string) => void; refresh: () => void };
export const SpotcheckContext = createContext<SpotcheckState>({ stats: null, cameras: [], picked: null, pick: () => {}, refresh: () => {} });
export const useSpotcheck = () => useContext(SpotcheckContext);
