import type { GoogleSheetsAdapter } from '../adapters/GoogleSheetsAdapter.js';
import type { PostgreSQLAdapter } from '../adapters/PostgreSQLAdapter.js';
import type { TableSchema, ModelBase, SyncOptions } from '../types.js';

export interface SyncConflict {
  id: string | number;
  sheetsData: any;
  pgData: any;
  conflictFields: string[];
}

export interface SyncResult {
  synced: number;
  conflicts: SyncConflict[];
  errors: string[];
}

export class SyncManager {
  constructor(
    private sheetsAdapter: GoogleSheetsAdapter,
    private pgAdapter?: PostgreSQLAdapter
  ) {}

  async syncTable(schema: TableSchema, options: SyncOptions = {}): Promise<SyncResult> {
    if (!this.pgAdapter) {
      throw new Error('PostgreSQL adapter not configured');
    }

    const direction = options.direction || 'bidirectional';
    const conflictResolution = options.conflictResolution || 'error';

    switch (direction) {
      case 'sheets-to-pg':
        return await this.syncSheetsToPg(schema, conflictResolution);
      case 'pg-to-sheets':
        return await this.syncPgToSheets(schema, conflictResolution);
      case 'bidirectional':
        return await this.syncBidirectional(schema, conflictResolution);
      default:
        throw new Error(`Invalid sync direction: ${direction}`);
    }
  }

  async syncRecord(schema: TableSchema, record: ModelBase, direction: 'sheets-to-pg' | 'pg-to-sheets'): Promise<void> {
    if (!this.pgAdapter) {
      throw new Error('PostgreSQL adapter not configured');
    }

    try {
      if (direction === 'sheets-to-pg') {
        await this.pgAdapter.upsert(schema, record);
      } else {
        // For pg-to-sheets, we need to find the record in sheets and update it
        const existing = await this.sheetsAdapter.query({
          type: 'select',
          table: schema.sheetName,
          columns: ['*'],
          where: { [schema.primaryKey]: record.id }
        });

        if (existing.length > 0) {
          await this.sheetsAdapter.update(schema, record.id!, record);
        } else {
          await this.sheetsAdapter.insert(schema, record);
        }
      }
    } catch (error) {
      console.error(`Error syncing record ${record.id}:`, error);
      throw error;
    }
  }

  async deleteRecord(schema: TableSchema, id: string | number): Promise<void> {
    if (!this.pgAdapter) {
      throw new Error('PostgreSQL adapter not configured');
    }

    await this.pgAdapter.delete(schema, id);
  }

  private async syncSheetsToPg(schema: TableSchema, conflictResolution: string): Promise<SyncResult> {
    if (!this.pgAdapter) {
      throw new Error('PostgreSQL adapter not configured');
    }

    const result: SyncResult = { synced: 0, conflicts: [], errors: [] };

    try {
      // Get all data from sheets
      const sheetsData = await this.sheetsAdapter.getAllData(schema.sheetName);
      if (sheetsData.length === 0) {
        return result;
      }

      const headers = sheetsData[0] as string[];
      const rows = sheetsData.slice(1);

      for (const row of rows) {
        try {
          const record = this.rowToRecord(headers, row, schema);
          
          if (conflictResolution === 'sheets-wins') {
            await this.pgAdapter.upsert(schema, record);
            result.synced++;
          } else {
            // Check for conflicts
            const existing = await this.pgAdapter.findOne(schema, record.id!);
            
            if (existing) {
              const conflicts = this.findConflicts(record, existing, schema);
              if (conflicts.length > 0) {
                result.conflicts.push({
                  id: record.id!,
                  sheetsData: record,
                  pgData: existing,
                  conflictFields: conflicts
                });
                
                if (conflictResolution === 'error') {
                  continue; // Skip this record
                }
              }
            }
            
            await this.pgAdapter.upsert(schema, record);
            result.synced++;
          }
        } catch (error) {
          result.errors.push(`Error syncing row: ${error}`);
        }
      }
    } catch (error) {
      result.errors.push(`Error in sheets-to-pg sync: ${error}`);
    }

    return result;
  }

  private async syncPgToSheets(schema: TableSchema, conflictResolution: string): Promise<SyncResult> {
    if (!this.pgAdapter) {
      throw new Error('PostgreSQL adapter not configured');
    }

    const result: SyncResult = { synced: 0, conflicts: [], errors: [] };

    try {
      // Get all data from PostgreSQL
      const pgData = await this.pgAdapter.getAllData(schema);
      
      // Clear sheets data (keeping headers)
      await this.sheetsAdapter.createHeaders(schema);

      for (const record of pgData) {
        try {
          await this.sheetsAdapter.insert(schema, record);
          result.synced++;
        } catch (error) {
          result.errors.push(`Error syncing record ${record.id}: ${error}`);
        }
      }
    } catch (error) {
      result.errors.push(`Error in pg-to-sheets sync: ${error}`);
    }

    return result;
  }

  private async syncBidirectional(schema: TableSchema, conflictResolution: string): Promise<SyncResult> {
    if (!this.pgAdapter) {
      throw new Error('PostgreSQL adapter not configured');
    }

    const result: SyncResult = { synced: 0, conflicts: [], errors: [] };

    try {
      // Get data from both sources
      const sheetsData = await this.sheetsAdapter.getAllData(schema.sheetName);
      const pgData = await this.pgAdapter.getAllData(schema);

      // Convert sheets data to records
      const sheetsRecords = new Map<string | number, any>();
      if (sheetsData.length > 0) {
        const headers = sheetsData[0] as string[];
        const rows = sheetsData.slice(1);
        
        for (const row of rows) {
          const record = this.rowToRecord(headers, row, schema);
          sheetsRecords.set(record.id, record);
        }
      }

      // Convert pg data to map
      const pgRecords = new Map<string | number, any>();
      for (const record of pgData) {
        pgRecords.set(record.id, record);
      }

      // Find records that exist in both, only in sheets, or only in pg
      const allIds = new Set([...sheetsRecords.keys(), ...pgRecords.keys()]);

      for (const id of allIds) {
        const sheetsRecord = sheetsRecords.get(id);
        const pgRecord = pgRecords.get(id);

        try {
          if (sheetsRecord && pgRecord) {
            // Record exists in both - check for conflicts
            const conflicts = this.findConflicts(sheetsRecord, pgRecord, schema);
            
            if (conflicts.length > 0) {
              result.conflicts.push({
                id,
                sheetsData: sheetsRecord,
                pgData: pgRecord,
                conflictFields: conflicts
              });

              if (conflictResolution === 'error') {
                continue;
              }
            }

            // Apply conflict resolution
            let recordToSync = sheetsRecord;
            if (conflictResolution === 'pg-wins') {
              recordToSync = pgRecord;
              await this.sheetsAdapter.update(schema, id, pgRecord);
            } else if (conflictResolution === 'sheets-wins') {
              await this.pgAdapter.upsert(schema, sheetsRecord);
            } else if (conflictResolution === 'merge') {
              recordToSync = this.mergeRecords(sheetsRecord, pgRecord, schema);
              await this.sheetsAdapter.update(schema, id, recordToSync);
              await this.pgAdapter.upsert(schema, recordToSync);
            }
            
            result.synced++;
          } else if (sheetsRecord) {
            // Only in sheets - add to pg
            await this.pgAdapter.upsert(schema, sheetsRecord);
            result.synced++;
          } else if (pgRecord) {
            // Only in pg - add to sheets
            await this.sheetsAdapter.insert(schema, pgRecord);
            result.synced++;
          }
        } catch (error) {
          result.errors.push(`Error syncing record ${id}: ${error}`);
        }
      }
    } catch (error) {
      result.errors.push(`Error in bidirectional sync: ${error}`);
    }

    return result;
  }

  private rowToRecord(headers: string[], row: any[], schema: TableSchema): any {
    const record: any = {};
    
    for (let i = 0; i < headers.length; i++) {
      const header = headers[i];
      const column = schema.columns.find(col => col.name === header);
      if (column && header) {
        record[header] = this.parseValue(row[i], column.type);
      }
    }
    
    return record;
  }

  private parseValue(value: any, type: string): any {
    if (value === '' || value === null || value === undefined) {
      return null;
    }

    switch (type) {
      case 'number':
        return Number(value);
      case 'boolean':
        return value === 'true' || value === 'TRUE' || value === true;
      case 'date':
        return new Date(value);
      case 'json':
        return typeof value === 'string' ? JSON.parse(value) : value;
      default:
        return value;
    }
  }

  private findConflicts(record1: any, record2: any, schema: TableSchema): string[] {
    const conflicts: string[] = [];
    
    for (const column of schema.columns) {
      if (column.name === 'updated_at') continue; // Skip timestamp fields
      
      const val1 = record1[column.name];
      const val2 = record2[column.name];
      
      // Compare values considering type conversions
      if (!this.valuesEqual(val1, val2, column.type)) {
        conflicts.push(column.name);
      }
    }
    
    return conflicts;
  }

  private valuesEqual(val1: any, val2: any, type: string): boolean {
    // Handle null/undefined
    if ((val1 == null) !== (val2 == null)) return false;
    if (val1 == null && val2 == null) return true;
    
    switch (type) {
      case 'date':
        const date1 = val1 instanceof Date ? val1 : new Date(val1);
        const date2 = val2 instanceof Date ? val2 : new Date(val2);
        return date1.getTime() === date2.getTime();
      case 'json':
        return JSON.stringify(val1) === JSON.stringify(val2);
      case 'number':
        return Number(val1) === Number(val2);
      case 'boolean':
        return Boolean(val1) === Boolean(val2);
      default:
        return String(val1) === String(val2);
    }
  }

  private mergeRecords(sheetsRecord: any, pgRecord: any, schema: TableSchema): any {
    const merged = { ...pgRecord };
    
    // Use the latest updated_at timestamp to determine which record is newer
    const sheetsUpdated = sheetsRecord.updated_at ? new Date(sheetsRecord.updated_at) : new Date(0);
    const pgUpdated = pgRecord.updated_at ? new Date(pgRecord.updated_at) : new Date(0);
    
    if (sheetsUpdated > pgUpdated) {
      // Sheets record is newer, use its values
      Object.assign(merged, sheetsRecord);
    }
    
    // Always use the latest timestamp
    merged.updated_at = new Date();
    
    return merged;
  }
}