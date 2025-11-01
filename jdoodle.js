// jdoodle.js -- main server file
const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const api = require('./api');
const db = require('./db');

const app = express();
app.use(bodyParser.json());
app.use(cors());
app.use(express.static('public'));

// Attach API routes
app.use('/api', api);

// Start server after DB init
db.init().then(() => {
  const PORT = process.env.PORT || 4000;
  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
}).catch(err => {
  console.error('DB init failed:', err);
});
