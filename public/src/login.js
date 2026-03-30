let currentPin = "";
let selectedUserId = null;
let users = [];

export let onLoginSuccess = () => {};
export let onSwitchUser = () => {};
export let onAddUser = () => {};

export async function showLoginScreen() {
  const loginScreen = document.getElementById('loginScreen');
  const mainContainer = document.querySelector('main.container');
  
  if (mainContainer) mainContainer.style.display = 'none';
  if (loginScreen) loginScreen.classList.remove('hidden');
  
  try {
    const res = await fetch('/api/users');
    if (res.ok) {
      const data = await res.json();
      users = data.users || [];
    }
  } catch {}

  if (users.length > 0) {
    renderUserSelect();
    const showUserListBtn = document.getElementById('showUserListBtn');
    const showAddUserBtn = document.getElementById('showAddUserBtn');
    if (showUserListBtn) showUserListBtn.classList.remove('hidden');
    if (showAddUserBtn) showAddUserBtn.classList.remove('hidden');
  }
  
  resetPin();
}

export function hideLoginScreen() {
  const loginScreen = document.getElementById('loginScreen');
  if (loginScreen) loginScreen.classList.add('hidden');
}

function renderUserSelect() {
  const container = document.getElementById('userSelect');
  const pinPad = document.getElementById('pinPad');
  const subtitle = document.querySelector('.login-subtitle');
  
  if (!container || !pinPad) return;
  
  container.classList.remove('hidden');
  pinPad.classList.add('hidden');
  
  container.innerHTML = users.map(u => `
    <button class="user-select-btn" data-user-id="${u.id}">
      ${u.name}
    </button>
  `).join('');
  
  if (subtitle) subtitle.textContent = 'Health Dashboard';
  
  container.querySelectorAll('.user-select-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      selectedUserId = btn.dataset.userId;
      container.querySelectorAll('.user-select-btn').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      container.classList.add('hidden');
      pinPad.classList.remove('hidden');
      if (subtitle) subtitle.textContent = users.find(u => u.id === selectedUserId)?.name || '';
      resetPin();
    });
  });
}

function resetPin() {
  currentPin = '';
  updatePinDots();
}

function updatePinDots() {
  const dots = document.querySelectorAll('#pinDots .pin-dot');
  dots.forEach((dot, i) => {
    dot.classList.toggle('filled', i < currentPin.length);
    dot.classList.remove('error');
  });
}

function shakeDots() {
  const dots = document.querySelectorAll('#pinDots .pin-dot');
  dots.forEach(dot => {
    dot.classList.add('error');
    dot.classList.remove('filled');
  });
  setTimeout(resetPin, 600);
}

export async function handleDigit(digit) {
  if (currentPin.length >= 6) return;
  currentPin += digit;
  updatePinDots();
  
  if (currentPin.length === 6) {
    await attemptLogin();
  }
}

export function handleBackspace() {
  currentPin = currentPin.slice(0, -1);
  updatePinDots();
}

export function handleClear() {
  currentPin = '';
  updatePinDots();
}

export async function attemptLogin() {
  if (!selectedUserId || currentPin.length < 4) {
    shakeDots();
    return;
  }
  
  const errorEl = document.getElementById('loginError');
  if (errorEl) errorEl.classList.add('hidden');
  
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: selectedUserId, pin: currentPin })
    });
    
    const data = await res.json();
    
    if (!res.ok) {
      if (errorEl) {
        errorEl.textContent = data.error || 'Login failed';
        errorEl.classList.remove('hidden');
      }
      shakeDots();
      return;
    }
    
    onLoginSuccess(data);
  } catch (err) {
    if (errorEl) {
      errorEl.textContent = 'Connection error';
      errorEl.classList.remove('hidden');
    }
    shakeDots();
  }
}

export function showAddUser() {
  const addSection = document.getElementById('addUserSection');
  const userSelect = document.getElementById('userSelect');
  const pinPad = document.getElementById('pinPad');
  if (addSection) addSection.classList.remove('hidden');
  if (userSelect) userSelect.classList.add('hidden');
  if (pinPad) pinPad.classList.add('hidden');
}

export function hideAddUser() {
  const addSection = document.getElementById('addUserSection');
  if (addSection) addSection.classList.add('hidden');
  if (users.length > 0) renderUserSelect();
}

export function initLoginEvents() {
  document.addEventListener('click', e => {
    const digit = e.target.dataset.digit;
    if (digit !== undefined) {
      handleDigit(digit);
    }
    
    if (e.target.dataset.action === 'backspace') {
      handleBackspace();
    }
    
    if (e.target.dataset.action === 'clear') {
      handleClear();
    }
  });
  
  document.getElementById('showUserListBtn')?.addEventListener('click', () => {
    const container = document.getElementById('userSelect');
    const pinPad = document.getElementById('pinPad');
    const subtitle = document.querySelector('.login-subtitle');
    selectedUserId = null;
    if (container) container.classList.remove('hidden');
    if (pinPad) pinPad.classList.add('hidden');
    if (subtitle) subtitle.textContent = 'Health Dashboard';
    resetPin();
  });
  
  document.getElementById('showAddUserBtn')?.addEventListener('click', showAddUser);
  document.getElementById('cancelAddUser')?.addEventListener('click', hideAddUser);
  
  document.getElementById('addUserForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.target;
    const name = form.name.value.trim();
    const pin = form.pin.value;
    
    if (!name || !/^\d{4,6}$/.test(pin)) {
      if (typeof window.showToast === 'function') {
        window.showToast('Please enter a name and 4-6 digit PIN', 'error');
      }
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
        if (typeof window.showToast === 'function') {
          window.showToast(data.error || 'Failed to create user', 'error');
        }
        return;
      }
      
      form.reset();
      hideAddUser();
      users.push(data.user);
      renderUserSelect();
      if (typeof window.showToast === 'function') {
        window.showToast(`User "${name}" created`);
      }
    } catch (err) {
      if (typeof window.showToast === 'function') {
        window.showToast('Connection error', 'error');
      }
    } finally {
      btn.disabled = false;
      btn.textContent = 'Create User';
    }
  });
}
