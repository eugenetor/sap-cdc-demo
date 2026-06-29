/**
 * app.js  –  Shared frontend logic for SAP CDC Demo V2
 *
 * Changes from V1:
 *   • cdcShowLogin / cdcShowRegister now use Default-IdentifierFirst
 *     (One Account recommendation — docs: "use only the Identifier First
 *      screens … instead of the RegistrationLogin screen-set")
 *   • cdcShowGuestInteraction added — launches the Guest Interaction screen
 *     inside Default-Communications for the newsletter subscribe flow
 *   • sendWelcomeEmail helper added — calls server /api/newsletter/send-welcome
 */

'use strict';

window.cdcApp = {
  config:      null,
  currentUser: null,
  ready:       false
};

// ─── 1. Boot ──────────────────────────────────────────────────────────────────
(async function boot() {
  try {
    const res    = await fetch('/api/config');
    const config = await res.json();
    window.cdcApp.config = config;
    applyBrandTheme(config.brand);
    renderBrandElements(config.brand);
    injectGigyaSDK(config.sdkUrl);
    renderNavAuthButtons();
  } catch (e) {
    console.error('Boot failed:', e);
    showToast('Could not load app configuration.', 'error');
  }
})();

// ─── 2. Brand theming ─────────────────────────────────────────────────────────
function applyBrandTheme(brand) {
  if (!brand) return;
  const root = document.documentElement;
  root.style.setProperty('--color-primary',    brand.primaryColor   || '#1a1a2e');
  root.style.setProperty('--color-secondary',  brand.secondaryColor || '#e94560');
  root.style.setProperty('--color-accent',     brand.accentColor    || '#0f3460');
  root.style.setProperty('--color-on-primary', brand.textOnPrimary  || '#ffffff');
  root.style.setProperty('--font-family',      brand.fontFamily     || 'system-ui, sans-serif');
  document.title = brand.name ? `${brand.name} – CDC Demo` : 'CDC Demo';
}

function renderBrandElements(brand) {
  if (!brand) return;
  document.querySelectorAll('[data-brand="logo"]').forEach(el => {
    el.innerHTML = brand.logoUrl
      ? `<img src="${brand.logoUrl}" alt="${brand.name}" style="height:36px;">`
      : (brand.logoText || brand.name);
  });
  document.querySelectorAll('[data-brand="name"]').forEach(el => el.textContent = brand.name);
  document.querySelectorAll('[data-brand="hero-title"]').forEach(el =>
    el.textContent = brand.heroTitle || `Welcome to ${brand.name}`);
  document.querySelectorAll('[data-brand="hero-subtitle"]').forEach(el =>
    el.textContent = brand.heroSubtitle || '');

  const navLinksEl = document.getElementById('brand-nav-links');
  if (navLinksEl && brand.headerLinks?.length) {
    navLinksEl.innerHTML = brand.headerLinks
      .map(l => `<a href="${l.url}" class="nav-link">${l.label}</a>`)
      .join('');
  }
  const featuresEl = document.getElementById('features-grid');
  if (featuresEl && brand.features?.length) {
    featuresEl.innerHTML = brand.features.map(f => `
      <div class="feature-card">
        <div class="feature-icon">${f.icon}</div>
        <h3>${f.title}</h3>
        <p>${f.text}</p>
      </div>`).join('');
  }
}

// ─── 3. Inject Gigya SDK ──────────────────────────────────────────────────────
function injectGigyaSDK(sdkUrl) {
  if (!sdkUrl || sdkUrl.includes('YOUR_CDC')) {
    console.warn('Gigya SDK not loaded – no API key configured.');
    return;
  }
  const s = document.createElement('script');
  s.src   = sdkUrl;
  s.async = true;
  document.head.appendChild(s);
}

// ─── 4. SDK ready ─────────────────────────────────────────────────────────────
window.onGigyaServiceReady = function () {
  console.log('✓ Gigya Web SDK ready');
  window.cdcApp.ready = true;

  gigya.accounts.addEventHandlers({
    onLogin:  handleGigyaLogin,
    onLogout: handleGigyaLogout
  });

  gigya.accounts.getAccountInfo({ callback: function (res) {
    if (res.errorCode === 0) {
      window.cdcApp.currentUser = res;
      onAuthStateChange(true, res);
    } else {
      onAuthStateChange(false, null);
    }
  }});
};

// ─── 5. Auth events ───────────────────────────────────────────────────────────
function handleGigyaLogin(event) {
  console.log('onLogin', event);
  window.cdcApp.currentUser = event;
  onAuthStateChange(true, event);
  showToast(`Welcome, ${event.profile?.firstName || event.profile?.email || 'user'}! 👋`, 'success');
}

function handleGigyaLogout() {
  window.cdcApp.currentUser = null;
  onAuthStateChange(false, null);
  showToast('You have been logged out.', 'info');
}

function onAuthStateChange(isLoggedIn, userInfo) {
  renderNavAuthButtons(isLoggedIn, userInfo);
  updateAuthGatedElements(isLoggedIn);
  if (typeof window.onCdcAuthChange === 'function') {
    window.onCdcAuthChange(isLoggedIn, userInfo);
  }
}

// ─── 6. Nav ───────────────────────────────────────────────────────────────────
function renderNavAuthButtons(isLoggedIn, userInfo) {
  const el = document.getElementById('nav-auth-buttons');
  if (!el) return;
  if (isLoggedIn && userInfo) {
    const name = userInfo.profile?.firstName
      || userInfo.profile?.email?.split('@')[0]
      || 'Account';
    el.innerHTML = `
      <span class="nav-user-greeting">Hi, ${escHtml(name)}</span>
      <a href="/account" class="btn btn-outline btn-sm">My Account</a>
      <a href="/consent" class="btn btn-outline btn-sm">Privacy</a>
      <button class="btn btn-secondary btn-sm" onclick="cdcLogout()">Sign Out</button>`;
  } else {
    el.innerHTML = `
      <a href="/subscribe" class="btn btn-outline btn-sm">📬 Subscribe</a>
      <button class="btn btn-outline btn-sm" onclick="cdcShowLogin()">Sign In</button>
      <button class="btn btn-primary btn-sm" onclick="cdcShowRegister()">Register</button>`;
  }
}

function updateAuthGatedElements(isLoggedIn) {
  document.querySelectorAll('[data-auth="logged-in"]').forEach(el =>
    el.style.display = isLoggedIn ? '' : 'none');
  document.querySelectorAll('[data-auth="logged-out"]').forEach(el =>
    el.style.display = isLoggedIn ? 'none' : '');
}

// ─── 7. Screen-set actions ────────────────────────────────────────────────────

/**
 * Login — uses Default-IdentifierFirst (One Account recommendation).
 * Docs: "use only the Identifier First screens … instead of RegistrationLogin"
 */
window.cdcShowLogin = function (options = {}) {
  if (!window.gigya) { showToast('SDK not ready.', 'error'); return; }
  const ss = window.cdcApp.config?.screenSets?.identifierFirst || 'Default-IdentifierFirst';
  gigya.accounts.showScreenSet({ screenSet: ss, ...options });
};

/**
 * Register — same Identifier First screen-set; on a One Account site the
 * identifier-first flow handles both new and returning users in one screen.
 */
window.cdcShowRegister = function (options = {}) {
  if (!window.gigya) { showToast('SDK not ready.', 'error'); return; }
  const ss = window.cdcApp.config?.screenSets?.identifierFirst || 'Default-IdentifierFirst';
  gigya.accounts.showScreenSet({ screenSet: ss, ...options });
};

/** Profile update screen-set (unchanged from V1) */
window.cdcShowProfileUpdate = function (containerId) {
  if (!window.gigya) { showToast('SDK not ready.', 'error'); return; }
  gigya.accounts.showScreenSet({
    screenSet:   'Default-ProfileUpdate',
    containerID: containerId || null
  });
};

/**
 * Guest Interaction screen — newsletter subscribe flow.
 * Located in Default-Communications, screen ID: gigya-guest-interaction-screen.
 * Docs: "The Guest Interaction screen is located in the Communications screen-set."
 *
 * @param {string} containerId  — DOM element ID to render into
 * @param {object} callbacks    — { onSubmit, onError }
 */
window.cdcShowGuestInteraction = function (containerId, callbacks = {}) {
  if (!window.gigya) { showToast('SDK not ready.', 'error'); return; }
  const ss = window.cdcApp.config?.screenSets?.communications || 'Default-Communications';

  gigya.accounts.showScreenSet({
    screenSet:   ss,
    startScreen: 'gigya-guest-interaction-screen',
    containerID: containerId || null,

    // Fires after each individual screen renders — use to show contextual hints
    onAfterScreenLoad: function (event) {
      console.log('[CDC] guest-interaction screen loaded:', event.currentScreen);
      if (typeof callbacks.onAfterScreenLoad === 'function') callbacks.onAfterScreenLoad(event);
    },

    // Fires after each screen form is submitted — UID may become available here
    // but the flow may not be finished yet (OTP screen may follow)
    onAfterSubmit: function (event) {
      console.log('[CDC] guest-interaction onAfterSubmit screen:', event.currentScreen, event);
      if (typeof callbacks.onAfterSubmit === 'function') callbacks.onAfterSubmit(event);
    },

    // Fires when the ENTIRE screen-set flow finishes (all screens done)
    // This is the correct signal that the user has completed all steps including OTP
    onHide: function (event) {
      console.log('[CDC] guest-interaction onHide', event);
      if (typeof callbacks.onHide === 'function') callbacks.onHide(event);
    },

    onError: function (event) {
      console.warn('[CDC] guest-interaction onError', event);
      if (typeof callbacks.onError === 'function') callbacks.onError(event);
    }
  });
};

window.cdcLogout = function () {
  if (!window.gigya) return;
  gigya.accounts.logout({ callback: function () {} });
};

// ─── 8. Account helpers ───────────────────────────────────────────────────────
window.cdcGetAccount = function (callback) {
  if (!window.gigya) { if (callback) callback(null); return; }
  gigya.accounts.getAccountInfo({
    include: 'profile,data,emails,loginIDs,consents,preferences,subscriptions',
    ignoreInterruptions: true,
    callback: function (res) {
      if (res.errorCode === 0) {
        window.cdcApp.currentUser = res;
        if (callback) callback(res);
      } else {
        if (callback) callback(null);
      }
    }
  });
};

window.cdcSetAccount = function (params, callback) {
  if (!window.gigya) { showToast('SDK not ready.', 'error'); return; }
  console.log('[CDC] setAccountInfo →', JSON.stringify(params, null, 2));
  gigya.accounts.setAccountInfo({
    ...params,
    callback: function (res) {
      console.log('[CDC] setAccountInfo ←', JSON.stringify(res, null, 2));
      if (res.errorCode === 0) {
        if (callback) callback(res, null);
      } else {
        const detail = res.validationErrors
          ? '\n' + res.validationErrors.map(e => `• ${e.fieldName}: ${e.message}`).join('\n')
          : '';
        showToast(`Error ${res.errorCode}: ${res.errorMessage}${detail}`, 'error');
        if (callback) callback(null, res);
      }
    }
  });
};

// ─── 9. Server REST proxy ─────────────────────────────────────────────────────
window.cdcRestCall = async function (namespace, method, params = {}) {
  const res = await fetch(`/api/cdc/${namespace}/${method}`, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(params)
  });
  return res.json();
};

// ─── 9b. Groups REST proxy helper ────────────────────────────────────────────
/**
 * Call any accounts.groups.* REST method via the server proxy.
 * e.g. cdcGroupsCall('registerGroup', { model:'household', groupId:'...' })
 *   → POST /api/cdc/accounts/groups/registerGroup
 *
 * For deeper paths like accounts.groups.invitation.send use:
 *   cdcGroupsCall('invitation/send', { ... })
 */
window.cdcGroupsCall = async function (action, params = {}) {
  const res = await fetch(`/api/cdc/accounts/groups/${action}`, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(params)
  });
  return res.json();
};

// ─── 10. Newsletter: send welcome email via server ────────────────────────────
/**
 * After a lite account is created by the Guest Interaction screen,
 * call this with the user's UID to trigger the Preferences Center email.
 *
 * The server calls accounts.prefCenter.sendEmail which sends the Preferences Center
 * invite email configured in CDC Console → User Interfacing → Email Templates.
 */
window.sendWelcomeEmail = async function (email) {
  if (!email) return { ok: false, errorMessage: 'No email provided' };
  try {
    const res = await fetch('/api/newsletter/send-welcome', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ email })
    });
    return res.json();
  } catch (e) {
    return { ok: false, errorMessage: e.message };
  }
};

// ─── 11. Preference path helper (unchanged from V1) ──────────────────────────
window.getPref = function (prefsObj, dotId) {
  return dotId.split('.').reduce((o, k) => o?.[k], prefsObj) || {};
};

// ─── 12. Toast ────────────────────────────────────────────────────────────────
window.showToast = function (message, type = 'info') {
  let c = document.getElementById('toast-container');
  if (!c) { c = document.createElement('div'); c.id = 'toast-container'; document.body.appendChild(c); }
  const t = document.createElement('div');
  t.className = `toast toast-${type}`;
  t.textContent = message;
  c.appendChild(t);
  setTimeout(() => t.classList.add('toast-visible'), 10);
  setTimeout(() => { t.classList.remove('toast-visible'); setTimeout(() => t.remove(), 400); }, 3500);
};

// ─── 13. Modal helpers ────────────────────────────────────────────────────────
window.openModal  = id => { const el = document.getElementById(id); if (el) el.style.display = 'flex'; };
window.closeModal = id => { const el = document.getElementById(id); if (el) el.style.display = 'none'; };
document.addEventListener('click', e => {
  if (e.target.classList.contains('modal-backdrop')) e.target.style.display = 'none';
});

// ─── 14. Utility ─────────────────────────────────────────────────────────────
window.escHtml = str => !str ? '' : String(str)
  .replace(/[&<>"']/g, m => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[m]));
