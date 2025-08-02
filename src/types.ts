import { z } from 'zod';

export interface SheetsORMConfig {
  googleSheets: {
    credentials: any;
    spreadsheetId: string;
  };
  postgresql?: {
    connectionString: string;
    syncEnabled: boolean;
  };
  syncDirection: 'sheets-to-pg' | 'pg-to-sheets' | 'bidirectional';
}

export interface TableSchema {
  name: string;
  sheetName: string;
  columns: ColumnDefinition[];
  primaryKey: string;
  indexes?: string[];
}

export interface ColumnDefinition {
  name: string;
  type: 'string' | 'number' | 'boolean' | 'date' | 'json';
  required?: boolean;
  unique?: boolean;
  defaultValue?: any;
  validation?: z.ZodSchema;
}

export interface QueryOptions {
  where?: Record<string, any>;
  orderBy?: string | string[];
  limit?: number;
  offset?: number;
  select?: string[];
}

export interface SyncOptions {
  direction?: 'sheets-to-pg' | 'pg-to-sheets' | 'bidirectional';
  conflictResolution?: 'sheets-wins' | 'pg-wins' | 'merge' | 'error';
  batchSize?: number;
}

export interface ModelBase {
  id?: string | number;
  created_at?: Date;
  updated_at?: Date;
}

export type CreateInput<T> = Omit<T, 'id' | 'created_at' | 'updated_at'>;
export type UpdateInput<T> = Partial<CreateInput<T>>;

export interface Repository<T extends ModelBase> {
  find(options?: QueryOptions): Promise<T[]>;
  findOne(id: string | number): Promise<T | null>;
  findBy(criteria: Partial<T>): Promise<T[]>;
  create(data: CreateInput<T>): Promise<T>;
  update(id: string | number, data: UpdateInput<T>): Promise<T>;
  delete(id: string | number): Promise<boolean>;
  count(criteria?: Partial<T>): Promise<number>;
  sync(options?: SyncOptions): Promise<void>;
}