import type { 
  TableSchema, 
  ModelBase, 
  QueryOptions, 
  CreateInput, 
  UpdateInput, 
  SyncOptions,
  Repository as RepositoryInterface
} from '../types.js';
import type { GoogleSheetsAdapter } from '../adapters/GoogleSheetsAdapter.js';
import type { PostgreSQLAdapter } from '../adapters/PostgreSQLAdapter.js';
import type { SyncManager } from '../sync/SyncManager.js';
import { QueryBuilder } from './QueryBuilder.js';

export class Repository<T extends ModelBase> implements RepositoryInterface<T> {
  constructor(
    private schema: TableSchema,
    private sheetsAdapter: GoogleSheetsAdapter,
    private pgAdapter?: PostgreSQLAdapter,
    private syncManager?: SyncManager
  ) {}

  async find(options: QueryOptions = {}): Promise<T[]> {
    const query = new QueryBuilder(this.schema).select(options.select).where(options.where);
    
    if (options.orderBy) {
      query.orderBy(options.orderBy);
    }
    
    if (options.limit) {
      query.limit(options.limit);
    }
    
    if (options.offset) {
      query.offset(options.offset);
    }

    return await this.sheetsAdapter.query<T>(query.build());
  }

  async findOne(id: string | number): Promise<T | null> {
    const results = await this.find({ 
      where: { [this.schema.primaryKey]: id },
      limit: 1 
    });
    return results[0] || null;
  }

  async findBy(criteria: Partial<T>): Promise<T[]> {
    return await this.find({ where: criteria });
  }

  async create(data: CreateInput<T>): Promise<T> {
    const now = new Date();
    const record = {
      ...data,
      created_at: now,
      updated_at: now,
    } as T;

    // Validate data against schema
    await this.validateData(record);

    // Insert into Google Sheets
    const result = await this.sheetsAdapter.insert<T>(this.schema, record);

    // Sync to PostgreSQL if enabled
    if (this.pgAdapter && this.syncManager) {
      await this.syncManager.syncRecord(this.schema, result, 'sheets-to-pg');
    }

    return result;
  }

  async update(id: string | number, data: UpdateInput<T>): Promise<T> {
    const existing = await this.findOne(id);
    if (!existing) {
      throw new Error(`Record with id ${id} not found`);
    }

    const updated = {
      ...existing,
      ...data,
      updated_at: new Date(),
    };

    // Validate updated data
    await this.validateData(updated);

    // Update in Google Sheets
    const result = await this.sheetsAdapter.update<T>(this.schema, id, updated);

    // Sync to PostgreSQL if enabled
    if (this.pgAdapter && this.syncManager) {
      await this.syncManager.syncRecord(this.schema, result, 'sheets-to-pg');
    }

    return result;
  }

  async delete(id: string | number): Promise<boolean> {
    const existing = await this.findOne(id);
    if (!existing) {
      return false;
    }

    // Delete from Google Sheets
    const success = await this.sheetsAdapter.delete(this.schema, id);

    // Sync deletion to PostgreSQL if enabled
    if (success && this.pgAdapter && this.syncManager) {
      await this.syncManager.deleteRecord(this.schema, id);
    }

    return success;
  }

  async count(criteria?: Partial<T>): Promise<number> {
    const query = new QueryBuilder(this.schema).count();
    
    if (criteria) {
      query.where(criteria);
    }

    const result = await this.sheetsAdapter.query(query.build()) as any[];
    return result.length;
  }

  async sync(options: SyncOptions = {}): Promise<void> {
    if (!this.syncManager) {
      throw new Error('Sync manager not configured');
    }

    await this.syncManager.syncTable(this.schema, options);
  }

  private async validateData(data: Partial<T>): Promise<void> {
    for (const column of this.schema.columns) {
      const value = (data as any)[column.name];

      // Check required fields
      if (column.required && (value === undefined || value === null)) {
        throw new Error(`Field '${column.name}' is required`);
      }

      // Type validation
      if (value !== undefined && value !== null) {
        this.validateType(column.name, value, column.type);
      }

      // Custom validation with Zod
      if (column.validation && value !== undefined) {
        const result = column.validation.safeParse(value);
        if (!result.success) {
          throw new Error(`Validation failed for field '${column.name}': ${result.error.message}`);
        }
      }
    }
  }

  private validateType(fieldName: string, value: any, expectedType: string): void {
    switch (expectedType) {
      case 'string':
        if (typeof value !== 'string') {
          throw new Error(`Field '${fieldName}' must be a string`);
        }
        break;
      case 'number':
        if (typeof value !== 'number' || isNaN(value)) {
          throw new Error(`Field '${fieldName}' must be a number`);
        }
        break;
      case 'boolean':
        if (typeof value !== 'boolean') {
          throw new Error(`Field '${fieldName}' must be a boolean`);
        }
        break;
      case 'date':
        if (!(value instanceof Date) && typeof value !== 'string') {
          throw new Error(`Field '${fieldName}' must be a Date or date string`);
        }
        break;
      case 'json':
        try {
          if (typeof value === 'string') {
            JSON.parse(value);
          }
        } catch {
          throw new Error(`Field '${fieldName}' must be valid JSON`);
        }
        break;
    }
  }
}