// Core exports
export { SheetsORM } from './src/core/SheetsORM.js';
export { Repository } from './src/core/Repository.js';
export { QueryBuilder } from './src/core/QueryBuilder.js';
export { ModelRegistry } from './src/core/ModelRegistry.js';

// Types
export type {
  SheetsORMConfig,
  TableSchema,
  ColumnDefinition,
  QueryOptions,
  SyncOptions,
  ModelBase,
  CreateInput,
  UpdateInput,
  Repository as RepositoryInterface
} from './src/types.js';

// Adapters
export { GoogleSheetsAdapter } from './src/adapters/GoogleSheetsAdapter.js';
export { PostgreSQLAdapter } from './src/adapters/PostgreSQLAdapter.js';
export type { GoogleSheetsConfig } from './src/adapters/GoogleSheetsAdapter.js';
export type { PostgreSQLConfig } from './src/adapters/PostgreSQLAdapter.js';

// Sync
export { SyncManager } from './src/sync/SyncManager.js';
export type { SyncConflict, SyncResult } from './src/sync/SyncManager.js';

// SQL Emulation
export { SQLEmulator } from './src/sql/SQLEmulator.js';
export type { SQLQuery, WhereClause, OrderByClause } from './src/sql/SQLEmulator.js';

// Migrations
export { MigrationBuilder } from './src/migrations/Migration.js';
export { MigrationRunner } from './src/migrations/MigrationRunner.js';
export type { 
  Migration as MigrationInterface,
  MigrationOperation,
  CreateTableMigration,
  DropTableMigration,
  AddColumnMigration,
  DropColumnMigration,
  AlterColumnMigration
} from './src/migrations/Migration.js';

export type { MigrationRecord } from './src/migrations/MigrationRunner.js';

// Relationships
export {
  Relationship,
  HasOne,
  HasMany,
  BelongsTo,
  BelongsToMany,
  RelationshipManager
} from './src/relationships/Relationship.js';
export type { RelationshipOptions } from './src/relationships/Relationship.js';

// Validation
export { z } from 'zod';

// Example usage demonstration
console.log('SheetsORM - Google Sheets as a Database with PostgreSQL sync');
console.log('For documentation and examples, visit: https://github.com/your-repo/sheetsorm');