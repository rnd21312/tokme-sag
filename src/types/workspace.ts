export type FieldKind = 'text' | 'number' | 'money' | 'date' | 'select';

export interface WorkspaceField {
  key: string;
  label: string;
  type: FieldKind;
  required: boolean;
  choices?: string[];
}

export interface WorkspaceDefinition {
  title: string;
  kind: 'records' | 'receivables';
  fields: WorkspaceField[];
  description?: string;
  formTitle?: string;
  submitLabel?: string;
}

export interface WorkspacePage extends WorkspaceDefinition {
  id: number;
  version: number;
}

export type WorkspaceValues = Record<string, string | number>;

export interface WorkspaceRecord {
  id: number;
  values: WorkspaceValues;
  paid: number;
  remaining: number | null;
  status: 'open' | 'partial' | 'paid' | null;
  overdue: boolean;
}

export interface WorkspaceDetail {
  page: WorkspacePage;
  records: WorkspaceRecord[];
  today: string;
}
