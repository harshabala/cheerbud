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
