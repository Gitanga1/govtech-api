const express = require('express');
const cors = require('cors');
const Database = require('better-sqlite3');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// In-memory database for cloud (works on free tier)
const db = new Database(':memory:');

// Create tables
db.exec(`
  CREATE TABLE services (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT, icon TEXT, description TEXT, status TEXT DEFAULT 'operational'
  );
  
  CREATE TABLE reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    service_name TEXT, title TEXT, description TEXT, user_ip TEXT, 
    status TEXT DEFAULT 'pending', created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  
  CREATE TABLE activity_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    action_type TEXT, action_details TEXT, user_ip TEXT, 
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

// Insert services
const services = [
  { name: 'eCitizen Portal', icon: '🪪', desc: 'Digital ID & government services' },
  { name: 'Tax Filing System', icon: '💰', desc: 'Online tax submission' },
  { name: 'Land Registry', icon: '🏠', desc: 'Property records' },
  { name: 'Passport Services', icon: '🛂', desc: 'Passport applications' },
  { name: 'Healthcare Portal', icon: '🏥', desc: 'Medical records' },
  { name: "Driver's License System", icon: '🚗', desc: 'License applications' }
];

services.forEach(s => {
  db.prepare(`INSERT INTO services (name, icon, description) VALUES (?, ?, ?)`).run(s.name, s.icon, s.desc);
});

// API Routes
app.get('/api/services', (req, res) => {
  res.json(db.prepare('SELECT * FROM services').all());
});

app.put('/api/services/:id', (req, res) => {
  const { status } = req.body;
  const userIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress;
  db.prepare('UPDATE services SET status = ? WHERE id = ?').run(status, req.params.id);
  db.prepare('INSERT INTO activity_log (action_type, action_details, user_ip) VALUES (?, ?, ?)')
    .run('status_update', `Service ${req.params.id} → ${status}`, userIp);
  res.json({ success: true });
});

app.post('/api/reports', (req, res) => {
  const { service_name, title, description } = req.body;
  const userIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress;
  const result = db.prepare(`INSERT INTO reports (service_name, title, description, user_ip) VALUES (?, ?, ?, ?)`)
    .run(service_name, title, description, userIp);
  db.prepare('INSERT INTO activity_log (action_type, action_details, user_ip) VALUES (?, ?, ?)')
    .run('report_submitted', `#${result.lastInsertRowid}: ${title}`, userIp);
  res.json({ success: true, id: result.lastInsertRowid });
});

app.get('/api/reports', (req, res) => {
  res.json(db.prepare('SELECT * FROM reports ORDER BY created_at DESC LIMIT 50').all());
});

app.get('/api/activity', (req, res) => {
  res.json(db.prepare('SELECT * FROM activity_log ORDER BY created_at DESC LIMIT 50').all());
});

app.get('/api/stats', (req, res) => {
  res.json({
    total_reports: db.prepare('SELECT COUNT(*) as c FROM reports').get().c,
    total_activities: db.prepare('SELECT COUNT(*) as c FROM activity_log').get().c
  });
});

// Admin Dashboard
app.get('/admin', (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>GovTech Admin</title>
      <style>
        body { font-family: system-ui; background: #0f172a; color: #fff; padding: 20px; }
        .card { background: #1e293b; padding: 20px; border-radius: 16px; margin-bottom: 20px; }
        table { width: 100%; border-collapse: collapse; }
        th, td { text-align: left; padding: 12px; border-bottom: 1px solid #334155; }
        .status { padding: 4px 12px; border-radius: 20px; font-size: 12px; }
        .operational { background: #10b981; }
        .degraded { background: #f59e0b; }
        .down { background: #ef4444; }
        select, button { padding: 8px 12px; border-radius: 8px; border: none; cursor: pointer; }
        button { background: #3b82f6; color: white; }
        h1 { color: #38bdf8; }
      </style>
    </head>
    <body>
      <h1>🏛️ GovTech Admin Dashboard</h1>
      <div id="stats" class="card">Loading...</div>
      <div id="reports" class="card"><h2>📋 Recent Reports</h2><div id="reportsList">Loading...</div></div>
      <div id="services" class="card"><h2>🔧 Services</h2><div id="servicesList">Loading...</div></div>
      <div id="activity" class="card"><h2>📡 Live Activity</h2><div id="activityList">Loading...</div></div>
      <script>
        async function load() {
          const [services, reports, activity, stats] = await Promise.all([
            fetch('/api/services').then(r=>r.json()),
            fetch('/api/reports').then(r=>r.json()),
            fetch('/api/activity').then(r=>r.json()),
            fetch('/api/stats').then(r=>r.json())
          ]);
          
          document.getElementById('stats').innerHTML = \`
            📊 Total Reports: \${stats.total_reports} | Total Actions: \${stats.total_activities}
          \`;
          
          document.getElementById('reportsList').innerHTML = \`
            <table><tr><th>ID</th><th>Service</th><th>Title</th><th>IP</th><th>Time</th></tr>
            \${reports.map(r => \`<tr><td>\${r.id}</td><td>\${r.service_name}</td><td>\${r.title}</td><td>\${r.user_ip}</td><td>\${new Date(r.created_at).toLocaleString()}</td></tr>\`).join('')}
            </table>
          \`;
          
          document.getElementById('servicesList').innerHTML = \`
            <table><tr><th>Service</th><th>Status</th><th>Action</th></tr>
            \${services.map(s => \`
              <tr>
                <td>\${s.icon} \${s.name}</td>
                <td><span class="status \${s.status}">\${s.status}</span></td>
                <td>
                  <select id="s-\${s.id}">
                    <option value="operational" \${s.status==='operational'?'selected':''}>Operational</option>
                    <option value="degraded" \${s.status==='degraded'?'selected':''}>Degraded</option>
                    <option value="down" \${s.status==='down'?'selected':''}>Down</option>
                  </select>
                  <button onclick="update(\${s.id})">Update</button>
                </td>
              </tr>
            \`).join('')}</table>
          \`;
          
          document.getElementById('activityList').innerHTML = \`
            <table><tr><th>Action</th><th>Details</th><th>IP</th><th>Time</th></tr>
            \${activity.map(a => \`<tr><td>\${a.action_type}</td><td>\${a.action_details}</td><td>\${a.user_ip}</td><td>\${new Date(a.created_at).toLocaleString()}</td></tr>\`).join('')}
            </table>
          \`;
        }
        
        async function update(id) {
          const status = document.getElementById(\`s-\${id}\`).value;
          await fetch(\`/api/services/\${id}\`, { method: 'PUT', headers: {'Content-Type':'application/json'}, body: JSON.stringify({status}) });
          load();
        }
        
        load();
        setInterval(load, 5000);
      </script>
    </body>
    </html>
  `);
});

app.listen(PORT, () => {
  console.log(`✅ GovTech API running on port ${PORT}`);
});