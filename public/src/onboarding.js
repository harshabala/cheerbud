import { handleLoginSuccess } from './login.js';

let currentPin = "";
let currentField = null;

export function showOnboarding() {
  const screen = document.getElementById('onboardingScreen');
  const loginScreen = document.getElementById('loginScreen');
  
  if (loginScreen) loginScreen.classList.add('hidden');
  if (typeof window.setAppShellVisible === 'function') window.setAppShellVisible(false);
  if (screen) screen.classList.remove('hidden');
  
  resetPin();
}

export function hideOnboarding() {
  const screen = document.getElementById('onboardingScreen');
  if (screen) screen.classList.add('hidden');
}

function resetPin() {
  currentPin = '';
  updateDots();
}

function updateDots() {
  const dots = document.querySelectorAll('#onboardingPinDots .pin-dot');
  dots.forEach((dot, i) => {
    dot.classList.toggle('filled', i < currentPin.length);
    dot.classList.remove('error');
  });
}

export async function handleDigit(digit) {
  if (currentPin.length >= 6) return;
  currentPin += digit;
  updateDots();
}

export function handleBackspace() {
  currentPin = currentPin.slice(0, -1);
  updateDots();
}

export function handleClear() {
  currentPin = '';
  updateDots();
}

export function initOnboardingEvents() {
  const form = document.getElementById('onboardingForm');
  const errorEl = document.getElementById('onboardingError');
  
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    
    const name = form.name.value.trim();
    const pin = form.pin.value;
    const pinConfirm = form.pinConfirm.value;
    
    if (!name) {
      if (errorEl) { errorEl.textContent = 'Please enter your name'; errorEl.classList.remove('hidden'); }
      return;
    }
    
    if (!/^\d{4,6}$/.test(pin)) {
      if (errorEl) { errorEl.textContent = 'PIN must be 4-6 digits'; errorEl.classList.remove('hidden'); }
      return;
    }
    
    if (pin !== pinConfirm) {
      if (errorEl) { errorEl.textContent = 'PINs do not match'; errorEl.classList.remove('hidden'); }
      form.pinConfirm.value = '';
      currentPin = '';
      updateDots();
      return;
    }
    
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span>Setting up...';
    
    if (errorEl) errorEl.classList.add('hidden');
    
    try {
      const res = await fetch('/api/setup/owner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, pin })
      });
      
      const data = await res.json();
      const createdUser = data?.user;
      
      if (!res.ok) {
        if (errorEl) { errorEl.textContent = data.error || 'Setup failed'; errorEl.classList.remove('hidden'); }
        return;
      }

      if (!createdUser?.id) {
        if (errorEl) { errorEl.textContent = 'Setup completed but no user was returned'; errorEl.classList.remove('hidden'); }
        return;
      }
      
      const loginRes = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: createdUser.id, pin })
      });
      
      const loginData = await loginRes.json();
      
      if (!loginRes.ok) {
        if (errorEl) { errorEl.textContent = 'User created but login failed. Please log in.'; errorEl.classList.remove('hidden'); }
        setTimeout(() => {
          hideOnboarding();
          if (typeof window.showLoginScreen === 'function') window.showLoginScreen();
        }, 2000);
        return;
      }
      
      hideOnboarding();

      handleLoginSuccess(loginData);

      if (localStorage.getItem('sessionId') !== loginData.sessionId) {
        localStorage.setItem('sessionId', loginData.sessionId);
        localStorage.setItem('userId', loginData.userId);
        localStorage.setItem('userName', loginData.name);
        localStorage.setItem('isAdmin', String(loginData.isAdmin));
        window.location.reload();
      }
    } catch (err) {
      if (errorEl) { errorEl.textContent = 'Setup failed. Please try again.'; errorEl.classList.remove('hidden'); }
    } finally {
      btn.disabled = false;
      btn.textContent = 'Get Started';
    }
  });
  
  document.addEventListener('click', e => {
    const digit = e.target.dataset.digit;
    if (digit !== undefined) {
      handleDigit(digit);
      if (currentField && currentPin.length <= 6) {
        currentField.value = currentPin;
      }
    }
    if (e.target.dataset.action === 'backspace') handleBackspace();
    if (e.target.dataset.action === 'clear') handleClear();
  });
  
  form?.querySelectorAll('input[type="password"]').forEach(input => {
    input.addEventListener('focus', () => { currentField = input; currentPin = input.value; updateDots(); });
    input.addEventListener('input', () => { currentPin = input.value; updateDots(); });
  });
}
