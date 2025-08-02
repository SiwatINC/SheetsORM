import { Client } from 'pg';
import type { TableSchema, ModelBase, ColumnDefinition } from '../types.js';

export interface PostgreSQLConfig {
  connectionString: string;
  syncEnabled: boolean;
}

export class PostgreSQLAdapter {
  private client?: Client;

  constructor(private config: PostgreSQLConfig) {}

  async connect(): Promise<void> {
    this.client = new Client({
      connectionString: this.config.connectionString,
    });
    
    await this.client.connect();
  }

  async disconnect(): Promise<void> {
    if (this.client) {
      await this.client.end();
      this.client = undefined;
    }
  }

  async createTable(schema: TableSchema): Promise<void> {
    if (!this.client) {
      throw new Error('Not connected to PostgreSQL');
    }

    const columns = schema.columns.map(col => this.columnToSql(col)).join(', ');
    const constraints = this.generateConstraints(schema);
    
    const sql = `
      CREATE TABLE IF NOT EXISTS "${schema.name}" (
        ${columns}${constraints ? ', ' + constraints : ''}
      );
    `;

    await this.client.query(sql);
    
    // Create indexes
    if (schema.indexes) {
      for (const indexColumn of schema.indexes) {
        const indexName = `idx_${schema.name}_${indexColumn}`;
        await this.client.query(`
          CREATE INDEX IF NOT EXISTS "${indexName}" 
          ON "${schema.name}" ("${indexColumn}");
        `);
      }
    }
  }

  async insert<T extends ModelBase>(schema: TableSchema, record: T): Promise<T> {
    if (!this.client) {
      throw new Error('Not connected to PostgreSQL');
    }

    const columns = schema.columns.map(col => `"${col.name}"`).join(', ');
    const placeholders = schema.columns.map((_, i) => `$${i + 1}`).join(', ');
    const values = schema.columns.map(col => this.serializeValue(record[col.name as keyof T], col));

    const sql = `
      INSERT INTO "${schema.name}" (${columns})
      VALUES (${placeholders})
      RETURNING *;
    `;

    const result = await this.client.query(sql, values);
    return this.deserializeRow<T>(result.rows[0], schema);
  }

  async update<T extends ModelBase>(schema: TableSchema, id: string | number, record: T): Promise<T> {
    if (!this.client) {
      throw new Error('Not connected to PostgreSQL');
    }

    const setClause = schema.columns
      .filter(col => col.name !== schema.primaryKey)
      .map((col, i) => `"${col.name}" = $${i + 1}`)
      .join(', ');
    
    const values = schema.columns
      .filter(col => col.name !== schema.primaryKey)
      .map(col => this.serializeValue(record[col.name as keyof T], col));
    
    values.push(id);

    const sql = `
      UPDATE "${schema.name}"
      SET ${setClause}
      WHERE "${schema.primaryKey}" = $${values.length}
      RETURNING *;
    `;

    const result = await this.client.query(sql, values);
    if (result.rows.length === 0) {
      throw new Error(`Record with id ${id} not found`);
    }
    
    return this.deserializeRow<T>(result.rows[0], schema);
  }

  async delete(schema: TableSchema, id: string | number): Promise<boolean> {
    if (!this.client) {
      throw new Error('Not connected to PostgreSQL');
    }

    const sql = `
      DELETE FROM "${schema.name}"
      WHERE "${schema.primaryKey}" = $1;
    `;

    const result = await this.client.query(sql, [id]);
    return result.rowCount !== null && result.rowCount > 0;
  }

  async find<T extends ModelBase>(schema: TableSchema, where?: Record<string, any>): Promise<T[]> {
    if (!this.client) {
      throw new Error('Not connected to PostgreSQL');
    }

    let sql = `SELECT * FROM "${schema.name}"`;
    const values: any[] = [];

    if (where && Object.keys(where).length > 0) {
      const conditions = Object.entries(where).map(([key, value], i) => {
        values.push(value);
        return `"${key}" = $${i + 1}`;
      });
      sql += ` WHERE ${conditions.join(' AND ')}`;
    }

    const result = await this.client.query(sql, values);
    return result.rows.map(row => this.deserializeRow<T>(row, schema));
  }

  async findOne<T extends ModelBase>(schema: TableSchema, id: string | number): Promise<T | null> {
    if (!this.client) {
      throw new Error('Not connected to PostgreSQL');
    }

    const sql = `
      SELECT * FROM "${schema.name}"
      WHERE "${schema.primaryKey}" = $1
      LIMIT 1;
    `;

    const result = await this.client.query(sql, [id]);
    if (result.rows.length === 0) {
      return null;
    }
    
    return this.deserializeRow<T>(result.rows[0], schema);
  }

  async count(schema: TableSchema, where?: Record<string, any>): Promise<number> {
    if (!this.client) {
      throw new Error('Not connected to PostgreSQL');
    }

    let sql = `SELECT COUNT(*) FROM "${schema.name}"`;
    const values: any[] = [];

    if (where && Object.keys(where).length > 0) {
      const conditions = Object.entries(where).map(([key, value], i) => {
        values.push(value);
        return `"${key}" = $${i + 1}`;
      });
      sql += ` WHERE ${conditions.join(' AND ')}`;
    }

    const result = await this.client.query(sql, values);
    return parseInt(result.rows[0].count);
  }

  async getAllData(schema: TableSchema): Promise<any[]> {
    if (!this.client) {
      throw new Error('Not connected to PostgreSQL');
    }

    const sql = `SELECT * FROM "${schema.name}" ORDER BY "${schema.primaryKey}"`;
    const result = await this.client.query(sql);
    return result.rows.map(row => this.deserializeRow(row, schema));
  }

  async truncateTable(schema: TableSchema): Promise<void> {
    if (!this.client) {
      throw new Error('Not connected to PostgreSQL');
    }

    await this.client.query(`TRUNCATE TABLE "${schema.name}" RESTART IDENTITY`);
  }

  async upsert<T extends ModelBase>(schema: TableSchema, record: T): Promise<T> {
    if (!this.client) {
      throw new Error('Not connected to PostgreSQL');
    }

    const columns = schema.columns.map(col => `"${col.name}"`).join(', ');
    const placeholders = schema.columns.map((_, i) => `$${i + 1}`).join(', ');
    const updateSet = schema.columns
      .filter(col => col.name !== schema.primaryKey)
      .map(col => `"${col.name}" = EXCLUDED."${col.name}"`)
      .join(', ');
    
    const values = schema.columns.map(col => this.serializeValue(record[col.name as keyof T], col));

    const sql = `
      INSERT INTO "${schema.name}" (${columns})
      VALUES (${placeholders})
      ON CONFLICT ("${schema.primaryKey}")
      DO UPDATE SET ${updateSet}
      RETURNING *;
    `;

    const result = await this.client.query(sql, values);
    return this.deserializeRow<T>(result.rows[0], schema);
  }

  private columnToSql(column: ColumnDefinition): string {
    let sql = `"${column.name}" `;
    
    switch (column.type) {
      case 'string':
        sql += 'TEXT';
        break;
      case 'number':
        sql += 'NUMERIC';
        break;
      case 'boolean':
        sql += 'BOOLEAN';
        break;
      case 'date':
        sql += 'TIMESTAMP WITH TIME ZONE';
        break;
      case 'json':
        sql += 'JSONB';
        break;
      default:
        sql += 'TEXT';
    }

    if (column.required) {
      sql += ' NOT NULL';
    }

    if (column.defaultValue !== undefined) {
      sql += ` DEFAULT ${this.formatDefaultValue(column.defaultValue, column.type)}`;
    }

    return sql;
  }

  private generateConstraints(schema: TableSchema): string {
    const constraints: string[] = [];
    
    // Primary key constraint
    constraints.push(`PRIMARY KEY ("${schema.primaryKey}")`);
    
    // Unique constraints
    const uniqueColumns = schema.columns.filter(col => col.unique && col.name !== schema.primaryKey);
    for (const column of uniqueColumns) {
      constraints.push(`UNIQUE ("${column.name}")`);
    }
    
    return constraints.join(', ');
  }

  private formatDefaultValue(value: any, type: string): string {
    if (value === null) return 'NULL';
    
    switch (type) {
      case 'string':
        return `'${value.toString().replace(/'/g, "''")}'`;
      case 'number':
        return value.toString();
      case 'boolean':
        return value ? 'TRUE' : 'FALSE';
      case 'date':
        return `'${new Date(value).toISOString()}'`;
      case 'json':
        return `'${JSON.stringify(value)}'::jsonb`;
      default:
        return `'${value.toString().replace(/'/g, "''")}'`;
    }
  }

  private serializeValue(value: any, column: ColumnDefinition): any {
    if (value === null || value === undefined) {
      return null;
    }

    switch (column.type) {
      case 'date':
        return value instanceof Date ? value : new Date(value);
      case 'json':
        return typeof value === 'string' ? JSON.parse(value) : value;
      case 'boolean':
        return Boolean(value);
      case 'number':
        return Number(value);
      default:
        return value;
    }
  }

  private deserializeRow<T>(row: any, schema: TableSchema): T {
    const result: any = {};
    
    for (const column of schema.columns) {
      const value = row[column.name];
      
      if (value === null || value === undefined) {
        result[column.name] = null;
        continue;
      }

      switch (column.type) {
        case 'date':
          result[column.name] = new Date(value);
          break;
        case 'json':
          result[column.name] = value;
          break;
        default:
          result[column.name] = value;
      }
    }
    
    return result as T;
  }
}