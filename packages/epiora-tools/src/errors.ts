export type ToolErrorCode =
  | 'path_not_allowed' | 'session_unknown' | 'receipt_mismatch' | 'tool_not_hosted'
  | 'rows_not_allowed' | 'file_not_found' | 'file_unreadable' | 'file_unwritable'
  | 'legacy_database_ambiguous';

export class ToolError extends Error {
  readonly code: ToolErrorCode;
  constructor(code: ToolErrorCode, message: string) {
    super(message);
    this.name = 'ToolError';
    this.code = code;
  }
}

export function errorCode(e: unknown): string {
  const c = (e as { code?: unknown })?.code;
  return typeof c === 'string' ? c : 'internal_error';
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
