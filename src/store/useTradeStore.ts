import { create } from "zustand";

export type MeasureType = "value" | "weight" | "quantity";

interface TradeStore {
  selectedExporter: string;
  selectedImporter: string;
  selectedCommodity: string;
  selectedYear: number;
  selectedMeasure: MeasureType;
  setExporter: (v: string) => void;
  setImporter: (v: string) => void;
  setCommodity: (v: string) => void;
  setYear: (v: number) => void;
  setMeasure: (v: MeasureType) => void;
}

export const useTradeStore = create<TradeStore>((set) => ({
  selectedExporter: "全部报告国",
  selectedImporter: "全部伙伴国",
  selectedCommodity: "全部铝相关产品",
  selectedYear: 2024,
  selectedMeasure: "value",
  setExporter: (v) => set({ selectedExporter: v }),
  setImporter: (v) => set({ selectedImporter: v }),
  setCommodity: (v) => set({ selectedCommodity: v }),
  setYear: (v) => set({ selectedYear: v }),
  setMeasure: (v) => set({ selectedMeasure: v }),
}));
