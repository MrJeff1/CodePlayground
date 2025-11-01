// api.js -- all API route handlers
const express = require('express');
const router = express.Router();
const db = require('./db').getDb;
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');

const JWT_SECRET = process.env.JWT_SECRET || 'supersecretkey';

// Auth middleware
async function authMiddleware(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth) return res.status(401).json({ error: 'Missing auth header' });
  const token = auth.split(' ')[1];
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid token' });
  }
}

// Signup
router.post('/signup', async (req, res) => {
  const { username, email, password } = req.body;
  if (!username || !email || !password) {
    return res.status(400).json({ error: 'Missing fields' });
  }
  try {
    const hashed = await bcrypt.hash(password, 10);
    const id = uuidv4();
    await db().run(
      `INSERT INTO users (id, username, email, password_hash) VALUES (?, ?, ?, ?)`,
      [id, username, email, hashed]
    );
    const token = jwt.sign({ id, username, email }, JWT_SECRET);
    res.json({ token });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Login
router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Missing fields' });
  try {
    const user = await db().get(`SELECT * FROM users WHERE email = ?`, [email]);
    if (!user) return res.status(400).json({ error: 'User not found' });
    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) return res.status(400).json({ error: 'Invalid password' });
    const token = jwt.sign({ id: user.id, username: user.username, email: user.email }, JWT_SECRET);
    res.json({ token });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get projects
router.get('/projects', authMiddleware, async (req, res) => {
  try {
    const rows = await db().all(`SELECT * FROM projects WHERE user_id = ?`, [req.user.id]);
    res.json({ projects: rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Create project
router.post('/projects', authMiddleware, async (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: 'Missing name' });
  try {
    const id = uuidv4();
    await db().run(
      `INSERT INTO projects (id, user_id, name) VALUES (?, ?, ?)`,
      [id, req.user.id, name]
    );
    // create default file
    await db().run(
      `INSERT INTO files (id, project_id, filename, content) VALUES (?, ?, ?, ?)`,
      [uuidv4(), id, 'index.html', '<!DOCTYPE html>\n<html>\n<head><title>' + name + '</title></head>\n<body>\n<h1>Hello World</h1>\n<script>console.log("hi");</script>\n</body>\n</html>']
    );
    res.json({ project: { id, name } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Rename project
router.put('/projects/:id', authMiddleware, async (req, res) => {
  const { id } = req.params;
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: 'Missing name' });
  try {
    const proj = await db().get(`SELECT * FROM projects WHERE id = ?`, [id]);
    if (!proj) return res.status(404).json({ error: 'Project not found' });
    if (proj.user_id !== req.user.id) return res.status(403).json({ error: 'Not allowed' });
    await db().run(`UPDATE projects SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [name, id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete project
router.delete('/projects/:id', authMiddleware, async (req, res) => {
  const { id } = req.params;
  try {
    const proj = await db().get(`SELECT * FROM projects WHERE id = ?`, [id]);
    if (!proj) return res.status(404).json({ error: 'Project not found' });
    if (proj.user_id !== req.user.id) return res.status(403).json({ error: 'Not allowed' });
    await db().run(`DELETE FROM files WHERE project_id = ?`, [id]);
    await db().run(`DELETE FROM projects WHERE id = ?`, [id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get files for project
router.get('/projects/:id/files', authMiddleware, async (req, res) => {
  const { id } = req.params;
  try {
    const proj = await db().get(`SELECT * FROM projects WHERE id = ?`, [id]);
    if (!proj) return res.status(404).json({ error: 'Project not found' });
    if (proj.user_id !== req.user.id && !proj.share_token) {
      return res.status(403).json({ error: 'Not allowed' });
    }
    const files = await db().all(`SELECT filename, content FROM files WHERE project_id = ?`, [id]);
    res.json({ files });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Save files
router.put('/projects/:id/files', authMiddleware, async (req, res) => {
  const { id } = req.params;
  const { files } = req.body;
  if (!Array.isArray(files)) return res.status(400).json({ error: 'Invalid files' });
  try {
    const proj = await db().get(`SELECT * FROM projects WHERE id = ?`, [id]);
    if (!proj) return res.status(404).json({ error: 'Project not found' });
    if (proj.user_id !== req.user.id) return res.status(403).json({ error: 'Not allowed' });
    await db().run(`DELETE FROM files WHERE project_id = ?`, [id]);
    const stmt = await db().prepare(`INSERT INTO files (id, project_id, filename, content) VALUES (?, ?, ?, ?)`);
    for (const f of files) {
      await stmt.run(uuidv4(), id, f.filename, f.content);
    }
    await stmt.finalize();
    await db().run(`UPDATE projects SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Share project
router.post('/projects/:id/share', authMiddleware, async (req, res) => {
  const { id } = req.params;
  try {
    const proj = await db().get(`SELECT * FROM projects WHERE id = ?`, [id]);
    if (!proj) return res.status(404).json({ error: 'Project not found' });
    if (proj.user_id !== req.user.id) return res.status(403).json({ error: 'Not allowed' });
    const token = uuidv4();
    await db().run(`UPDATE projects SET share_token = ? WHERE id = ?`, [token, id]);
    const shareUrl = `${req.protocol}://${req.get('host')}/share/${token}`;
    res.json({ shareUrl });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Serve share link view (you may adjust to serve static HTML)
router.get('/share/:token', async (req, res) => {
  const { token } = req.params;
  try {
    const proj = await db().get(`SELECT * FROM projects WHERE share_token = ?`, [token]);
    if (!proj) return res.status(404).send('Not found');
    const files = await db().all(`SELECT filename, content FROM files WHERE project_id = ?`, [proj.id]);
    res.json({ project: { id: proj.id, name: proj.name }, files });
  } catch (err) {
    res.status(500).send('Server error');
  }
});

module.exports = router;
