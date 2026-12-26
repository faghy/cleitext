/**
 * Shape of the server's task module (apps/server/src/tasks.ts), loaded at
 * runtime by the CLI. Declared here so the CLI does not depend on the server.
 */
export interface ImportReport {
  created: Record<string, number>;
  skipped: Record<string, number>;
  warnings: string[];
  errors: string[];
}

export interface TaskContext {
  close(): Promise<void>;
}

export declare function openTasks(log?: (message: string) => void): Promise<TaskContext>;
export declare function exportTask(
  context: TaskContext,
  options: { site: string; out: string },
): Promise<void>;
export declare function importTask(
  context: TaskContext,
  options: { file: string; site: string; as?: string | undefined },
): Promise<ImportReport>;
export declare function formatReport(report: ImportReport): string;
export declare function saveReport(file: string, report: ImportReport): Promise<void>;
export declare function activatePluginTask(
  context: TaskContext,
  options: { slug: string; site: string },
): Promise<{ slug: string; site: string; version: string; alreadyActive: boolean }>;

export interface FixEntitiesResult {
  site: string;
  dryRun: boolean;
  all: boolean;
  checked: number;
  entries: { id: string; slug: string; title: string; revisions: number }[];
  revisions: number;
}
export declare function fixEntitiesTask(
  context: TaskContext,
  options: { site: string; dryRun?: boolean; all?: boolean; again?: boolean },
): Promise<FixEntitiesResult>;
export declare function fixEntitiesText(result: FixEntitiesResult): string;

export interface SetFieldsResult {
  site: string;
  dryRun: boolean;
  group: string;
  values: Record<string, unknown>;
  given: number;
  changed: { id: string; slug: string }[];
  skipped: { slug: string; reason: string }[];
}
export declare function setFieldsTask(
  context: TaskContext,
  options: {
    site: string;
    group: string;
    values: Record<string, unknown>;
    slugs: string[];
    type?: string;
    parent?: string;
    locale?: string;
    onlyAuthor?: string;
    offset?: number;
    limit?: number;
    dryRun?: boolean;
  },
): Promise<SetFieldsResult>;
export declare function setFieldsText(result: SetFieldsResult): string;
export declare function slugList(text: string): string[];

export interface CatalogUpdate {
  type: 'plugin' | 'theme';
  slug: string;
  name: string;
  from: string;
  to: string;
  compatible: boolean;
  renew: boolean;
  ok?: boolean;
  error?: string;
}
export declare function catalogUpdateTask(
  context: TaskContext,
  options: {
    apply: boolean;
    only?: { type: 'plugin' | 'theme'; slug: string }[];
    site?: string;
  },
): Promise<{ updates: CatalogUpdate[] }>;
