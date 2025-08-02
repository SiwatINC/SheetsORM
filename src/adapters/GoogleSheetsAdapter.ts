import { google } from 'googleapis';
import type { sheets_v4 } from 'googleapis';
import type { TableSchema, ModelBase } from '../types.js';
import type { Query } from '../core/QueryBuilder.js';

export interface GoogleSheetsConfig {
  credentials: any;
  spreadsheetId: string;
}

export class GoogleSheetsAdapter {
  private sheets?: sheets_v4.Sheets;
  private spreadsheetId: string;

  constructor(private config: GoogleSheetsConfig) {
    this.spreadsheetId = config.spreadsheetId;
  }

  async connect(): Promise<void> {
    const auth = new google.auth.GoogleAuth({
      credentials: this.config.credentials,
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    });

    this.sheets = google.sheets({ version: 'v4', auth });
    
    // Test connection
    await this.sheets.spreadsheets.get({
      spreadsheetId: this.spreadsheetId,
    });
  }

  async disconnect(): Promise<void> {
    this.sheets = undefined;
  }

  async createHeaders(schema: TableSchema): Promise<void> {
    if (!this.sheets) {
      throw new Error('Not connected to Google Sheets');
    }

    const headers = schema.columns.map(col => col.name);
    
    try {
      // Try to get the sheet first
      await this.sheets.spreadsheets.values.get({
        spreadsheetId: this.spreadsheetId,
        range: `${schema.sheetName}!A1:A1`,
      });
    } catch (error) {
      // Sheet doesn't exist, create it
      await this.sheets.spreadsheets.batchUpdate({
        spreadsheetId: this.spreadsheetId,
        requestBody: {
          requests: [{
            addSheet: {
              properties: {
                title: schema.sheetName,
              },
            },
          }],
        },
      });
    }

    // Set headers
    await this.sheets.spreadsheets.values.update({
      spreadsheetId: this.spreadsheetId,
      range: `${schema.sheetName}!A1`,
      valueInputOption: 'RAW',
      requestBody: {
        values: [headers],
      },
    });
  }

  async query<T extends ModelBase>(query: Query): Promise<T[]> {
    if (!this.sheets) {
      throw new Error('Not connected to Google Sheets');
    }

    const range = this.buildRange(query);
    
    const response = await this.sheets.spreadsheets.values.get({
      spreadsheetId: this.spreadsheetId,
      range,
    });

    const rows = response.data.values || [];
    if (rows.length === 0) {
      return [];
    }

    // First row contains headers
    const headers = rows[0] as string[];
    const data = rows.slice(1);

    return this.parseRows<T>(headers, data, query);
  }

  async insert<T extends ModelBase>(schema: TableSchema, record: T): Promise<T> {
    if (!this.sheets) {
      throw new Error('Not connected to Google Sheets');
    }

    // Get next available row
    const nextRow = await this.getNextRow(schema.sheetName);
    
    // Generate ID if not provided
    if (!record.id) {
      (record as any).id = this.generateId();
    }

    const values = this.recordToValues(schema, record);
    
    await this.sheets.spreadsheets.values.update({
      spreadsheetId: this.spreadsheetId,
      range: `${schema.sheetName}!A${nextRow}`,
      valueInputOption: 'RAW',
      requestBody: {
        values: [values],
      },
    });

    return record;
  }

  async update<T extends ModelBase>(schema: TableSchema, id: string | number, record: T): Promise<T> {
    if (!this.sheets) {
      throw new Error('Not connected to Google Sheets');
    }

    const row = await this.findRowById(schema, id);
    if (row === -1) {
      throw new Error(`Record with id ${id} not found`);
    }

    const values = this.recordToValues(schema, record);
    
    await this.sheets.spreadsheets.values.update({
      spreadsheetId: this.spreadsheetId,
      range: `${schema.sheetName}!A${row}`,
      valueInputOption: 'RAW',
      requestBody: {
        values: [values],
      },
    });

    return record;
  }

  async delete(schema: TableSchema, id: string | number): Promise<boolean> {
    if (!this.sheets) {
      throw new Error('Not connected to Google Sheets');
    }

    const row = await this.findRowById(schema, id);
    if (row === -1) {
      return false;
    }

    // Get sheet ID
    const spreadsheet = await this.sheets.spreadsheets.get({
      spreadsheetId: this.spreadsheetId,
    });

    const sheet = spreadsheet.data.sheets?.find(s => s.properties?.title === schema.sheetName);
    if (!sheet?.properties?.sheetId) {
      throw new Error(`Sheet '${schema.sheetName}' not found`);
    }

    await this.sheets.spreadsheets.batchUpdate({
      spreadsheetId: this.spreadsheetId,
      requestBody: {
        requests: [{
          deleteDimension: {
            range: {
              sheetId: sheet.properties.sheetId,
              dimension: 'ROWS',
              startIndex: row - 1, // 0-indexed
              endIndex: row,
            },
          },
        }],
      },
    });

    return true;
  }

  async getAllData(sheetName: string): Promise<any[][]> {
    if (!this.sheets) {
      throw new Error('Not connected to Google Sheets');
    }

    const response = await this.sheets.spreadsheets.values.get({
      spreadsheetId: this.spreadsheetId,
      range: `${sheetName}!A:Z`,
    });

    return response.data.values || [];
  }

  private buildRange(query: Query): string {
    const { table, limit, offset } = query;
    
    if (limit || offset) {
      const startRow = (offset || 0) + 2; // +2 because row 1 is headers and sheets are 1-indexed
      const endRow = limit ? startRow + limit - 1 : undefined;
      return endRow ? `${table}!A${startRow}:Z${endRow}` : `${table}!A${startRow}:Z`;
    }
    
    return `${table}!A:Z`;
  }

  private parseRows<T extends ModelBase>(headers: string[], rows: any[][], query: Query): T[] {
    let filteredRows = rows;

    // Apply WHERE conditions
    if (query.where) {
      filteredRows = this.applyWhereConditions(headers, rows, query.where);
    }

    // Apply ORDER BY
    if (query.orderBy && query.orderBy.length > 0) {
      filteredRows = this.applyOrderBy(headers, filteredRows, query.orderBy);
    }

    // Convert to objects
    return filteredRows.map(row => {
      const obj: any = {};
      headers.forEach((header, index) => {
        obj[header] = this.parseValue(row[index]);
      });
      return obj as T;
    });
  }

  private applyWhereConditions(headers: string[], rows: any[][], where: Record<string, any>): any[][] {
    return rows.filter(row => {
      return Object.entries(where).every(([key, value]) => {
        const columnIndex = headers.indexOf(key);
        if (columnIndex === -1) return false;
        
        const cellValue = this.parseValue(row[columnIndex]);
        return cellValue === value;
      });
    });
  }

  private applyOrderBy(headers: string[], rows: any[][], orderBy: string[]): any[][] {
    return rows.sort((a, b) => {
      for (const column of orderBy) {
        const isDesc = column.startsWith('-');
        const columnName = isDesc ? column.slice(1) : column;
        const columnIndex = headers.indexOf(columnName);
        
        if (columnIndex === -1) continue;
        
        const aVal = this.parseValue(a[columnIndex]);
        const bVal = this.parseValue(b[columnIndex]);
        
        let comparison = 0;
        if (aVal < bVal) comparison = -1;
        else if (aVal > bVal) comparison = 1;
        
        if (comparison !== 0) {
          return isDesc ? -comparison : comparison;
        }
      }
      return 0;
    });
  }

  private parseValue(value: any): any {
    if (value === '' || value === undefined || value === null) {
      return null;
    }
    
    // Try to parse as number
    if (typeof value === 'string' && !isNaN(Number(value)) && !isNaN(parseFloat(value))) {
      return Number(value);
    }
    
    // Try to parse as boolean
    if (value === 'true' || value === 'TRUE') return true;
    if (value === 'false' || value === 'FALSE') return false;
    
    // Try to parse as date
    if (typeof value === 'string' && !isNaN(Date.parse(value))) {
      return new Date(value);
    }
    
    return value;
  }

  private recordToValues(schema: TableSchema, record: any): any[] {
    return schema.columns.map(column => {
      const value = record[column.name];
      
      if (value === null || value === undefined) {
        return '';
      }
      
      if (column.type === 'date' && value instanceof Date) {
        return value.toISOString();
      }
      
      if (column.type === 'json') {
        return typeof value === 'string' ? value : JSON.stringify(value);
      }
      
      return value;
    });
  }

  private async getNextRow(sheetName: string): Promise<number> {
    if (!this.sheets) {
      throw new Error('Not connected to Google Sheets');
    }

    const response = await this.sheets.spreadsheets.values.get({
      spreadsheetId: this.spreadsheetId,
      range: `${sheetName}!A:A`,
    });

    const rows = response.data.values || [];
    return rows.length + 1;
  }

  private async findRowById(schema: TableSchema, id: string | number): Promise<number> {
    const pkColumnIndex = schema.columns.findIndex(col => col.name === schema.primaryKey);
    if (pkColumnIndex === -1) {
      throw new Error(`Primary key column '${schema.primaryKey}' not found`);
    }

    const columnLetter = String.fromCharCode(65 + pkColumnIndex); // A, B, C, etc.
    
    if (!this.sheets) {
      throw new Error('Not connected to Google Sheets');
    }

    const response = await this.sheets.spreadsheets.values.get({
      spreadsheetId: this.spreadsheetId,
      range: `${schema.sheetName}!${columnLetter}:${columnLetter}`,
    });

    const values = response.data.values || [];
    
    for (let i = 1; i < values.length; i++) { // Start from 1 to skip header
      const row = values[i];
      if (row && row[0] !== undefined && String(row[0]) === String(id)) {
        return i + 1; // +1 because sheets are 1-indexed
      }
    }
    
    return -1;
  }

  private generateId(): string {
    return `${Date.now()}-${Math.random().toString(36).substring(2)}`;
  }
}