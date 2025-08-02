import type { TableSchema, ColumnDefinition } from '../types.js';

export interface Migration {
  id: string;
  name: string;
  up: () => Promise<void>;
  down: () => Promise<void>;
  timestamp: Date;
}

export interface CreateTableMigration {
  type: 'create_table';
  tableName: string;
  schema: TableSchema;
}

export interface DropTableMigration {
  type: 'drop_table';
  tableName: string;
}

export interface AddColumnMigration {
  type: 'add_column';
  tableName: string;
  column: ColumnDefinition;
}

export interface DropColumnMigration {
  type: 'drop_column';
  tableName: string;
  columnName: string;
}

export interface AlterColumnMigration {
  type: 'alter_column';
  tableName: string;
  columnName: string;
  newColumn: ColumnDefinition;
}

export type MigrationOperation = 
  | CreateTableMigration 
  | DropTableMigration 
  | AddColumnMigration 
  | DropColumnMigration 
  | AlterColumnMigration;

export class MigrationBuilder {
  private operations: MigrationOperation[] = [];

  createTable(tableName: string, schema: TableSchema): this {
    this.operations.push({
      type: 'create_table',
      tableName,
      schema
    });
    return this;
  }

  dropTable(tableName: string): this {
    this.operations.push({
      type: 'drop_table',
      tableName
    });
    return this;
  }

  addColumn(tableName: string, column: ColumnDefinition): this {
    this.operations.push({
      type: 'add_column',
      tableName,
      column
    });
    return this;
  }

  dropColumn(tableName: string, columnName: string): this {
    this.operations.push({
      type: 'drop_column',
      tableName,
      columnName
    });
    return this;
  }

  alterColumn(tableName: string, columnName: string, newColumn: ColumnDefinition): this {
    this.operations.push({
      type: 'alter_column',
      tableName,
      columnName,
      newColumn
    });
    return this;
  }

  build(id: string, name: string): Migration {
    const operations = [...this.operations];
    
    return {
      id,
      name,
      timestamp: new Date(),
      up: async () => {
        // Migration logic will be implemented by MigrationRunner
        throw new Error('Migration up() method should be implemented by MigrationRunner');
      },
      down: async () => {
        // Rollback logic will be implemented by MigrationRunner
        throw new Error('Migration down() method should be implemented by MigrationRunner');
      }
    };
  }

  getOperations(): MigrationOperation[] {
    return [...this.operations];
  }
}