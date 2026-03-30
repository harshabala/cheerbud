export function renderHeader(name, isAdmin) {
  const avatar = document.getElementById('userAvatar');
  const userName = document.getElementById('userName');
  const manageUsersBtn = document.getElementById('manageUsersBtn');
  
  if (avatar) avatar.textContent = name ? name[0].toUpperCase() : '?';
  if (userName) userName.textContent = name || 'Me';
  if (manageUsersBtn) {
    manageUsersBtn.style.display = isAdmin ? 'block' : 'none';
  }
}

export function initHeaderEvents() {
  const dropdownBtn = document.getElementById('userDropdownBtn');
  const dropdownMenu = document.getElementById('userDropdownMenu');
  const logoutBtn = document.getElementById('logoutBtn');
  const changePinBtn = document.getElementById('changePinBtn');
  const manageUsersBtn = document.getElementById('manageUsersBtn');
  const settingsPanel = document.getElementById('settingsPanel');
  const closeSettingsBtn = document.getElementById('closeSettingsBtn');
  const aiSettingsBtn = document.getElementById('aiSettingsBtn');
  const syncStatusBtn = document.getElementById('syncStatusBtn');
  
  dropdownBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    dropdownMenu?.classList.toggle('open');
  });
  
  document.addEventListener('click', () => {
    dropdownMenu?.classList.remove('open');
  });
  
  logoutBtn?.addEventListener('click', async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'x-session-id': localStorage.getItem('sessionId') || '' }
      });
    } catch {}
    localStorage.removeItem('sessionId');
    localStorage.removeItem('userId');
    localStorage.removeItem('userName');
    localStorage.removeItem('isAdmin');
    if (typeof window.showLoginScreen === 'function') window.showLoginScreen();
  });
  
  changePinBtn?.addEventListener('click', () => {
    dropdownMenu?.classList.remove('open');
    showChangePinDialog();
  });
  
  manageUsersBtn?.addEventListener('click', async () => {
    dropdownMenu?.classList.remove('open');
    await loadUsersPanel();
    settingsPanel?.classList.add('open');
    document.querySelectorAll('.container > section').forEach(s => {
      if (s.id !== 'settingsPanel') s.style.display = 'none';
    });
  });
  
  closeSettingsBtn?.addEventListener('click', () => {
    settingsPanel?.classList.remove('open');
    document.querySelectorAll('.container > section').forEach(s => {
      s.style.display = '';
    });
  });

  syncStatusBtn?.addEventListener('click', async () => {
    dropdownMenu?.classList.remove('open');
    await showSyncModal();
  });
  
  document.getElementById('settingsAddUserForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const name = form.name.value.trim();
    const pin = form.pin.value;
    
    if (!name || !/^\d{4,6}$/.test(pin)) {
      if (typeof window.showToast === 'function') window.showToast('Invalid name or PIN', 'error');
      return;
    }
    
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span>Creating...';
    
    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-session-id': localStorage.getItem('sessionId') || ''
        },
        body: JSON.stringify({ name, pin })
      });
      
      const data = await res.json();
      
      if (!res.ok) {
        if (typeof window.showToast === 'function') window.showToast(data.error || 'Failed', 'error');
        return;
      }
      
      form.reset();
      await loadUsersPanel();
      if (typeof window.showToast === 'function') window.showToast(`User "${name}" created`);
    } catch (err) {
      if (typeof window.showToast === 'function') window.showToast('Connection error', 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Create User';
    }
  });
}

async function loadUsersPanel() {
  const list = document.getElementById('usersList');
  const maxNote = document.getElementById('maxUsersNote');
  const addForm = document.getElementById('addUserInSettings');
  
  if (!list) return;
  
  try {
    const res = await fetch('/api/users', {
      headers: { 'x-session-id': localStorage.getItem('sessionId') || '' }
    });
    const data = await res.json();
    const users = data.users || [];
    
    list.innerHTML = users.map(u => `
      <div class="user-list-item">
        <div class="user-list-info">
          <div class="user-avatar" style="width:32px;height:32px;font-size:0.85rem;">${u.name[0].toUpperCase()}</div>
          <span class="user-list-name">${u.name}</span>
          ${u.isAdmin ? '<span class="user-list-badge">Admin</span>' : ''}
        </div>
        <div class="user-list-actions">
          ${!u.isAdmin ? `<button class="btn-danger" data-delete-user="${u.id}">Delete</button>` : ''}
        </div>
      </div>
    `).join('');
    
    if (maxNote) maxNote.style.display = users.length >= 6 ? 'block' : 'none';
    if (addForm) addForm.style.display = users.length >= 6 ? 'none' : 'block';
    
    list.querySelectorAll('[data-delete-user]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const userId = btn.dataset.deleteUser;
        if (!confirm('Delete this user and all their data?')) return;
        
        try {
          await fetch(`/api/users/${userId}`, {
            method: 'DELETE',
            headers: { 'x-session-id': localStorage.getItem('sessionId') || '' }
          });
          await loadUsersPanel();
          if (typeof window.showToast === 'function') window.showToast('User deleted');
        } catch (err) {
          if (typeof window.showToast === 'function') window.showToast('Delete failed', 'error');
        }
      });
    });
  } catch (err) {
    list.innerHTML = '<p class="small-text">Failed to load users</p>';
  }
}

function showChangePinDialog() {
  const existing = document.querySelector('.modal-overlay');
  if (existing) existing.remove();
  
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div style="background:var(--bg-elev);border:1px solid var(--border);border-radius:14px;padding:24px;width:min(360px,90%);text-align:center;">
      <h3 style="font-family:Cinzel,serif;color:var(--gold);margin-bottom:16px;">Change PIN</h3>
      <form id="changePinForm" class="form-stack">
        <label style="color:var(--muted);font-size:0.85rem;">Current PIN<input type="password" name="currentPin" maxlength="6" pattern="\\d{4,6}" required style="margin-top:4px;"/></label>
        <label style="color:var(--muted);font-size:0.85rem;">New PIN<input type="password" name="newPin" maxlength="6" pattern="\\d{4,6}" required style="margin-top:4px;"/></label>
        <div style="display:flex;gap:8px;margin-top:12px;">
          <button type="submit" class="btn-primary" style="flex:1;">Save</button>
          <button type="button" id="cancelPinChange" class="btn-secondary">Cancel</button>
        </div>
      </form>
    </div>
  `;
  document.body.appendChild(overlay);
  
  overlay.addEventListener('click', e => {
    if (e.target === overlay) overlay.remove();
  });
  
  document.getElementById('cancelPinChange')?.addEventListener('click', () => overlay.remove());
  
  document.getElementById('changePinForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    
    try {
      const res = await fetch('/api/users/me', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-session-id': localStorage.getItem('sessionId') || ''
        },
        body: JSON.stringify({
          currentPin: form.currentPin.value,
          newPin: form.newPin.value
        })
      });
      
      const data = await res.json();
      
      if (!res.ok) {
        if (typeof window.showToast === 'function') window.showToast(data.error || 'Failed', 'error');
        return;
      }
      
      overlay.remove();
      if (typeof window.showToast === 'function') window.showToast('PIN changed successfully');
    } catch (err) {
      if (typeof window.showToast === 'function') window.showToast('Connection error', 'error');
    }
  });
}

async function showAiSettingsModal() {
  const existing = document.querySelector('.modal-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div style="background:var(--bg-elev);border:1px solid var(--border);border-radius:14px;padding:28px;width:min(400px,90%);">
      <h3 style="font-family:Cinzel,serif;color:var(--gold);margin-bottom:12px;">AI Health Insights</h3>

      <div style="background:rgba(212,175,55,0.08);border:1px solid rgba(212,175,55,0.3);border-radius:10px;padding:14px;margin-bottom:16px;font-size:0.85rem;line-height:1.6;color:var(--muted);">
        <strong style="color:var(--gold);">Your Privacy</strong><br>
        When AI insights are enabled, your health data (steps, calories, sleep, and report summaries) is sent to OpenAI for analysis.
        Raw uploaded files are never sent. You can disable or delete insights at any time.
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;">
        <div>
          <div style="font-weight:600;">Enable AI Insights</div>
          <div class="small-text" style="color:var(--muted);">Allow CheerBud to analyze your data with AI</div>
        </div>
        <label class="toggle-switch">
          <input type="checkbox" id="aiEnabledToggle">
          <span class="toggle-slider"></span>
        </label>
      </div>

      <div id="apiKeySection" style="margin-bottom:16px;">
        <label style="font-size:0.85rem;color:var(--muted);display:block;margin-bottom:6px;">
          OpenAI API Key (optional)
          <span class="small-text" style="display:block;color:var(--gold-soft);">Use your own key for more requests</span>
        </label>
        <input type="password" id="aiApiKeyInput" placeholder="sk-..." style="width:100%;background:#080808;color:var(--text);border:1px solid rgba(212,175,55,0.4);border-radius:10px;padding:10px;" />
      </div>

      <div style="display:flex;gap:8px;">
        <button id="saveAiSettings" class="btn-primary" style="flex:1;">Save</button>
        <button id="closeAiSettingsModal" class="btn-secondary">Cancel</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) overlay.remove();
  });

  document.getElementById('closeAiSettingsModal')?.addEventListener('click', () => overlay.remove());

  try {
    const data = await api('/api/insights/settings');
    document.getElementById('aiEnabledToggle').checked = data.settings?.enabled || false;
    if (data.settings?.apiKey) {
      document.getElementById('aiApiKeyInput').value = data.settings.apiKey;
    }
  } catch {}

  document.getElementById('saveAiSettings')?.addEventListener('click', async () => {
    const enabled = document.getElementById('aiEnabledToggle').checked;
    const apiKey = document.getElementById('aiApiKeyInput').value.trim();

    try {
      await api('/api/insights/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled, ...(apiKey ? { apiKey } : {}) })
      });
      overlay.remove();
      if (typeof window.showToast === 'function') window.showToast('AI settings saved');
    } catch (err) {
      if (typeof window.showToast === 'function') window.showToast(err.message, 'error');
    }
  });
}

async function showSyncModal() {
  const existing = document.querySelector('.modal-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';

  let status = { enabled: false, iCloudAvailable: false, lastSyncedAt: null };
  try {
    const res = await api('/api/sync/status');
    status = res;
  } catch {}

  overlay.innerHTML = `
    <div style="background:var(--bg-elev);border:1px solid var(--border);border-radius:14px;padding:28px;width:min(400px,90%);">
      <h3 style="font-family:Cinzel,serif;color:var(--gold);margin-bottom:12px;">Cloud Backup</h3>

      ${!status.iCloudAvailable ? `
        <div style="background:rgba(255,113,113,0.1);border:1px solid rgba(255,113,113,0.4);border-radius:10px;padding:12px;margin-bottom:16px;font-size:0.85rem;color:var(--danger);">
          iCloud Drive is not available on this Mac. Sign in to iCloud in System Settings to enable backup.
        </div>
      ` : `
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;">
          <div>
            <div style="font-weight:600;">Enable iCloud Backup</div>
            <div class="small-text" style="color:var(--muted);">Sync your data across devices via iCloud Drive</div>
          </div>
          <label class="toggle-switch">
            <input type="checkbox" id="syncEnabledToggle" ${status.enabled ? 'checked' : ''} ${!status.iCloudAvailable ? 'disabled' : ''}>
            <span class="toggle-slider"></span>
          </label>
        </div>

        ${status.lastSyncedAt ? `
          <p class="small-text" style="color:var(--muted);margin-bottom:16px;">
            Last synced: ${new Date(status.lastSyncedAt).toLocaleString()}
          </p>
        ` : ''}

        <button id="triggerSyncBtn" class="btn-secondary" style="width:100%;margin-bottom:12px;">
          Sync Now
        </button>
      `}

      <div style="background:rgba(212,175,55,0.08);border:1px solid rgba(212,175,55,0.2);border-radius:10px;padding:12px;margin-top:8px;font-size:0.82rem;color:var(--muted);line-height:1.6;">
        <strong style="color:var(--gold);">How it works</strong><br>
        Your data is stored in your personal iCloud Drive. Last-write-wins is used for conflicts, with overwritten data saved to a conflicts folder.
      </div>

      <button id="closeSyncModal" class="btn-secondary" style="width:100%;margin-top:12px;">Close</button>
    </div>
  `;
  document.body.appendChild(overlay);

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) overlay.remove();
  });

  document.getElementById('closeSyncModal')?.addEventListener('click', () => overlay.remove());

  document.getElementById('syncEnabledToggle')?.addEventListener('change', async (e) => {
    try {
      await api('/api/sync/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: e.target.checked })
      });
      window.showToast(e.target.checked ? 'iCloud backup enabled' : 'iCloud backup disabled');
      overlay.remove();
      await showSyncModal();
    } catch (err) {
      window.showToast(err.message, 'error');
    }
  });

  document.getElementById('triggerSyncBtn')?.addEventListener('click', async () => {
    const btn = document.getElementById('triggerSyncBtn');
    if (!btn) return;
    btn.disabled = true;
    btn.textContent = 'Syncing...';
    try {
      await api('/api/sync/trigger', { method: 'POST' });
      window.showToast('Sync complete');
      overlay.remove();
    } catch (err) {
      window.showToast(err.message, 'error');
      btn.disabled = false;
      btn.textContent = 'Sync Now';
    }
  });
}
