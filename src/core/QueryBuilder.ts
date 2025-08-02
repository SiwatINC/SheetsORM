import type { TableSchema } from '../types.js';

export interface Query {
  type: 'select' | 'count';
  table: string;
  columns: string[];
  where?: Record<string, any>;
  orderBy?: string[];
  limit?: number;
  offset?: number;
}

export class QueryBuilder {
  private query: Query;

  constructor(private schema: TableSchema) {
    this.query = {
      type: 'select',
      table: schema.sheetName,
      columns: ['*'],
    };
  }

  select(columns?: string[]): this {
    if (columns && columns.length > 0) {
      this.query.columns = columns;
    } else {
      this.query.columns = this.schema.columns.map(col => col.name);
    }
    return this;
  }

  count(): this {
    this.query.type = 'count';
    this.query.columns = ['COUNT(*)'];
    return this;
  }

  where(conditions?: Record<string, any>): this {
    if (conditions) {
      this.query.where = { ...this.query.where, ...conditions };
    }
    return this;
  }

  orderBy(columns: string | string[]): this {
    this.query.orderBy = Array.isArray(columns) ? columns : [columns];
    return this;
  }

  limit(count: number): this {
    this.query.limit = count;
    return this;
  }

  offset(count: number): this {
    this.query.offset = count;
    return this;
  }

  build(): Query {
    return { ...this.query };
  }

  // Convert to Google Sheets formula/range
  toSheetsQuery(): string {
    const { table, columns, where, orderBy, limit, offset } = this.query;
    
    let formula = `=QUERY(${table}!A:Z, "`;
    
    if (this.query.type === 'count') {
      formula += 'SELECT COUNT(A)';
    } else {
      formula += `SELECT ${columns.join(', ')}`;
    }
    
    if (where && Object.keys(where).length > 0) {
      const conditions = Object.entries(where)
        .map(([key, value]) => {
          const colIndex = this.getColumnIndex(key);
          if (typeof value === 'string') {
            return `${colIndex} = '${value}'`;
          }
          return `${colIndex} = ${value}`;
        })
        .join(' AND ');
      formula += ` WHERE ${conditions}`;
    }
    
    if (orderBy && orderBy.length > 0) {
      const orderCols = orderBy.map(col => this.getColumnIndex(col)).join(', ');
      formula += ` ORDER BY ${orderCols}`;
    }
    
    if (limit) {
      formula += ` LIMIT ${limit}`;
    }
    
    if (offset) {
      formula += ` OFFSET ${offset}`;
    }
    
    formula += '")';
    return formula;
  }

  private getColumnIndex(columnName: string): string {
    const index = this.schema.columns.findIndex(col => col.name === columnName);
    if (index === -1) {
      throw new Error(`Column '${columnName}' not found in schema`);
    }
    // Convert to Excel-style column letter (A, B, C, etc.)
    return String.fromCharCode(65 + index);
  }
}