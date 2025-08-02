import { SheetsORM, MigrationBuilder, SQLEmulator, z } from '../index.js';
import type { ModelBase, TableSchema } from '../index.js';

// Advanced example showing migrations, relationships, and SQL emulation

interface User extends ModelBase {
  id: string;
  name: string;
  email: string;
  company_id?: string;
}

interface Company extends ModelBase {
  id: string;
  name: string;
  industry: string;
}

interface Post extends ModelBase {
  id: string;
  title: string;
  content: string;
  user_id: string;
  published: boolean;
}

const userSchema: TableSchema = {
  name: 'users',
  sheetName: 'Users',
  primaryKey: 'id',
  columns: [
    { name: 'id', type: 'string', required: true },
    { name: 'name', type: 'string', required: true },
    { name: 'email', type: 'string', required: true, unique: true },
    { name: 'company_id', type: 'string' },
    { name: 'created_at', type: 'date', required: true },
    { name: 'updated_at', type: 'date', required: true }
  ]
};

const companySchema: TableSchema = {
  name: 'companies',
  sheetName: 'Companies',
  primaryKey: 'id',
  columns: [
    { name: 'id', type: 'string', required: true },
    { name: 'name', type: 'string', required: true },
    { name: 'industry', type: 'string', required: true },
    { name: 'created_at', type: 'date', required: true },
    { name: 'updated_at', type: 'date', required: true }
  ]
};

const postSchema: TableSchema = {
  name: 'posts',
  sheetName: 'Posts',
  primaryKey: 'id',
  columns: [
    { name: 'id', type: 'string', required: true },
    { name: 'title', type: 'string', required: true },
    { name: 'content', type: 'string', required: true },
    { name: 'user_id', type: 'string', required: true },
    { name: 'published', type: 'boolean', defaultValue: false },
    { name: 'created_at', type: 'date', required: true },
    { name: 'updated_at', type: 'date', required: true }
  ]
};

async function demonstrateAdvancedFeatures() {
  const orm = new SheetsORM({
    googleSheets: {
      credentials: {
        // Your credentials here
      },
      spreadsheetId: 'your-spreadsheet-id'
    },
    postgresql: {
      connectionString: 'postgresql://user:password@localhost:5432/database',
      syncEnabled: true
    },
    syncDirection: 'bidirectional'
  });

  await orm.connect();

  // Define repositories
  const userRepo = orm.defineModel<User>(userSchema);
  const companyRepo = orm.defineModel<Company>(companySchema);
  const postRepo = orm.defineModel<Post>(postSchema);

  // Migrations Example
  console.log('=== Running Migrations ===');
  
  const migration1 = new MigrationBuilder()
    .createTable('users', userSchema)
    .createTable('companies', companySchema)
    .build('001', 'create_initial_tables');

  const migration2 = new MigrationBuilder()
    .createTable('posts', postSchema)
    .addColumn('users', { name: 'avatar_url', type: 'string' })
    .build('002', 'add_posts_and_user_avatar');

  const migrationRunner = orm.getMigrationRunner();
  await migrationRunner.runMigrations([migration1, migration2]);

  // SQL Emulation Example
  console.log('=== SQL Emulation ===');
  
  const sqlEmulator = new SQLEmulator(
    orm.getSheetsAdapter(),
    orm.getSchemas()
  );

  // Execute raw SQL queries on Google Sheets
  const sqlResults = await sqlEmulator.executeSQL(`
    SELECT name, email 
    FROM users 
    WHERE active = true 
    ORDER BY created_at DESC 
    LIMIT 10
  `);
  console.log('SQL Query Results:', sqlResults);

  // Complex SQL with JOIN-like behavior (simplified)
  const userPosts = await sqlEmulator.executeSQL(`
    SELECT * FROM posts WHERE user_id IN (
      SELECT id FROM users WHERE company_id = 'company-123'
    )
  `);

  // Relationships Example (simplified - full implementation would require JOIN support)
  console.log('=== Relationships ===');
  
  // Create sample data
  const company = await companyRepo.create({
    name: 'Tech Corp',
    industry: 'Technology'
  });

  const user = await userRepo.create({
    name: 'Jane Smith',
    email: 'jane@techcorp.com',
    company_id: company.id
  });

  const post = await postRepo.create({
    title: 'My First Post',
    content: 'Hello world!',
    user_id: user.id!,
    published: true
  });

  // Simulate relationship loading (in a full implementation, this would be more sophisticated)
  const userWithCompany = await userRepo.findOne(user.id!);
  if (userWithCompany?.company_id) {
    const userCompany = await companyRepo.findOne(userWithCompany.company_id);
    console.log('User with company:', { ...userWithCompany, company: userCompany });
  }

  const userPosts2 = await postRepo.findBy({ user_id: user.id! });
  console.log('User posts:', userPosts2);

  // Sync with conflict resolution
  console.log('=== Advanced Sync ===');
  
  const syncResult = await userRepo.sync({
    direction: 'bidirectional',
    conflictResolution: 'merge'
  });

  console.log('Sync result:', syncResult);

  // Batch operations
  console.log('=== Batch Operations ===');
  
  const users = [
    { name: 'User 1', email: 'user1@example.com' },
    { name: 'User 2', email: 'user2@example.com' },
    { name: 'User 3', email: 'user3@example.com' }
  ];

  for (const userData of users) {
    await userRepo.create(userData);
  }

  // Complex querying
  const complexQuery = await userRepo.find({
    where: { company_id: company.id },
    orderBy: ['-created_at', 'name'],
    limit: 5,
    select: ['id', 'name', 'email']
  });

  console.log('Complex query results:', complexQuery);

  await orm.disconnect();
}

// Multi-sheet single table example
async function demonstrateMultiSheetTable() {
  console.log('=== Multi-Sheet Single Table ===');
  
  // You can have multiple sheets represent the same logical table
  // This is useful for organizing data by date, region, etc.
  
  const orm = new SheetsORM({
    googleSheets: {
      credentials: {},
      spreadsheetId: 'your-spreadsheet-id'
    },
    syncDirection: 'sheets-to-pg'
  });

  // Same schema, different sheets
  const schema2023: TableSchema = {
    ...userSchema,
    sheetName: 'Users_2023'
  };

  const schema2024: TableSchema = {
    ...userSchema,
    sheetName: 'Users_2024'
  };

  const users2023 = orm.defineModel<User>(schema2023);
  const users2024 = orm.defineModel<User>(schema2024);

  // You can query each sheet separately or implement your own logic
  // to query across multiple sheets representing the same table
  
  await orm.disconnect();
}

if (import.meta.main) {
  demonstrateAdvancedFeatures()
    .then(() => demonstrateMultiSheetTable())
    .catch(console.error);
}