import type { GoogleSheetsAdapter } from '../adapters/GoogleSheetsAdapter.js';
import type { TableSchema } from '../types.js';

export interface SQLQuery {
  type: 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE' | 'COUNT';
  table: string;
  columns?: string[];
  values?: any[];
  where?: WhereClause[];
  orderBy?: OrderByClause[];
  limit?: number;
  offset?: number;
  set?: Record<string, any>;
}

export interface WhereClause {
  column: string;
  operator: '=' | '!=' | '>' | '<' | '>=' | '<=' | 'LIKE' | 'IN' | 'NOT IN';
  value: any;
  logical?: 'AND' | 'OR';
}

export interface OrderByClause {
  column: string;
  direction: 'ASC' | 'DESC';
}

export class SQLEmulator {
  constructor(
    private sheetsAdapter: GoogleSheetsAdapter,
    private schemas: Map<string, TableSchema>
  ) {}

  async executeSQL(sql: string): Promise<any[]> {
    const query = this.parseSQL(sql);
    return await this.executeQuery(query);
  }

  async executeQuery(query: SQLQuery): Promise<any[]> {
    const schema = this.schemas.get(query.table);
    if (!schema) {
      throw new Error(`Table '${query.table}' not found`);
    }

    switch (query.type) {
      case 'SELECT':
        return await this.executeSelect(query, schema);
      case 'COUNT':
        return await this.executeCount(query, schema);
      case 'INSERT':
        return await this.executeInsert(query, schema);
      case 'UPDATE':
        return await this.executeUpdate(query, schema);
      case 'DELETE':
        return await this.executeDelete(query, schema);
      default:
        throw new Error(`Unsupported query type: ${query.type}`);
    }
  }

  private parseSQL(sql: string): SQLQuery {
    const normalizedSQL = sql.trim().replace(/\s+/g, ' ');
    const upperSQL = normalizedSQL.toUpperCase();

    if (upperSQL.startsWith('SELECT')) {
      return this.parseSelect(normalizedSQL);
    } else if (upperSQL.startsWith('INSERT')) {
      return this.parseInsert(normalizedSQL);
    } else if (upperSQL.startsWith('UPDATE')) {
      return this.parseUpdate(normalizedSQL);
    } else if (upperSQL.startsWith('DELETE')) {
      return this.parseDelete(normalizedSQL);
    } else {
      throw new Error(`Unsupported SQL statement: ${sql}`);
    }
  }

  private parseSelect(sql: string): SQLQuery {
    const query: SQLQuery = { type: 'SELECT', table: '', columns: [] };
    
    // Remove SELECT keyword
    let remaining = sql.substring(6).trim();
    
    // Check for COUNT(*)
    if (remaining.toUpperCase().startsWith('COUNT(')) {
      query.type = 'COUNT';
      const countMatch = remaining.match(/COUNT\(\*?\)\s+FROM\s+(\w+)/i);
      if (countMatch && countMatch[1]) {
        query.table = countMatch[1];
        remaining = remaining.substring(countMatch[0].length).trim();
      } else {
        throw new Error('Invalid COUNT query format');
      }
    } else {
      // Parse columns
      const fromIndex = remaining.toUpperCase().indexOf(' FROM ');
      if (fromIndex === -1) {
        throw new Error('Missing FROM clause');
      }
      
      const columnsStr = remaining.substring(0, fromIndex).trim();
      if (columnsStr === '*') {
        query.columns = ['*'];
      } else {
        query.columns = columnsStr.split(',').map(col => col.trim());
      }
      
      remaining = remaining.substring(fromIndex + 6).trim();
      
      // Parse table name
      const spaceIndex = remaining.indexOf(' ');
      if (spaceIndex === -1) {
        query.table = remaining;
        remaining = '';
      } else {
        query.table = remaining.substring(0, spaceIndex);
        remaining = remaining.substring(spaceIndex).trim();
      }
    }
    
    // Parse WHERE clause
    if (remaining.toUpperCase().startsWith('WHERE ')) {
      const whereEnd = this.findClauseEnd(remaining, ['ORDER BY', 'LIMIT', 'OFFSET']);
      const whereClause = remaining.substring(6, whereEnd).trim();
      query.where = this.parseWhere(whereClause);
      remaining = remaining.substring(whereEnd).trim();
    }
    
    // Parse ORDER BY
    if (remaining.toUpperCase().startsWith('ORDER BY ')) {
      const orderEnd = this.findClauseEnd(remaining, ['LIMIT', 'OFFSET']);
      const orderClause = remaining.substring(9, orderEnd).trim();
      query.orderBy = this.parseOrderBy(orderClause);
      remaining = remaining.substring(orderEnd).trim();
    }
    
    // Parse LIMIT
    if (remaining.toUpperCase().startsWith('LIMIT ')) {
      const limitEnd = this.findClauseEnd(remaining, ['OFFSET']);
      const limitStr = remaining.substring(6, limitEnd).trim();
      query.limit = parseInt(limitStr);
      remaining = remaining.substring(limitEnd).trim();
    }
    
    // Parse OFFSET
    if (remaining.toUpperCase().startsWith('OFFSET ')) {
      const offsetStr = remaining.substring(7).trim();
      query.offset = parseInt(offsetStr);
    }
    
    return query;
  }

  private parseInsert(sql: string): SQLQuery {
    const query: SQLQuery = { type: 'INSERT', table: '', columns: [], values: [] };
    
    // INSERT INTO table (col1, col2) VALUES (val1, val2)
    const match = sql.match(/INSERT\s+INTO\s+(\w+)\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)/i);
    if (!match) {
      throw new Error('Invalid INSERT statement');
    }
    
    query.table = match[1]!;
    query.columns = match[2]!.split(',').map(col => col.trim());
    query.values = this.parseValues(match[3]!);
    
    return query;
  }

  private parseUpdate(sql: string): SQLQuery {
    const query: SQLQuery = { type: 'UPDATE', table: '', set: {} };
    
    // UPDATE table SET col1=val1, col2=val2 WHERE condition
    const match = sql.match(/UPDATE\s+(\w+)\s+SET\s+(.+?)(?:\s+WHERE\s+(.+))?$/i);
    if (!match) {
      throw new Error('Invalid UPDATE statement');
    }
    
    query.table = match[1]!;
    
    // Parse SET clause
    const setClause = match[2]!;
    const setPairs = setClause.split(',');
    query.set = {};
    
    for (const pair of setPairs) {
      const [key, value] = pair.split('=').map(s => s.trim());
      if (key && value) {
        query.set[key] = this.parseValue(value);
      }
    }
    
    // Parse WHERE clause
    if (match[3]) {
      query.where = this.parseWhere(match[3]);
    }
    
    return query;
  }

  private parseDelete(sql: string): SQLQuery {
    const query: SQLQuery = { type: 'DELETE', table: '' };
    
    // DELETE FROM table WHERE condition
    const match = sql.match(/DELETE\s+FROM\s+(\w+)(?:\s+WHERE\s+(.+))?$/i);
    if (!match) {
      throw new Error('Invalid DELETE statement');
    }
    
    query.table = match[1]!;
    
    if (match[2]) {
      query.where = this.parseWhere(match[2]);
    }
    
    return query;
  }

  private parseWhere(whereClause: string): WhereClause[] {
    const clauses: WhereClause[] = [];
    
    // Simple implementation - split by AND/OR
    const parts = whereClause.split(/\s+(AND|OR)\s+/i);
    
    for (let i = 0; i < parts.length; i += 2) {
      const condition = parts[i]?.trim();
      const logical = i + 1 < parts.length ? parts[i + 1]?.toUpperCase() as 'AND' | 'OR' : undefined;
      
      if (condition) {
        const clause = this.parseCondition(condition);
        if (logical) {
          clause.logical = logical;
        }
        
        clauses.push(clause);
      }
    }
    
    return clauses;
  }

  private parseCondition(condition: string): WhereClause {
    // Match different operators
    const operators = ['>=', '<=', '!=', '=', '>', '<', 'LIKE', 'IN', 'NOT IN'];
    
    for (const op of operators) {
      const index = condition.toUpperCase().indexOf(op);
      if (index !== -1) {
        const column = condition.substring(0, index).trim();
        const value = condition.substring(index + op.length).trim();
        
        return {
          column,
          operator: op as any,
          value: this.parseValue(value)
        };
      }
    }
    
    throw new Error(`Invalid condition: ${condition}`);
  }

  private parseOrderBy(orderClause: string): OrderByClause[] {
    return orderClause.split(',').map(clause => {
      const parts = clause.trim().split(/\s+/);
      const column = parts[0];
      if (!column) {
        throw new Error('Invalid ORDER BY clause');
      }
      return {
        column,
        direction: (parts[1]?.toUpperCase() === 'DESC' ? 'DESC' : 'ASC') as 'ASC' | 'DESC'
      };
    });
  }

  private parseValues(valuesStr: string): any[] {
    return valuesStr.split(',').map(val => this.parseValue(val.trim()));
  }

  private parseValue(value: string): any {
    const trimmed = value.trim();
    
    // Remove quotes
    if ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
        (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
      return trimmed.slice(1, -1);
    }
    
    // Parse numbers
    if (!isNaN(Number(trimmed)) && !isNaN(parseFloat(trimmed))) {
      return Number(trimmed);
    }
    
    // Parse booleans
    if (trimmed.toLowerCase() === 'true') return true;
    if (trimmed.toLowerCase() === 'false') return false;
    if (trimmed.toLowerCase() === 'null') return null;
    
    return trimmed;
  }

  private findClauseEnd(sql: string, keywords: string[]): number {
    const upperSQL = sql.toUpperCase();
    let minIndex = sql.length;
    
    for (const keyword of keywords) {
      const index = upperSQL.indexOf(keyword);
      if (index !== -1 && index < minIndex) {
        minIndex = index;
      }
    }
    
    return minIndex;
  }

  private async executeSelect(query: SQLQuery, schema: TableSchema): Promise<any[]> {
    // Convert to sheets query
    const sheetsQuery = {
      type: 'select' as const,
      table: schema.sheetName,
      columns: query.columns || ['*'],
      where: this.convertWhereToRecord(query.where),
      orderBy: query.orderBy?.map(order => 
        order.direction === 'DESC' ? `-${order.column}` : order.column
      ),
      limit: query.limit,
      offset: query.offset
    };

    return await this.sheetsAdapter.query(sheetsQuery);
  }

  private async executeCount(query: SQLQuery, schema: TableSchema): Promise<any[]> {
    const sheetsQuery = {
      type: 'count' as const,
      table: schema.sheetName,
      columns: ['COUNT(*)'],
      where: this.convertWhereToRecord(query.where)
    };

    const result = await this.sheetsAdapter.query(sheetsQuery);
    return [{ count: result.length }];
  }

  private async executeInsert(query: SQLQuery, schema: TableSchema): Promise<any[]> {
    if (!query.columns || !query.values) {
      throw new Error('Invalid INSERT query');
    }

    const record: any = {};
    if (query.columns && query.values) {
      for (let i = 0; i < query.columns.length; i++) {
        const column = query.columns[i];
        if (column) {
          record[column] = query.values[i];
        }
      }
    }

    const result = await this.sheetsAdapter.insert(schema, record);
    return [result];
  }

  private async executeUpdate(query: SQLQuery, schema: TableSchema): Promise<any[]> {
    if (!query.set) {
      throw new Error('Invalid UPDATE query');
    }

    // Find records to update
    const sheetsQuery = {
      type: 'select' as const,
      table: schema.sheetName,
      columns: ['*'],
      where: this.convertWhereToRecord(query.where)
    };

    const records = await this.sheetsAdapter.query(sheetsQuery);
    const updated = [];

    for (const record of records) {
      if (record.id) {
        const updatedRecord = { ...record, ...query.set };
        const result = await this.sheetsAdapter.update(schema, record.id, updatedRecord);
        updated.push(result);
      }
    }

    return updated;
  }

  private async executeDelete(query: SQLQuery, schema: TableSchema): Promise<any[]> {
    // Find records to delete
    const sheetsQuery = {
      type: 'select' as const,
      table: schema.sheetName,
      columns: ['*'],
      where: this.convertWhereToRecord(query.where)
    };

    const records = await this.sheetsAdapter.query(sheetsQuery);
    const deleted = [];

    for (const record of records) {
      if (record.id) {
        const success = await this.sheetsAdapter.delete(schema, record.id);
        if (success) {
          deleted.push(record);
        }
      }
    }

    return deleted;
  }

  private convertWhereToRecord(where?: WhereClause[]): Record<string, any> | undefined {
    if (!where || where.length === 0) {
      return undefined;
    }

    const record: Record<string, any> = {};
    
    // Simple implementation - only handle AND conditions with = operator
    for (const clause of where) {
      if (clause.operator === '=' && (!clause.logical || clause.logical === 'AND')) {
        record[clause.column] = clause.value;
      }
    }

    return Object.keys(record).length > 0 ? record : undefined;
  }
}