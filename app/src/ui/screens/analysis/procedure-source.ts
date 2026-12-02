import type { GridPage } from '../../../worker/api';

export interface ProcedureSource {
  columns: GridPage['columns'] | null;
  readPage: (offset: number, limit: number) => Promise<GridPage>;
  cacheKey: string;
}
