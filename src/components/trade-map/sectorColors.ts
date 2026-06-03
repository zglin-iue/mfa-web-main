export const SECTOR_COLOR_BY_ID: Record<string, string> = {
  Transportation: '#3b82f6',
  'Machinery Equipment': '#10b981',
  AL_SEMI_SHEET: '#f59e0b',
  'Consumer Durables': '#ef4444',
  AL_SEMI_EXTRUDED: '#8b5cf6',
  AL_SEMI_FOIL: '#06b6d4',
  'Building Construction': '#ec4899',
  'Electrical Engineering': '#f97316',
  AL_SEMI_CONDUCTOR: '#84cc16',
  AL_ALUMINA: '#6366f1',
  AL_SEMI_FORGING: '#14b8a6',
  AL_PRIMARY: '#a855f7',
  AL_SEMI_CAST: '#e11d48',
  AL_BAUXITE: '#0ea5e9',
  AL_SEMI_WIRE: '#d946ef',
  AL_SECONDARY: '#22c55e',
  'Containers Packaging': '#f43f5e',
  Others: '#64748b',
  AL_SCRAP_NEW: '#facc15',
  AL_SCRAP_OLD: '#fb7185',
  AL_SEMI_POWDER: '#7c3aed',
};

const FALLBACK_SECTOR_COLORS = [
  '#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6',
  '#06b6d4', '#ec4899', '#f97316', '#84cc16', '#6366f1',
  '#14b8a6', '#a855f7', '#e11d48', '#0ea5e9', '#d946ef',
];

export function getSectorColor(sectorId: string, fallbackIndex = 0) {
  return SECTOR_COLOR_BY_ID[sectorId] || FALLBACK_SECTOR_COLORS[fallbackIndex % FALLBACK_SECTOR_COLORS.length];
}
