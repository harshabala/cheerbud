let currentPin = "";
let selectedUserId = null;
let users = [];
let onLoginSuccessHandler = () => {};

export let onSwitchUser = () => {};
export let onAddUser = () => {};

export function setLoginHandlers({ onLoginSuccess } = {}) {
  if (typeof onLoginSuccess === 'function') {
    onLoginSuccessHandler = onLoginSuccess;
  }
}

export function handleLoginSuccess(data) {
  onLoginSuccessHandler(data);
}

function hasStoredAdminSession() {
  return Boolean(localStorage.getItem('sessionId') && localStorage.getItem('isAdmin') === 'true');
}

function parseUsersResponse(data) {
  if (Array.isArray(data)) return data;
  return data?.users || [];
}

function ensureLoginSubmitButton() {
  const pinPad = document.getElementById('pinPad');
  if (!pinPad || pinPad.querySelector('[data-action="submit-pin"]')) return;

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn-primary';
  button.dataset.action = 'submit-pin';
  button.textContent = 'Log In';
  button.style.width = '100%';
  button.style.marginTop = '14px';
  button.addEventListener('click', () => {
    void attemptLogin();
  });

  pinPad.appendChild(button);
}

function updateAddUserAffordance() {
  const showAddUserBtn = document.getElementById('showAddUserBtn');
  const addUserDivider = document.querySelector('.login-footer-divider');
  const canAddUsers = hasStoredAdminSession();

  if (showAddUserBtn) {
    showAddUserBtn.classList.toggle('hidden', !canAddUsers);
  }

  if (addUserDivider) {
    addUserDivider.classList.toggle('hidden', !canAddUsers);
  }
}

async function loadPublicUsers() {
  const res = await fetch('/api/auth/users');
  if (!res.ok) return [];

  const data = await res.json().catch(() => ({}));
  return parseUsersResponse(data);
}

async function loadSetupStatus() {
  const res = await fetch('/api/setup/status');
  if (!res.ok) return null;
  return res.json().catch(() => null);
}

export async function showLoginScreen() {
  const loginScreen = document.getElementById('loginScreen');
  const onboardingScreen = document.getElementById('onboardingScreen');
  const userSelect = document.getElementById('userSelect');
  const pinPad = document.getElementById('pinPad');
  const addUserSection = document.getElementById('addUserSection');
  const subtitle = document.querySelector('.login-subtitle');
  
  if (typeof window.setAppShellVisible === 'function') window.setAppShellVisible(false);
  if (typeof window.setFocusedPanel === 'function') window.setFocusedPanel(null);
  if (loginScreen) loginScreen.classList.remove('hidden');
  if (onboardingScreen) onboardingScreen.classList.add('hidden');
  if (userSelect) {
    userSelect.classList.add('hidden');
    userSelect.innerHTML = '';
  }
  if (pinPad) pinPad.classList.remove('hidden');
  if (addUserSection) addUserSection.classList.add('hidden');
  if (subtitle) subtitle.textContent = 'Health Dashboard';
  users = [];
  selectedUserId = null;
  ensureLoginSubmitButton();
  
  try {
    users = await loadPublicUsers();
  } catch {}

  if (users.length === 0) {
    try {
      const setupStatus = await loadSetupStatus();
      if (setupStatus && setupStatus.hasUsers === false) {
        if (typeof window.showOnboarding === 'function') {
          hideLoginScreen();
          window.showOnboarding();
          return;
        }
      }
    } catch {}
  }

  if (users.length > 0) {
    renderUserSelect();
  } else {
    updateAddUserAffordance();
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
  
  selectedUserId = null;
  container.classList.remove('hidden');
  pinPad.classList.add('hidden');

  container.replaceChildren();
  const fragment = document.createDocumentFragment();

  users.forEach((user) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'user-select-btn';
    button.dataset.userId = user.id;
    button.textContent = user.name || 'Unknown';
    button.addEventListener('click', () => {
      selectedUserId = button.dataset.userId;
      container.querySelectorAll('.user-select-btn').forEach((entry) => entry.classList.remove('selected'));
      button.classList.add('selected');
      container.classList.add('hidden');
      pinPad.classList.remove('hidden');
      if (subtitle) subtitle.textContent = users.find((entry) => entry.id === selectedUserId)?.name || '';
      resetPin();
    });
    fragment.appendChild(button);
  });

  container.appendChild(fragment);
  
  if (subtitle) subtitle.textContent = 'Health Dashboard';
  updateAddUserAffordance();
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
  document.getElementById('pinDots')?.setAttribute('aria-label', `PIN digits entered: ${currentPin.length}`);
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
    
    handleLoginSuccess(data);
  } catch (err) {
    if (errorEl) {
      errorEl.textContent = 'Connection error';
      errorEl.classList.remove('hidden');
    }
    shakeDots();
  }
}

export function showAddUser() {
  if (!hasStoredAdminSession()) return;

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
  updateAddUserAffordance();
  if (users.length > 0) renderUserSelect();
}

export function initLoginEvents() {
  document.addEventListener('click', e => {
    // closest() so clicks on an icon inside a keypad button still resolve to the button.
    const target = e.target.closest ? e.target.closest('[data-digit], [data-action]') || e.target : e.target;
    const digit = target.dataset?.digit;
    if (digit !== undefined) {
      handleDigit(digit);
    }

    if (target.dataset?.action === 'backspace') {
      handleBackspace();
    }

    if (target.dataset?.action === 'clear') {
      handleClear();
    }

    if (target.dataset?.action === 'submit-pin') {
      void attemptLogin();
    }
  });

  // Physical keyboard support for the PIN pad (digits, Backspace, Enter, Escape).
  document.addEventListener('keydown', (e) => {
    const loginScreen = document.getElementById('loginScreen');
    const pinPad = document.getElementById('pinPad');
    if (!loginScreen || loginScreen.classList.contains('hidden')) return;
    if (!pinPad || pinPad.classList.contains('hidden') || !selectedUserId) return;
    if (e.target.closest?.('input, textarea, select') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^\d$/.test(e.key)) {
      e.preventDefault();
      void handleDigit(e.key);
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      handleBackspace();
    } else if (e.key === 'Escape') {
      handleClear();
    } else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') {
      e.preventDefault();
      void attemptLogin();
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
  updateAddUserAffordance();
  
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
