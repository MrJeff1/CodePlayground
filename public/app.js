const API = '/api';
let token = null;
let currentProject = null;
let editor = null;

function show(section) {
  document.getElementById('login').style.display = 'none';
  document.getElementById('dashboard').style.display = 'none';
  document.getElementById('editor').style.display = 'none';
  document.getElementById(section).style.display = 'block';
}

function setAuthToken(t) {
  token = t;
  localStorage.setItem('token', t);
}

async function apiFetch(path, opts = {}) {
  opts.headers = opts.headers || {};
  if (token) opts.headers['Authorization'] = 'Bearer ' + token;
  const res = await fetch(API + path, opts);
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || 'API error');
  return json;
}

document.getElementById('btnLogin').onclick = async () => {
  const email = document.getElementById('email').value;
  const password = document.getElementById('password').value;
  try {
    const j = await apiFetch('/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
      headers: { 'Content-Type': 'application/json' }
    });
    setAuthToken(j.token);
    loadDashboard();
  } catch (err) {
    document.getElementById('authError').textContent = err.message;
  }
};

document.getElementById('btnSignup').onclick = async () => {
  const email = document.getElementById('email').value;
  const password = document.getElementById('password').value;
  const username = email.split('@')[0];
  try {
    const j = await apiFetch('/signup', {
      method: 'POST',
      body: JSON.stringify({ username, email, password }),
      headers: { 'Content-Type': 'application/json' }
    });
    setAuthToken(j.token);
    loadDashboard();
  } catch (err) {
    document.getElementById('authError').textContent = err.message;
  }
};

document.getElementById('btnLogout').onclick = () => {
  token = null;
  localStorage.removeItem('token');
  show('login');
};

document.getElementById('btnNewProj').onclick = async () => {
  const name = prompt('Project name:');
  if (!name) return;
  await apiFetch('/projects', {
    method: 'POST',
    body: JSON.stringify({ name }),
    headers: { 'Content-Type': 'application/json' }
  });
  loadDashboard();
};

async function loadDashboard() {
  const j = await apiFetch('/projects');
  const listEl = document.getElementById('projectList');
  listEl.innerHTML = '';
  j.projects.forEach(p => {
    const li = document.createElement('li');
    li.textContent = p.name + ' ';
    const btnOpen = document.createElement('button');
    btnOpen.textContent = 'Open';
    btnOpen.onclick = () => openProject(p.id);
    const btnRename = document.createElement('button');
    btnRename.textContent = 'Rename';
    btnRename.onclick = async () => {
      const newName = prompt('New name:', p.name);
      if (!newName) return;
      await apiFetch('/projects/' + p.id, {
        method: 'PUT',
        body: JSON.stringify({ name: newName }),
        headers: { 'Content-Type': 'application/json' }
      });
      loadDashboard();
    };
    const btnDelete = document.createElement('button');
    btnDelete.textContent = 'Delete';
    btnDelete.onclick = async () => {
      if (!confirm('Delete project?')) return;
      await apiFetch('/projects/' + p.id, { method: 'DELETE' });
      loadDashboard();
    };
    const btnShare = document.createElement('button');
    btnShare.textContent = 'Share';
    btnShare.onclick = async () => {
      const r = await apiFetch('/projects/' + p.id + '/share', { method: 'POST' });
      prompt('Share link:', r.shareUrl);
    };

    li.append(btnOpen, btnRename, btnDelete, btnShare);
    listEl.append(li);
  });
  show('dashboard');
}

async function openProject(id) {
  currentProject = id;
  const j = await apiFetch('/projects/' + id + '/files');
  const files = j.files;
  const htmlFile = files.find(f => f.filename === 'index.html') || files[0];
  const content = htmlFile ? htmlFile.content : '';
  show('editor');

  if (!editor) {
    editor = CodeMirror(document.getElementById('editorArea'), {
      value: content,
      mode: 'htmlmixed',
      lineNumbers: true
    });
    editor.on('change', () => {
      const val = editor.getValue();
      renderPreview(val);
    });
  } else {
    editor.setValue(content);
  }

  renderPreview(content);
}

function renderPreview(html) {
  const iframe = document.getElementById('preview');
  iframe.srcdoc = html;
}

window.onload = () => {
  const t = localStorage.getItem('token');
  if (t) {
    token = t;
    loadDashboard();
  } else {
    show('login');
  }
};

// Save on unload
window.onbeforeunload = async () => {
  if (currentProject && editor) {
    const content = editor.getValue();
    await apiFetch('/projects/' + currentProject + '/files', {
      method: 'PUT',
      body: JSON.stringify({ files: [{ filename: 'index.html', content }] }),
      headers: { 'Content-Type': 'application/json' }
    });
  }
};
