import { test, expect, describe, beforeEach } from 'bun:test';
import { SheetsORM, z } from '../index.js';
import type { ModelBase, TableSchema } from '../index.js';

interface TestUser extends ModelBase {
  id: string;
  name: string;
  email: string;
  age: number;
  active: boolean;
}

const testUserSchema: TableSchema = {
  name: 'test_users',
  sheetName: 'TestUsers',
  primaryKey: 'id',
  columns: [
    { name: 'id', type: 'string', required: true },
    { name: 'name', type: 'string', required: true },
    { 
      name: 'email', 
      type: 'string', 
      required: true, 
      unique: true,
      validation: z.string().email()
    },
    { name: 'age', type: 'number' },
    { name: 'active', type: 'boolean', defaultValue: true },
    { name: 'created_at', type: 'date', required: true },
    { name: 'updated_at', type: 'date', required: true }
  ]
};

describe('SheetsORM Basic Tests', () => {
  let orm: SheetsORM;

  beforeEach(() => {
    // Mock configuration for testing
    orm = new SheetsORM({
      googleSheets: {
        credentials: {
          type: 'service_account',
          project_id: 'test-project',
          private_key_id: 'test-key-id',
          private_key: 'test-private-key',
          client_email: 'test@test-project.iam.gserviceaccount.com',
          client_id: 'test-client-id',
          auth_uri: 'https://accounts.google.com/o/oauth2/auth',
          token_uri: 'https://oauth2.googleapis.com/token'
        },
        spreadsheetId: 'test-spreadsheet-id'
      },
      syncDirection: 'sheets-to-pg'
    });
  });

  test('should create SheetsORM instance', () => {
    expect(orm).toBeDefined();
  });

  test('should define a model', () => {
    const userRepo = orm.defineModel<TestUser>(testUserSchema);
    expect(userRepo).toBeDefined();
  });

  test('should register schema in model registry', () => {
    orm.defineModel<TestUser>(testUserSchema);
    const repository = orm.getRepository<TestUser>('test_users');
    expect(repository).toBeDefined();
  });

  test('should throw error for non-existent repository', () => {
    expect(() => {
      orm.getRepository<TestUser>('non_existent');
    }).toThrow();
  });
});

describe('ModelRegistry Tests', () => {
  test('should validate schema correctly', () => {
    const { ModelRegistry } = require('../src/core/ModelRegistry.js');
    const registry = new ModelRegistry();

    expect(() => {
      registry.register(testUserSchema);
    }).not.toThrow();
  });

  test('should reject invalid schema', () => {
    const { ModelRegistry } = require('../src/core/ModelRegistry.js');
    const registry = new ModelRegistry();

    const invalidSchema = {
      name: '',
      sheetName: 'Test',
      primaryKey: 'id',
      columns: []
    };

    expect(() => {
      registry.register(invalidSchema);
    }).toThrow();
  });
});

describe('QueryBuilder Tests', () => {
  test('should build basic select query', () => {
    const { QueryBuilder } = require('../src/core/QueryBuilder.js');
    const builder = new QueryBuilder(testUserSchema);

    const query = builder
      .select(['name', 'email'])
      .where({ active: true })
      .limit(10)
      .build();

    expect(query.type).toBe('select');
    expect(query.columns).toEqual(['name', 'email']);
    expect(query.where).toEqual({ active: true });
    expect(query.limit).toBe(10);
  });

  test('should build count query', () => {
    const { QueryBuilder } = require('../src/core/QueryBuilder.js');
    const builder = new QueryBuilder(testUserSchema);

    const query = builder
      .count()
      .where({ active: true })
      .build();

    expect(query.type).toBe('count');
    expect(query.where).toEqual({ active: true });
  });

  test('should convert to sheets query format', () => {
    const { QueryBuilder } = require('../src/core/QueryBuilder.js');
    const builder = new QueryBuilder(testUserSchema);

    const sheetsQuery = builder
      .select(['name', 'email'])
      .where({ active: true })
      .orderBy(['name'])
      .limit(5)
      .toSheetsQuery();

    expect(sheetsQuery).toContain('SELECT');
    expect(sheetsQuery).toContain('WHERE');
    expect(sheetsQuery).toContain('ORDER BY');
    expect(sheetsQuery).toContain('LIMIT 5');
  });
});

describe('SQL Emulator Tests', () => {
  test('should parse basic SELECT statement', () => {
    const { SQLEmulator } = require('../src/sql/SQLEmulator.js');
    const schemas = new Map();
    schemas.set('users', testUserSchema);
    
    // Mock adapter for testing
    const mockAdapter = {
      query: async () => []
    };
    
    const emulator = new SQLEmulator(mockAdapter, schemas);
    
    const sql = 'SELECT name, email FROM users WHERE active = true LIMIT 10';
    const query = emulator['parseSQL'](sql); // Access private method for testing
    
    expect(query.type).toBe('SELECT');
    expect(query.table).toBe('users');
    expect(query.columns).toEqual(['name', 'email']);
    expect(query.limit).toBe(10);
  });

  test('should parse INSERT statement', () => {
    const { SQLEmulator } = require('../src/sql/SQLEmulator.js');
    const schemas = new Map();
    schemas.set('users', testUserSchema);
    
    const mockAdapter = { query: async () => [] };
    const emulator = new SQLEmulator(mockAdapter, schemas);
    
    const sql = "INSERT INTO users (name, email) VALUES ('John', 'john@example.com')";
    const query = emulator['parseSQL'](sql);
    
    expect(query.type).toBe('INSERT');
    expect(query.table).toBe('users');
    expect(query.columns).toEqual(['name', 'email']);
    expect(query.values).toEqual(['John', 'john@example.com']);
  });
});

describe('Migration Tests', () => {
  test('should create migration with builder', () => {
    const { MigrationBuilder } = require('../src/migrations/Migration.js');
    
    const builder = new MigrationBuilder();
    const migration = builder
      .createTable('users', testUserSchema)
      .addColumn('users', { name: 'avatar_url', type: 'string' })
      .build('001', 'create_users_table');
    
    expect(migration.id).toBe('001');
    expect(migration.name).toBe('create_users_table');
    expect(migration.timestamp).toBeInstanceOf(Date);
    
    const operations = builder.getOperations();
    expect(operations).toHaveLength(2);
    expect(operations[0].type).toBe('create_table');
    expect(operations[1].type).toBe('add_column');
  });
});

describe('Validation Tests', () => {
  test('should validate email field', () => {
    const emailColumn = testUserSchema.columns.find(col => col.name === 'email');
    expect(emailColumn?.validation).toBeDefined();
    
    if (emailColumn?.validation) {
      const validEmail = emailColumn.validation.safeParse('test@example.com');
      expect(validEmail.success).toBe(true);
      
      const invalidEmail = emailColumn.validation.safeParse('invalid-email');
      expect(invalidEmail.success).toBe(false);
    }
  });
});

describe('Relationship Tests', () => {
  test('should create HasOne relationship', () => {
    const { RelationshipManager } = require('../src/relationships/Relationship.js');
    
    // Mock repositories
    const mockUserRepo = {};
    const mockProfileRepo = {};
    
    const relationshipManager = new RelationshipManager(mockUserRepo);
    const hasOneRelation = relationshipManager.hasOne('profile', mockProfileRepo, {
      foreignKey: 'user_id'
    });
    
    expect(hasOneRelation).toBeDefined();
    expect(relationshipManager.get('profile')).toBe(hasOneRelation);
  });

  test('should create HasMany relationship', () => {
    const { RelationshipManager } = require('../src/relationships/Relationship.js');
    
    const mockUserRepo = {};
    const mockPostRepo = {};
    
    const relationshipManager = new RelationshipManager(mockUserRepo);
    const hasManyRelation = relationshipManager.hasMany('posts', mockPostRepo, {
      foreignKey: 'user_id'
    });
    
    expect(hasManyRelation).toBeDefined();
    expect(relationshipManager.get('posts')).toBe(hasManyRelation);
  });
});