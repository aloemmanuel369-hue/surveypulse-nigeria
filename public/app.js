let currentUser = null;
let selectedRequestId = null;

const el = (id) => document.getElementById(id);

function setBanner(msg, isError = false) {
  const banner = el('statusBanner');
  banner.textContent = msg || '';
  banner.style.color = isError ? '#fca5a5' : '#6ee7b7';
}

async function api(url, opts = {}) {
  const res = await fetch(url, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    ...opts
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function renderAuth() {
  const bar = el('authBar');
  if (currentUser) {
    bar.innerHTML = `<span class="muted">${currentUser.name} (${currentUser.role})</span> <button type="button" class="secondary" id="logoutBtn">Logout</button>`;
    el('logoutBtn').onclick = async () => {
      await api('/api/auth/logout', { method: 'POST' });
      currentUser = null;
      selectedRequestId = null;
      el('detailCard').classList.add('hidden');
      renderAuth();
      setBanner('Logged out.');
    };
    el('authCard').classList.add('hidden');
    el('createCard').classList.toggle('hidden', currentUser.role !== 'owner');
  } else {
    bar.innerHTML = '<span class="muted">Guest (read-only)</span>';
    el('authCard').classList.remove('hidden');
    el('createCard').classList.add('hidden');
  }
}

async function loadRequests() {
  const params = new URLSearchParams();
  if (el('filterStatus').value) params.set('status', el('filterStatus').value);
  if (el('filterLga').value.trim()) params.set('lga', el('filterLga').value.trim());
  const data = await api(`/api/requests?${params.toString()}`);
  const rows = data.requests || [];
  const tbody = el('requestsBody');
  tbody.innerHTML = rows.map((r) => {
    const canPatch = currentUser && currentUser.role === 'owner';
    const statusControl = canPatch
      ? `<select data-patch-id="${r.id}">
          ${['pending', 'assigned', 'completed'].map((s) => `<option value="${s}" ${r.status === s ? 'selected' : ''}>${s}</option>`).join('')}
         </select>`
      : r.status;
    return `
      <tr>
        <td>${r.id}</td>
        <td>${r.title}</td>
        <td>${r.lga_or_city}</td>
        <td>${r.sample_size}</td>
        <td>${r.deadline}</td>
        <td>${statusControl}</td>
        <td><button type="button" class="secondary" data-open-id="${r.id}">Notes</button></td>
      </tr>
    `;
  }).join('');

  tbody.querySelectorAll('[data-open-id]').forEach((btn) => {
    btn.onclick = () => openDetail(Number(btn.dataset.openId));
  });
  tbody.querySelectorAll('[data-patch-id]').forEach((sel) => {
    sel.onchange = async () => {
      try {
        await api(`/api/requests/${sel.dataset.patchId}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status: sel.value })
        });
        setBanner(`Updated request #${sel.dataset.patchId} to ${sel.value}.`);
      } catch (err) {
        setBanner(err.message, true);
      }
    };
  });
}

async function openDetail(id) {
  selectedRequestId = id;
  const data = await api(`/api/requests/${id}`);
  const req = data.request || data;
  el('detailCard').classList.remove('hidden');
  el('detailTitle').textContent = `#${req.id} ? ${req.title}`;
  el('detailMeta').textContent = `${req.lga_or_city} ? Sample: ${req.sample_size} ? Status: ${req.status}`;
  const list = el('notesList');
  list.innerHTML = (data.notes || []).map((n) => `<li>${n.body} <span class="muted">(${n.created_at || ''})</span></li>`).join('') || '<li class="muted">No notes yet.</li>';
}

el('authForm').onsubmit = async (e) => {
  e.preventDefault();
  try {
    const payload = {
      email: el('emailInput').value.trim(),
      password: el('passwordInput').value
    };
    const data = await api('/api/auth/login', { method: 'POST', body: JSON.stringify(payload) });
    currentUser = data.user;
    renderAuth();
    setBanner(`Signed in as ${currentUser.name}.`);
    await loadRequests();
  } catch (err) {
    setBanner(err.message, true);
  }
};

el('registerBtn').onclick = async () => {
  try {
    const payload = {
      name: el('nameInput').value.trim(),
      email: el('emailInput').value.trim(),
      password: el('passwordInput').value,
      role: el('roleInput').value
    };
    const data = await api('/api/auth/register', { method: 'POST', body: JSON.stringify(payload) });
    currentUser = data.user;
    renderAuth();
    setBanner(`Registered ${currentUser.name}.`);
    await loadRequests();
  } catch (err) {
    setBanner(err.message, true);
  }
};

el('createForm').onsubmit = async (e) => {
  e.preventDefault();
  try {
    await api('/api/requests', {
      method: 'POST',
      body: JSON.stringify({
        title: el('titleInput').value.trim(),
        lga_or_city: el('lgaInput').value.trim(),
        sample_size: Number(el('sampleInput').value),
        deadline: el('deadlineInput').value
      })
    });
    e.target.reset();
    setBanner('Request created.');
    await loadRequests();
  } catch (err) {
    setBanner(err.message, true);
  }
};

el('noteForm').onsubmit = async (e) => {
  e.preventDefault();
  if (!selectedRequestId) return;
  try {
    await api(`/api/requests/${selectedRequestId}/notes`, {
      method: 'POST',
      body: JSON.stringify({ body: el('noteInput').value.trim() })
    });
    el('noteInput').value = '';
    setBanner('Note posted.');
    await openDetail(selectedRequestId);
  } catch (err) {
    setBanner(err.message, true);
  }
};

el('refreshBtn').onclick = () => loadRequests().catch((err) => setBanner(err.message, true));

(async function init() {
  try {
    const me = await api('/api/auth/me');
    currentUser = me.user;
  } catch {
    currentUser = null;
  }
  renderAuth();
  await loadRequests().catch((err) => setBanner(err.message, true));
})();
