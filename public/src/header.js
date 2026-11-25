export function renderHeader(name, isAdmin) {
  const avatar = document.getElementById('userAvatar');
  const userName = document.getElementById('userName');
  const manageUsersBtn = document.getElementById('manageUsersBtn');
  
  if (avatar) avatar.textContent = name ? name[0].toUpperCase() : '?';
  if (userName) {
    userName.textContent = name || 'Me';
    userName.title = name || 'Me';
  }
  if (manageUsersBtn) {
    manageUsersBtn.style.display = isAdmin ? 'block' : 'none';
  }
}

function focusPanel(panelId = null) {
  if (typeof window.setFocusedPanel === 'function') {
    window.setFocusedPanel(panelId);
  }
}

export function revealModal(overlay) {
  const card = overlay.querySelector('.modal-card') || overlay;
  const heading = overlay.querySelector('h3, h2');
  if (heading) {
    heading.id = heading.id || `modal-title-${Date.now()}`;
    card.setAttribute('aria-labelledby', heading.id);
    overlay.setAttribute('aria-labelledby', heading.id);
  }
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('tabindex', '-1');
  overlay.setAttribute('role', 'presentation');
  overlay.returnFocusTo = document.activeElement;

  const focusableSelector = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

  const onKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeModal(overlay);
      return;
    }
    if (event.key === 'Tab') {
      const focusables = Array.from(overlay.querySelectorAll(focusableSelector)).filter(
        el => el.offsetParent !== null || (typeof el.getClientRects === 'function' && el.getClientRects().length > 0)
      );
      if (focusables.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey) {
        if (document.activeElement === first || !overlay.contains(document.activeElement)) {
          event.preventDefault();
          last.focus();
        }
      } else {
        if (document.activeElement === last || !overlay.contains(document.activeElement)) {
          event.preventDefault();
          first.focus();
        }
      }
    }
  };

  overlay._cleanupFocusTrap = () => {
    document.removeEventListener('keydown', onKeyDown, true);
  };
  document.addEventListener('keydown', onKeyDown, true);

  requestAnimationFrame(() => {
    overlay.classList.add('is-visible');
    const firstFocusable = overlay.querySelector('input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])');
    if (firstFocusable) {
      firstFocusable.focus();
    } else {
      card.focus();
    }
  });
}

export function closeModal(overlay) {
  if (!overlay) return;
  if (typeof overlay._cleanupFocusTrap === 'function') {
    overlay._cleanupFocusTrap();
    overlay._cleanupFocusTrap = null;
  }
  if (overlay.returnFocusTo instanceof HTMLElement && overlay.returnFocusTo.isConnected) {
    overlay.returnFocusTo.focus();
  }
  overlay.classList.remove('is-visible');
  const remove = () => overlay.remove();
  overlay.addEventListener('transitionend', remove, { once: true });
  setTimeout(remove, 260);
}

export function showDestructiveConfirmModal({ title, message, confirmText = 'Delete', onConfirm }) {
  const existing = document.querySelector('.modal-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal-card" role="dialog" aria-modal="true" style="padding:24px;width:min(400px,90%);text-align:center;">
      <div style="width:48px;height:48px;border-radius:50%;background:var(--danger-tint);color:var(--danger);display:flex;align-items:center;justify-content:center;margin:0 auto 14px auto;font-size:1.4rem;font-weight:700;">!</div>
      <h3 style="font-family:'Instrument Serif',serif;color:var(--primary);margin-bottom:8px;">${title}</h3>
      <p class="small-text" style="color:var(--muted);margin-bottom:20px;line-height:1.5;">${message}</p>
      <div style="display:flex;gap:8px;">
        <button type="button" id="confirmCancelBtn" class="btn-secondary" style="flex:1;">Cancel</button>
        <button type="button" id="confirmDestructiveBtn" class="btn-danger" style="flex:1;">${confirmText}</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  revealModal(overlay);

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeModal(overlay);
  });

  const cancelBtn = document.getElementById('confirmCancelBtn');
  const confirmBtn = document.getElementById('confirmDestructiveBtn');

  cancelBtn?.addEventListener('click', () => closeModal(overlay));
  cancelBtn?.focus();

  confirmBtn?.addEventListener('click', async () => {
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'Deleting...';
    try {
      await onConfirm();
      closeModal(overlay);
    } catch (err) {
      confirmBtn.disabled = false;
      confirmBtn.textContent = confirmText;
      if (typeof window.showToast === 'function') {
        window.showToast(err.message || 'Operation failed', 'error');
      }
    }
  });
}

if (typeof window !== 'undefined') {
  window.showDestructiveConfirmModal = showDestructiveConfirmModal;
}

export function initHeaderEvents() {
  const dropdownBtn = document.getElementById('userDropdownBtn');
  const dropdownMenu = document.getElementById('userDropdownMenu');
  const logoutBtn = document.getElementById('logoutBtn');
  const myProfileBtn = document.getElementById('myProfileBtn');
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

  myProfileBtn?.addEventListener('click', async () => {
    dropdownMenu?.classList.remove('open');
    await showProfileModal();
  });
  
  changePinBtn?.addEventListener('click', () => {
    dropdownMenu?.classList.remove('open');
    showChangePinDialog();
  });
  
  manageUsersBtn?.addEventListener('click', async () => {
    dropdownMenu?.classList.remove('open');
    await loadUsersPanel();
    settingsPanel?.classList.add('open');
    focusPanel('settingsPanel');
  });

  aiSettingsBtn?.addEventListener('click', async () => {
    dropdownMenu?.classList.remove('open');
    await showAiSettingsModal();
  });
  
  closeSettingsBtn?.addEventListener('click', () => {
    settingsPanel?.classList.remove('open');
    focusPanel(null);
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

async function showProfileModal() {
  const existing = document.querySelector('.modal-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal-card" role="dialog" aria-modal="true" style="padding:28px;width:min(420px,90%);">
      <h3 style="font-family:'Instrument Serif',serif;color:var(--primary);margin-bottom:12px;">My Profile</h3>
      <p class="small-text" id="profileMeta" style="margin-bottom:16px;color:var(--muted);">Loading your details...</p>

      <form id="profileForm" class="form-stack">
        <label>
          Display Name
          <input type="text" id="profileNameInput" name="name" placeholder="Your name" maxlength="80" required />
        </label>
        <p class="small-text" style="color:var(--muted);margin-top:-2px;">
          Change your PIN from the menu if you need to update account access.
        </p>
        <div style="display:flex;gap:8px;margin-top:8px;">
          <button type="submit" id="saveProfileBtn" class="btn-primary" style="flex:1;">Save</button>
          <button type="button" id="closeProfileModal" class="btn-secondary">Close</button>
        </div>
      </form>
    </div>
  `;
  document.body.appendChild(overlay);
  revealModal(overlay);

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeModal(overlay);
  });

  document.getElementById('closeProfileModal')?.addEventListener('click', () => closeModal(overlay));

  const nameInput = document.getElementById('profileNameInput');
  const meta = document.getElementById('profileMeta');
  const saveBtn = document.getElementById('saveProfileBtn');
  let currentUser = null;

  try {
    const data = await api('/api/users/me');
    currentUser = data.user || null;
    if (nameInput) {
      nameInput.value = currentUser?.name || '';
      nameInput.focus();
      nameInput.select();
    }
    if (meta) {
      meta.textContent = currentUser?.isAdmin
        ? 'Admin account'
        : 'Family member account';
    }
  } catch (err) {
    if (meta) meta.textContent = 'Could not load your account details.';
    if (typeof window.showToast === 'function') window.showToast(err.message, 'error');
  }

  document.getElementById('profileForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const nextName = nameInput?.value.trim() || '';

    if (!nextName) {
      if (typeof window.showToast === 'function') window.showToast('Enter a display name', 'error');
      return;
    }

    if (nextName === (currentUser?.name || '')) {
      closeModal(overlay);
      return;
    }

    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving...';
    }

    try {
      const data = await api('/api/users/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: nextName })
      });
      currentUser = data.user || currentUser;
      window.updateSessionProfile?.({
        name: currentUser?.name || nextName,
        isAdmin: Boolean(currentUser?.isAdmin)
      });
      renderHeader(currentUser?.name || nextName, Boolean(currentUser?.isAdmin));
      closeModal(overlay);
      if (typeof window.showToast === 'function') window.showToast('Profile updated');
    } catch (err) {
      if (typeof window.showToast === 'function') window.showToast(err.message, 'error');
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Save';
      }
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

    list.replaceChildren();
    const fragment = document.createDocumentFragment();
    users.forEach((u) => fragment.appendChild(createUserListItem(u)));
    list.appendChild(fragment);
    
    if (maxNote) maxNote.classList.toggle('flow-hidden', users.length < 6);
    if (addForm) addForm.classList.toggle('flow-hidden', users.length >= 6);
  } catch (err) {
    list.replaceChildren();
    const message = document.createElement('p');
    message.className = 'small-text';
    message.textContent = 'Failed to load users';
    list.appendChild(message);
  }
}

function createUserListItem(user) {
  const item = document.createElement('div');
  item.className = 'user-list-item';

  const info = document.createElement('div');
  info.className = 'user-list-info';

  const avatar = document.createElement('div');
  avatar.className = 'user-avatar';
  avatar.style.width = '32px';
  avatar.style.height = '32px';
  avatar.style.fontSize = '0.85rem';
  const name = typeof user?.name === 'string' ? user.name.trim() : '';
  avatar.textContent = name ? name[0].toUpperCase() : '?';

  const nameLabel = document.createElement('span');
  nameLabel.className = 'user-list-name';
  nameLabel.textContent = name || 'Unknown';
  nameLabel.title = name || 'Unknown';

  info.append(avatar, nameLabel);

  if (user?.isAdmin) {
    const badge = document.createElement('span');
    badge.className = 'user-list-badge';
    badge.textContent = 'Admin';
    info.appendChild(badge);
  }

  const actions = document.createElement('div');
  actions.className = 'user-list-actions';

  if (!user?.isAdmin) {
    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'btn-danger';
    deleteBtn.type = 'button';
    deleteBtn.dataset.deleteUser = user?.id ?? '';
    deleteBtn.textContent = 'Delete';
    deleteBtn.addEventListener('click', () => {
      const userId = deleteBtn.dataset.deleteUser;
      showDestructiveConfirmModal({
        title: 'Delete User Account',
        message: 'Are you sure you want to delete this user and all their health records? This action cannot be undone.',
        confirmText: 'Delete User',
        onConfirm: async () => {
          const res = await fetch(`/api/users/${encodeURIComponent(userId)}`, {
            method: 'DELETE',
            headers: { 'x-session-id': localStorage.getItem('sessionId') || '' }
          });
          if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            throw new Error(data.error || 'Delete failed');
          }
          await loadUsersPanel();
          if (typeof window.showToast === 'function') window.showToast('User deleted');
        }
      });
    });
    actions.appendChild(deleteBtn);
  }

  item.append(info, actions);
  return item;
}

function showChangePinDialog() {
  const existing = document.querySelector('.modal-overlay');
  if (existing) existing.remove();
  
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal-card" role="dialog" aria-modal="true" style="padding:24px;width:min(360px,90%);text-align:center;">
      <h3 style="font-family:'Instrument Serif',serif;color:var(--primary);margin-bottom:16px;">Change PIN</h3>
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
  revealModal(overlay);
  
  overlay.addEventListener('click', e => {
    if (e.target === overlay) closeModal(overlay);
  });
  
  document.getElementById('cancelPinChange')?.addEventListener('click', () => closeModal(overlay));
  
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
      
      closeModal(overlay);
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
    <div class="modal-card" role="dialog" aria-modal="true" style="padding:28px;width:min(440px,90%);">
      <h3 style="font-family:'Instrument Serif',serif;color:var(--primary);margin-bottom:12px;">AI Health Insights</h3>

      <div style="background:var(--primary-tint);border:1px solid rgba(45,90,71,0.12);border-radius:10px;padding:14px;margin-bottom:16px;font-size:0.85rem;line-height:1.6;color:var(--text-secondary);">
        <strong style="color:var(--primary);">Your Privacy</strong><br>
        When AI insights are enabled, your health data (steps, calories, sleep, and report summaries) is sent to the selected AI provider for analysis.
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

      <div style="margin-bottom:14px;">
        <label for="aiProviderSelect" style="font-size:0.85rem;color:var(--muted);display:block;margin-bottom:6px;">AI Provider</label>
        <select id="aiProviderSelect" style="width:100%;background:var(--bg);color:var(--text);border:1px solid var(--border-strong);border-radius:10px;padding:10px;font-size:0.9rem;">
          <option value="openai">OpenAI (GPT-4o Mini)</option>
          <option value="gemini">Google Gemini (2.0 Flash)</option>
        </select>
      </div>

      <div id="apiKeySection" style="margin-bottom:14px;">
        <label for="aiApiKeyInput" style="font-size:0.85rem;color:var(--muted);display:block;margin-bottom:6px;">
          API Key (optional)
          <span class="small-text" style="display:block;color:var(--accent);">Use your own key for more requests</span>
        </label>
        <input type="password" id="aiApiKeyInput" placeholder="sk-... or your Gemini key" style="width:100%;background:var(--bg);color:var(--text);border:1px solid var(--border-strong);border-radius:10px;padding:10px;" />
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;">
        <div>
          <div style="font-weight:600;">Enhanced PDF Parsing</div>
          <div class="small-text" style="color:var(--muted);">Use liteparse for better report extraction</div>
        </div>
        <label class="toggle-switch">
          <input type="checkbox" id="liteParseToggle">
          <span class="toggle-slider"></span>
        </label>
      </div>

      <div style="display:flex;gap:8px;">
        <button id="saveAiSettings" class="btn-primary" style="flex:1;">Save</button>
        <button id="closeAiSettingsModal" class="btn-secondary">Cancel</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  revealModal(overlay);

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeModal(overlay);
  });

  document.getElementById('closeAiSettingsModal')?.addEventListener('click', () => closeModal(overlay));

  try {
    const data = await api('/api/insights/settings');
    document.getElementById('aiEnabledToggle').checked = data.settings?.enabled || false;
    document.getElementById('aiProviderSelect').value = data.settings?.provider || 'openai';
    if (data.settings?.hasApiKey) {
      document.getElementById('aiApiKeyInput').placeholder = 'Key saved. Enter a new key to replace it';
    }
    document.getElementById('liteParseToggle').checked = data.settings?.liteParseEnabled || false;
  } catch {}

  document.getElementById('saveAiSettings')?.addEventListener('click', async () => {
    const enabled = document.getElementById('aiEnabledToggle').checked;
    const provider = document.getElementById('aiProviderSelect').value;
    const apiKey = document.getElementById('aiApiKeyInput').value.trim();
    const liteParseEnabled = document.getElementById('liteParseToggle').checked;

    try {
      await api('/api/insights/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled,
          provider,
          ...(apiKey ? { apiKey } : {}),
          liteParseEnabled
        })
      });
      closeModal(overlay);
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
    <div class="modal-card" role="dialog" aria-modal="true" style="padding:28px;width:min(400px,90%);">
      <h3 style="font-family:'Instrument Serif',serif;color:var(--primary);margin-bottom:12px;">Cloud Backup</h3>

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

      <div style="background:var(--primary-tint);border:1px solid rgba(45,90,71,0.12);border-radius:10px;padding:12px;margin-top:8px;font-size:0.82rem;color:var(--text-secondary);line-height:1.6;">
        <strong style="color:var(--primary);">How it works</strong><br>
        Your data is stored in your personal iCloud Drive. Last-write-wins is used for conflicts, with overwritten data saved to a conflicts folder.
      </div>

      <button id="closeSyncModal" class="btn-secondary" style="width:100%;margin-top:12px;">Close</button>
    </div>
  `;
  document.body.appendChild(overlay);
  revealModal(overlay);

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeModal(overlay);
  });

  document.getElementById('closeSyncModal')?.addEventListener('click', () => closeModal(overlay));

  document.getElementById('syncEnabledToggle')?.addEventListener('change', async (e) => {
    try {
      await api('/api/sync/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: e.target.checked })
      });
      window.showToast(e.target.checked ? 'iCloud backup enabled' : 'iCloud backup disabled');
      closeModal(overlay);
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
      closeModal(overlay);
    } catch (err) {
      window.showToast(err.message, 'error');
      btn.disabled = false;
      btn.textContent = 'Sync Now';
    }
  });
}
