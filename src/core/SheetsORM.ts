import { GoogleSheetsAdapter } from '../adapters/GoogleSheetsAdapter.js';
import { PostgreSQLAdapter } from '../adapters/PostgreSQLAdapter.js';
import { SyncManager } from '../sync/SyncManager.js';
import { ModelRegistry } from './ModelRegistry.js';
import { Repository } from './Repository.js';
import { MigrationRunner } from '../migrations/MigrationRunner.js';
import type { SheetsORMConfig, TableSchema, ModelBase } from '../types.js';

export class SheetsORM {
  private config: SheetsORMConfig;
  private sheetsAdapter: GoogleSheetsAdapter;
  private pgAdapter?: PostgreSQLAdapter;
  private syncManager: SyncManager;
  private modelRegistry: ModelRegistry;
  private repositories: Map<string, Repository<any>> = new Map();

  constructor(config: SheetsORMConfig) {
    this.config = config;
    this.sheetsAdapter = new GoogleSheetsAdapter(config.googleSheets);
    
    if (config.postgresql) {
      this.pgAdapter = new PostgreSQLAdapter(config.postgresql);
    }
    
    this.syncManager = new SyncManager(this.sheetsAdapter, this.pgAdapter);
    this.modelRegistry = new ModelRegistry();
  }

  async connect(): Promise<void> {
    await this.sheetsAdapter.connect();
    if (this.pgAdapter) {
      await this.pgAdapter.connect();
    }
  }

  async disconnect(): Promise<void> {
    await this.sheetsAdapter.disconnect();
    if (this.pgAdapter) {
      await this.pgAdapter.disconnect();
    }
  }

  defineModel<T extends ModelBase>(schema: TableSchema): Repository<T> {
    this.modelRegistry.register(schema);
    
    if (!this.repositories.has(schema.name)) {
      const repository = new Repository<T>(
        schema,
        this.sheetsAdapter,
        this.pgAdapter,
        this.syncManager
      );
      this.repositories.set(schema.name, repository);
    }
    
    return this.repositories.get(schema.name)!;
  }

  getRepository<T extends ModelBase>(modelName: string): Repository<T> {
    const repository = this.repositories.get(modelName);
    if (!repository) {
      throw new Error(`Repository for model '${modelName}' not found. Make sure to define the model first.`);
    }
    return repository;
  }

  async syncAll(direction?: 'sheets-to-pg' | 'pg-to-sheets' | 'bidirectional'): Promise<void> {
    const syncDirection = direction || this.config.syncDirection;
    
    for (const [modelName, repository] of this.repositories) {
      await repository.sync({ direction: syncDirection });
    }
  }

  async createTablesInPostgreSQL(): Promise<void> {
    if (!this.pgAdapter) {
      throw new Error('PostgreSQL adapter not configured');
    }

    for (const schema of this.modelRegistry.getSchemas()) {
      await this.pgAdapter.createTable(schema);
    }
  }

  async createSheetsHeaders(): Promise<void> {
    for (const schema of this.modelRegistry.getSchemas()) {
      await this.sheetsAdapter.createHeaders(schema);
    }
  }

  getMigrationRunner() {
    return new MigrationRunner(this.sheetsAdapter, this.pgAdapter, this.modelRegistry.getSchemasMap());
  }

  getSheetsAdapter() {
    return this.sheetsAdapter;
  }

  getSchemas() {
    return this.modelRegistry.getSchemasMap();
  }
}