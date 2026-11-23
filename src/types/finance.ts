export interface FinanceSettings {
  enabled: true;
  workspacePageId?: number;
  legacyImportedIds?: number[];
  opening?: { amount: number; date: string; throughId: number; excludedIds?: number[] };
  savingTarget?: { title: string; amount: number };
}
