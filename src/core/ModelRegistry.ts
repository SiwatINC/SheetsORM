import type { TableSchema } from '../types.js';

export class ModelRegistry {
  private schemas: Map<string, TableSchema> = new Map();

  register(schema: TableSchema): void {
    this.validateSchema(schema);
    this.schemas.set(schema.name, schema);
  }

  get(modelName: string): TableSchema | undefined {
    return this.schemas.get(modelName);
  }

  getSchemas(): TableSchema[] {
    return Array.from(this.schemas.values());
  }

  getSchemasMap(): Map<string, TableSchema> {
    return new Map(this.schemas);
  }

  has(modelName: string): boolean {
    return this.schemas.has(modelName);
  }

  private validateSchema(schema: TableSchema): void {
    if (!schema.name) {
      throw new Error('Schema must have a name');
    }

    if (!schema.sheetName) {
      throw new Error('Schema must have a sheet name');
    }

    if (!schema.columns || schema.columns.length === 0) {
      throw new Error('Schema must have at least one column');
    }

    if (!schema.primaryKey) {
      throw new Error('Schema must have a primary key');
    }

    // Validate primary key exists in columns
    const pkColumn = schema.columns.find(col => col.name === schema.primaryKey);
    if (!pkColumn) {
      throw new Error(`Primary key '${schema.primaryKey}' not found in columns`);
    }

    // Validate column names are unique
    const columnNames = schema.columns.map(col => col.name);
    const uniqueNames = new Set(columnNames);
    if (columnNames.length !== uniqueNames.size) {
      throw new Error('Column names must be unique');
    }

    // Validate required fields for each column
    for (const column of schema.columns) {
      if (!column.name) {
        throw new Error('Column must have a name');
      }

      if (!column.type) {
        throw new Error(`Column '${column.name}' must have a type`);
      }

      const validTypes = ['string', 'number', 'boolean', 'date', 'json'];
      if (!validTypes.includes(column.type)) {
        throw new Error(`Column '${column.name}' has invalid type '${column.type}'. Valid types: ${validTypes.join(', ')}`);
      }
    }
  }
}