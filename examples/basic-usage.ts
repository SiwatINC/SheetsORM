import { SheetsORM, z } from '../index.js';
import type { ModelBase, TableSchema } from '../index.js';

// Define your model interface
interface User extends ModelBase {
  id: string;
  name: string;
  email: string;
  age: number;
  active: boolean;
  created_at: Date;
  updated_at: Date;
}

// Define the schema
const userSchema: TableSchema = {
  name: 'users',
  sheetName: 'Users', // The sheet name in Google Sheets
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
    { 
      name: 'age', 
      type: 'number', 
      validation: z.number().min(0).max(150)
    },
    { name: 'active', type: 'boolean', defaultValue: true },
    { name: 'created_at', type: 'date', required: true },
    { name: 'updated_at', type: 'date', required: true }
  ],
  indexes: ['email']
};

async function main() {
  // Initialize SheetsORM
  const orm = new SheetsORM({
    googleSheets: {
      credentials: {
        // Your Google Service Account credentials
        type: 'service_account',
        project_id: 'your-project-id',
        private_key_id: 'your-private-key-id',
        private_key: 'your-private-key',
        client_email: 'your-service-account@your-project.iam.gserviceaccount.com',
        client_id: 'your-client-id',
        auth_uri: 'https://accounts.google.com/o/oauth2/auth',
        token_uri: 'https://oauth2.googleapis.com/token'
      },
      spreadsheetId: 'your-spreadsheet-id'
    },
    postgresql: {
      connectionString: 'postgresql://user:password@localhost:5432/database',
      syncEnabled: true
    },
    syncDirection: 'bidirectional'
  });

  // Connect to services
  await orm.connect();

  // Define the User repository
  const userRepository = orm.defineModel<User>(userSchema);

  // Create tables and sheets
  await orm.createSheetsHeaders();
  await orm.createTablesInPostgreSQL();

  // Create a new user
  const newUser = await userRepository.create({
    name: 'John Doe',
    email: 'john@example.com',
    age: 30,
    active: true
  });

  console.log('Created user:', newUser);

  // Find users
  const allUsers = await userRepository.find();
  console.log('All users:', allUsers);

  // Find with conditions
  const activeUsers = await userRepository.findBy({ active: true });
  console.log('Active users:', activeUsers);

  // Find with advanced query options
  const youngUsers = await userRepository.find({
    where: { active: true },
    orderBy: ['age'],
    limit: 10
  });
  console.log('Young active users:', youngUsers);

  // Update a user
  const updatedUser = await userRepository.update(newUser.id!, {
    age: 31
  });
  console.log('Updated user:', updatedUser);

  // Count users
  const userCount = await userRepository.count({ active: true });
  console.log('Active user count:', userCount);

  // Sync data between Google Sheets and PostgreSQL
  await orm.syncAll();

  // Manual sync with options
  await userRepository.sync({
    direction: 'sheets-to-pg',
    conflictResolution: 'sheets-wins'
  });

  // Clean up
  await orm.disconnect();
}

// Run the example
if (import.meta.main) {
  main().catch(console.error);
}