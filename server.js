const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const path = require('path');
const crypto = require('crypto');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const app = express();
const PORT = process.env.PORT || 3000;

// Generate an ephemeral session token on server start
const SESSION_TOKEN = crypto.randomBytes(32).toString('hex');
const INCOME_PASSWORD = process.env.INCOME_PASSWORD || 'Polkki';

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Fallback Memory Database State (for when MongoDB connection is not active)
let useMemoryFallback = false;
const memoryDb = {
  todos: [
    {
      _id: 'demo_1',
      text: 'Create cinematic intro reel',
      completed: false,
      deadline: new Date(Date.now() + 86400000 * 2).toISOString(), // 2 days in future
      createdAt: new Date()
    },
    {
      _id: 'demo_2',
      text: 'Finalize gym podcast edit',
      completed: true,
      deadline: new Date(Date.now() - 86400000).toISOString(), // 1 day in past
      createdAt: new Date(Date.now() - 86400000 * 2)
    }
  ],
  reels: [
    { date: new Date().toISOString().substring(0, 10), count: 3, notes: 'Demo log: Fitness Reel editing' }
  ]
};

// Connect to MongoDB
const mongoUri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/income-tracker';
console.log(`Connecting to MongoDB at: ${mongoUri.replace(/:([^@]+)@/, ':****@')}`);

mongoose.connect(mongoUri, { dbName: 'income-tracker' })
  .then(() => {
    console.log(`Successfully connected to MongoDB database: ${mongoose.connection.name}`);
    useMemoryFallback = false;
  })
  .catch(err => {
    console.error('\n⚠️  MongoDB connection failed:', err.message);
    console.log('💡 Falling back to In-Memory temporary storage so the application remains fully functional.');
    console.log('💡 To use MongoDB, update MONGODB_URI in your .env file and restart the server.\n');
    useMemoryFallback = true;
  });

// --- Mongoose Schemas & Models ---

// Todo Schema
const TodoSchema = new mongoose.Schema({
  text: { type: String, required: true },
  completed: { type: Boolean, default: false },
  deadline: { type: Date },
  createdAt: { type: Date, default: Date.now }
});
const Todo = mongoose.model('Todo', TodoSchema);

// ReelLog Schema
const ReelLogSchema = new mongoose.Schema({
  date: { type: String, required: true, unique: true }, // Format: YYYY-MM-DD
  count: { type: Number, required: true, min: 0 },
  notes: { type: String, default: '' }
});
const ReelLog = mongoose.model('ReelLog', ReelLogSchema);


// --- Authentication Middleware ---
const requireAuth = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  if (!authHeader) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  const token = authHeader.split(' ')[1];
  if (token !== SESSION_TOKEN) {
    return res.status(403).json({ error: 'Invalid or expired session' });
  }

  next();
};


// --- API Routes ---

// 0. Database Status
app.get('/api/status', (req, res) => {
  res.json({
    connected: !useMemoryFallback,
    database: useMemoryFallback ? 'memory' : 'mongodb'
  });
});

// 1. Password Verification
app.post('/api/auth/verify', (req, res) => {
  const { password } = req.body;
  if (!password) {
    return res.status(400).json({ error: 'Password is required' });
  }

  if (password === INCOME_PASSWORD) {
    return res.json({ success: true, token: SESSION_TOKEN });
  } else {
    return res.status(401).json({ error: 'Incorrect password' });
  }
});

// 2. Todo CRUD
app.get('/api/todos', async (req, res) => {
  if (useMemoryFallback) {
    // Return sorted by date (newest first)
    return res.json([...memoryDb.todos].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)));
  }

  try {
    const todos = await Todo.find().sort({ createdAt: -1 });
    res.json(todos);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch todos' });
  }
});

app.post('/api/todos', async (req, res) => {
  const { text, deadline } = req.body;
  if (!text) {
    return res.status(400).json({ error: 'Todo text is required' });
  }

  if (useMemoryFallback) {
    const newTodo = {
      _id: 'mem_' + Date.now() + '_' + Math.random().toString(36).substring(2, 9),
      text,
      completed: false,
      deadline: deadline ? new Date(deadline).toISOString() : null,
      createdAt: new Date().toISOString()
    };
    memoryDb.todos.push(newTodo);
    return res.status(201).json(newTodo);
  }

  try {
    const newTodo = new Todo({
      text,
      deadline: deadline ? new Date(deadline) : null
    });
    await newTodo.save();
    res.status(201).json(newTodo);
  } catch (err) {
    res.status(500).json({ error: 'Failed to create todo' });
  }
});

app.put('/api/todos/:id', async (req, res) => {
  const { id } = req.params;
  const { text, completed, deadline } = req.body;

  if (useMemoryFallback) {
    const todo = memoryDb.todos.find(t => t._id === id);
    if (!todo) {
      return res.status(404).json({ error: 'Todo not found' });
    }
    if (text !== undefined) todo.text = text;
    if (completed !== undefined) todo.completed = completed;
    if (deadline !== undefined) todo.deadline = deadline ? new Date(deadline).toISOString() : null;
    return res.json(todo);
  }

  try {
    const updatedFields = {};
    if (text !== undefined) updatedFields.text = text;
    if (completed !== undefined) updatedFields.completed = completed;
    if (deadline !== undefined) updatedFields.deadline = deadline ? new Date(deadline) : null;

    const todo = await Todo.findByIdAndUpdate(id, updatedFields, { new: true });
    if (!todo) {
      return res.status(404).json({ error: 'Todo not found' });
    }
    res.json(todo);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update todo' });
  }
});

app.delete('/api/todos/:id', async (req, res) => {
  const { id } = req.params;

  if (useMemoryFallback) {
    const idx = memoryDb.todos.findIndex(t => t._id === id);
    if (idx === -1) {
      return res.status(404).json({ error: 'Todo not found' });
    }
    memoryDb.todos.splice(idx, 1);
    return res.json({ message: 'Todo deleted successfully in-memory' });
  }

  try {
    const todo = await Todo.findByIdAndDelete(id);
    if (!todo) {
      return res.status(404).json({ error: 'Todo not found' });
    }
    res.json({ message: 'Todo deleted successfully' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete todo' });
  }
});

// 3. Reel Log API (Protected)
app.get('/api/reels', requireAuth, async (req, res) => {
  if (useMemoryFallback) {
    return res.json([...memoryDb.reels].sort((a, b) => a.date.localeCompare(b.date)));
  }

  try {
    const logs = await ReelLog.find().sort({ date: 1 });
    res.json(logs);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch reel logs' });
  }
});

app.post('/api/reels', requireAuth, async (req, res) => {
  const { date, count, notes } = req.body;
  if (!date || count === undefined) {
    return res.status(400).json({ error: 'Date and count are required' });
  }

  // Basic date format validation: YYYY-MM-DD
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ error: 'Invalid date format. Expected YYYY-MM-DD' });
  }

  if (useMemoryFallback) {
    let log = memoryDb.reels.find(r => r.date === date);
    if (log) {
      log.count = count;
      log.notes = notes || '';
    } else {
      log = { date, count, notes: notes || '' };
      memoryDb.reels.push(log);
    }
    return res.json(log);
  }

  try {
    const log = await ReelLog.findOneAndUpdate(
      { date },
      { count, notes: notes || '' },
      { new: true, upsert: true }
    );
    res.json(log);
  } catch (err) {
    res.status(500).json({ error: 'Failed to save reel log' });
  }
});

app.delete('/api/reels/:date', requireAuth, async (req, res) => {
  const { date } = req.params;

  if (useMemoryFallback) {
    const idx = memoryDb.reels.findIndex(r => r.date === date);
    if (idx === -1) {
      return res.status(404).json({ error: 'No reel log found for this date' });
    }
    memoryDb.reels.splice(idx, 1);
    return res.json({ message: 'Reel log deleted successfully in-memory' });
  }

  try {
    const result = await ReelLog.deleteOne({ date });
    if (result.deletedCount === 0) {
      return res.status(404).json({ error: 'No reel log found for this date' });
    }
    res.json({ message: 'Reel log deleted successfully' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete reel log' });
  }
});

// Calculate statistics (Protected)
app.get('/api/reels/stats', requireAuth, async (req, res) => {
  try {
    const logs = useMemoryFallback ? memoryDb.reels : await ReelLog.find();
    
    let totalReels = 0;
    const monthlyStats = {}; // key: YYYY-MM

    logs.forEach(log => {
      totalReels += log.count;
      const monthKey = log.date.substring(0, 7); // 'YYYY-MM'
      if (!monthlyStats[monthKey]) {
        monthlyStats[monthKey] = { count: 0, revenue: 0 };
      }
      monthlyStats[monthKey].count += log.count;
      monthlyStats[monthKey].revenue += log.count * 350;
    });

    const totalRevenue = totalReels * 350;

    res.json({
      totalReels,
      totalRevenue,
      monthlyStats
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to calculate stats' });
  }
});

// Serve frontend SPA
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Start Server
app.listen(PORT, () => {
  console.log(`====================================================`);
  console.log(`  Income Tracker Server is running on port ${PORT}`);
  console.log(`  Access the UI: http://localhost:${PORT}`);
  console.log(`====================================================`);
  if (useMemoryFallback) {
    console.log(`  💡 Running in In-Memory fallback mode.`);
  }
});
