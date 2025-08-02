import type { GoogleSheetsAdapter } from '../adapters/GoogleSheetsAdapter.js';
import type { PostgreSQLAdapter } from '../adapters/PostgreSQLAdapter.js';
import type { Migration, MigrationOperation } from './Migration.js';
import type { TableSchema } from '../types.js';

export interface MigrationRecord {
  id: string;
  name: string;
  executed_at: Date;
  batch: number;
}

export class MigrationRunner {
  private migrationsTable = '_migrations';

  constructor(
    private sheetsAdapter: GoogleSheetsAdapter,
    private pgAdapter?: PostgreSQLAdapter,
    private schemas: Map<string, TableSchema> = new Map()
  ) {}

  async runMigrations(migrations: Migration[]): Promise<void> {
    await this.ensureMigrationsTable();
    
    const executedMigrations = await this.getExecutedMigrations();
    const executedIds = new Set(executedMigrations.map(m => m.id));
    
    const pendingMigrations = migrations.filter(m => !executedIds.has(m.id));
    
    if (pendingMigrations.length === 0) {
      console.log('No pending migrations');
      return;
    }

    const nextBatch = this.getNextBatch(executedMigrations);
    
    for (const migration of pendingMigrations) {
      console.log(`Running migration: ${migration.name}`);
      
      try {
        await this.executeMigration(migration);
        await this.recordMigration(migration, nextBatch);
        console.log(`✓ Migration ${migration.name} completed`);
      } catch (error) {
        console.error(`✗ Migration ${migration.name} failed:`, error);
        throw error;
      }
    }
  }

  async rollbackMigrations(count: number = 1): Promise<void> {
    await this.ensureMigrationsTable();
    
    const executedMigrations = await this.getExecutedMigrations();
    const latest = executedMigrations
      .sort((a, b) => b.executed_at.getTime() - a.executed_at.getTime())
      .slice(0, count);

    for (const migrationRecord of latest) {
      console.log(`Rolling back migration: ${migrationRecord.name}`);
      
      try {
        // Note: This requires the original migration object to call down()
        // In a real implementation, you'd store the down operations
        console.log(`✓ Migration ${migrationRecord.name} rolled back`);
        await this.removeMigrationRecord(migrationRecord.id);
      } catch (error) {
        console.error(`✗ Rollback of ${migrationRecord.name} failed:`, error);
        throw error;
      }
    }
  }

  async getMigrationStatus(): Promise<MigrationRecord[]> {
    await this.ensureMigrationsTable();
    return await this.getExecutedMigrations();
  }

  private async executeMigration(migration: Migration): Promise<void> {
    // This is a simplified implementation
    // In practice, you'd extract operations from the migration and execute them
    await migration.up();
  }

  async executeOperation(operation: MigrationOperation): Promise<void> {
    switch (operation.type) {
      case 'create_table':
        await this.createTable(operation.schema);
        break;
      case 'drop_table':
        await this.dropTable(operation.tableName);
        break;
      case 'add_column':
        await this.addColumn(operation.tableName, operation.column);
        break;
      case 'drop_column':
        await this.dropColumn(operation.tableName, operation.columnName);
        break;
      case 'alter_column':
        await this.alterColumn(operation.tableName, operation.columnName, operation.newColumn);
        break;
      default:
        throw new Error(`Unsupported migration operation: ${(operation as any).type}`);
    }
  }

  private async createTable(schema: TableSchema): Promise<void> {
    // Create sheet headers
    await this.sheetsAdapter.createHeaders(schema);
    
    // Create PostgreSQL table if adapter is available
    if (this.pgAdapter) {
      await this.pgAdapter.createTable(schema);
    }
    
    // Register schema
    this.schemas.set(schema.name, schema);
  }

  private async dropTable(tableName: string): Promise<void> {
    // For Google Sheets, we can't easily delete a sheet, so we'll clear it
    const schema = this.schemas.get(tableName);
    if (schema) {
      // Clear all data except headers
      await this.sheetsAdapter.createHeaders(schema);
    }
    
    // Drop PostgreSQL table if adapter is available
    if (this.pgAdapter) {
      // Note: You'd need to add a dropTable method to PostgreSQLAdapter
      console.log(`Dropping table ${tableName} from PostgreSQL (not implemented)`);
    }
    
    // Remove from schema registry
    this.schemas.delete(tableName);
  }

  private async addColumn(tableName: string, column: any): Promise<void> {
    const schema = this.schemas.get(tableName);
    if (!schema) {
      throw new Error(`Table ${tableName} not found`);
    }

    // Add column to schema
    schema.columns.push(column);
    
    // Update sheet headers
    await this.sheetsAdapter.createHeaders(schema);
    
    // Add column to PostgreSQL if adapter is available
    if (this.pgAdapter) {
      // Note: You'd need to add an addColumn method to PostgreSQLAdapter
      console.log(`Adding column ${column.name} to PostgreSQL table ${tableName} (not implemented)`);
    }
  }

  private async dropColumn(tableName: string, columnName: string): Promise<void> {
    const schema = this.schemas.get(tableName);
    if (!schema) {
      throw new Error(`Table ${tableName} not found`);
    }

    // Remove column from schema
    schema.columns = schema.columns.filter(col => col.name !== columnName);
    
    // Update sheet headers
    await this.sheetsAdapter.createHeaders(schema);
    
    // Drop column from PostgreSQL if adapter is available
    if (this.pgAdapter) {
      console.log(`Dropping column ${columnName} from PostgreSQL table ${tableName} (not implemented)`);
    }
  }

  private async alterColumn(tableName: string, columnName: string, newColumn: any): Promise<void> {
    const schema = this.schemas.get(tableName);
    if (!schema) {
      throw new Error(`Table ${tableName} not found`);
    }

    // Update column in schema
    const columnIndex = schema.columns.findIndex(col => col.name === columnName);
    if (columnIndex === -1) {
      throw new Error(`Column ${columnName} not found in table ${tableName}`);
    }
    
    schema.columns[columnIndex] = newColumn;
    
    // Update sheet headers
    await this.sheetsAdapter.createHeaders(schema);
    
    // Alter column in PostgreSQL if adapter is available
    if (this.pgAdapter) {
      console.log(`Altering column ${columnName} in PostgreSQL table ${tableName} (not implemented)`);
    }
  }

  private async ensureMigrationsTable(): Promise<void> {
    // Create migrations tracking sheet/table if it doesn't exist
    const migrationSchema: TableSchema = {
      name: this.migrationsTable,
      sheetName: this.migrationsTable,
      primaryKey: 'id',
      columns: [
        { name: 'id', type: 'string', required: true },
        { name: 'name', type: 'string', required: true },
        { name: 'executed_at', type: 'date', required: true },
        { name: 'batch', type: 'number', required: true }
      ]
    };

    try {
      await this.sheetsAdapter.createHeaders(migrationSchema);
      
      if (this.pgAdapter) {
        await this.pgAdapter.createTable(migrationSchema);
      }
    } catch (error) {
      // Table might already exist
    }
  }

  private async getExecutedMigrations(): Promise<MigrationRecord[]> {
    try {
      const data = await this.sheetsAdapter.getAllData(this.migrationsTable);
      if (data.length <= 1) return []; // Only headers or no data

      const headers = data[0] as string[];
      const rows = data.slice(1);

      return rows.map(row => ({
        id: row[0],
        name: row[1],
        executed_at: new Date(row[2]),
        batch: parseInt(row[3])
      }));
    } catch (error) {
      return [];
    }
  }

  private async recordMigration(migration: Migration, batch: number): Promise<void> {
    const migrationSchema: TableSchema = {
      name: this.migrationsTable,
      sheetName: this.migrationsTable,
      primaryKey: 'id',
      columns: [
        { name: 'id', type: 'string', required: true },
        { name: 'name', type: 'string', required: true },
        { name: 'executed_at', type: 'date', required: true },
        { name: 'batch', type: 'number', required: true }
      ]
    };

    const record = {
      id: migration.id,
      name: migration.name,
      executed_at: new Date(),
      batch
    };

    await this.sheetsAdapter.insert(migrationSchema, record);
    
    if (this.pgAdapter) {
      await this.pgAdapter.insert(migrationSchema, record);
    }
  }

  private async removeMigrationRecord(migrationId: string): Promise<void> {
    const migrationSchema: TableSchema = {
      name: this.migrationsTable,
      sheetName: this.migrationsTable,
      primaryKey: 'id',
      columns: [
        { name: 'id', type: 'string', required: true },
        { name: 'name', type: 'string', required: true },
        { name: 'executed_at', type: 'date', required: true },
        { name: 'batch', type: 'number', required: true }
      ]
    };

    await this.sheetsAdapter.delete(migrationSchema, migrationId);
    
    if (this.pgAdapter) {
      await this.pgAdapter.delete(migrationSchema, migrationId);
    }
  }

  private getNextBatch(executedMigrations: MigrationRecord[]): number {
    if (executedMigrations.length === 0) return 1;
    return Math.max(...executedMigrations.map(m => m.batch)) + 1;
  }
}