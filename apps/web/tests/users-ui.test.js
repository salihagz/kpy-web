'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const VIEWS_DIR = path.resolve(__dirname, '../public/assets/js/views');

function readView(name) {
  return readFileSync(path.join(VIEWS_DIR, name), 'utf8');
}

function makeMockEl(tag) {
  return {
    tagName: (tag || 'div').toUpperCase(),
    _children: [],
    _listeners: {},
    style: {},
    id: '',
    className: '',
    textContent: '',
    value: '',
    type: '',
    disabled: false,
    checked: false,
    rows: 0,
    _innerHTML: '',
    setAttribute: function (k, v) { this['_a_' + k] = v; },
    getAttribute: function (k) { return this['_a_' + k] || null; },
    appendChild: function (child) { this._children.push(child); return child; },
    insertBefore: function (node, ref) {
      const idx = this._children.indexOf(ref);
      if (idx >= 0) this._children.splice(idx, 0, node);
      else this._children.push(node);
      return node;
    },
    addEventListener: function (t, fn) {
      if (!this._listeners[t]) this._listeners[t] = [];
      this._listeners[t].push(fn);
    },
    querySelector: function (sel) {
      if (sel === '.app-footer') return makeMockEl('div');
      return null;
    },
    querySelectorAll: function () { return []; },
    classList: {
      _c: [],
      add: function (c) { if (!this._c.includes(c)) this._c.push(c); },
      remove: function (c) { this._c = this._c.filter(x => x !== c); },
      toggle: function (c, f) {
        if (f === true) this.add(c);
        else if (f === false) this.remove(c);
        else { const i = this._c.indexOf(c); if (i >= 0) this._c.splice(i, 1); else this._c.push(c); }
      },
      contains: function (c) { return this._c.includes(c); },
    },
    remove: function () {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = v; this._children = []; },
  };
}

function buildMockDocument() {
  const ids = {};
  function makeTrackedEl(tag) {
    const el = makeMockEl(tag);
    const orig = el.appendChild.bind(el);
    el.appendChild = function (child) {
      if (child && child.id) ids[child.id] = child;
      return orig(child);
    };
    return el;
  }
  return {
    createElement: function (tag) { return makeTrackedEl(tag); },
    createTextNode: function (t) { return { nodeValue: t, textContent: t }; },
    getElementById: function (id) { return ids[id] || null; },
    querySelectorAll: function () { return []; },
    body: makeTrackedEl('body'),
  };
}

function buildMockKPYApp(repoCalls, domCalls, permOverride) {
  const RC = repoCalls || [];
  const DC = domCalls || [];
  const perms = permOverride !== undefined ? permOverride : ['users.manage'];
  const mockMain = makeMockEl('main');

  return {
    State: {
      _s: {
        permissions: perms,
        currentUser: { id: 'admin-id', role: 'admin', username: 'admin' },
      },
      get: function (k) { return this._s[k]; },
      set: function (k, v) { this._s[k] = v; },
    },
    Router: {
      navigate: function (h) { RC.push({ type: 'navigate', hash: h }); },
      currentHash: function () { return 'users'; },
    },
    UsersRepository: {
      list: function (f) { RC.push({ type: 'list', filters: f }); return Promise.resolve({ ok: true, users: [], total: 0 }); },
      create: function (d) { RC.push({ type: 'create', data: d }); return Promise.resolve({ ok: true }); },
      updateRole: function (id, role) { RC.push({ type: 'updateRole', id, role }); return Promise.resolve({ ok: true }); },
      setActive: function (id, v) { RC.push({ type: 'setActive', id, value: v }); return Promise.resolve({ ok: true }); },
      resetPassword: function (id, d) { RC.push({ type: 'resetPassword', id, data: d }); return Promise.resolve({ ok: true }); },
    },
    views: {
      Shell: {
        render: function (fn) { DC.push({ type: 'shell.render' }); fn(mockMain); },
        highlightNav: function () {},
      },
    },
  };
}

function withView(filename, kpyApp, cb) {
  const mockDocument = buildMockDocument();
  const mockWindow = { KPYApp: kpyApp };
  const savedDoc = global.document;
  global.document = mockDocument;
  try {
    new Function('window', readView(filename))(mockWindow);
    return cb({ views: kpyApp.views, mockDocument });
  } finally {
    // Keep a valid mock document installed instead of restoring to undefined.
    // Views load data asynchronously (repo.list().then(render)); those microtasks
    // resolve after this sync callback returns. The render guards with element
    // null-checks, so a live-but-stale mock document lets the late continuation
    // no-op safely instead of throwing on `undefined.getElementById`.
    global.document = savedDoc || mockDocument;
  }
}

// ══════════════════════════════════════════════
// Users View — Module structure
// ══════════════════════════════════════════════

// Test 521
describe('users.view.js — module structure', () => {
  test('exports Users.render as function', () => {
    const app = buildMockKPYApp([], []);
    withView('users.view.js', app, ({ views }) => {
      assert.equal(typeof views.Users.render, 'function');
    });
  });

  // Test 522
  test('users.view.js is an IIFE with use strict', () => {
    const code = readView('users.view.js');
    assert.ok(code.startsWith('(function'), 'Must be an IIFE');
    assert.ok(code.includes("'use strict'"), 'Must use strict mode');
  });

  // Test 523
  test('render() calls Shell.render', () => {
    const domCalls = [];
    const app = buildMockKPYApp([], domCalls);
    withView('users.view.js', app, ({ views }) => {
      views.Users.render();
      assert.ok(domCalls.some(c => c.type === 'shell.render'), 'Shell.render must be called');
    });
  });

  // Test 524
  test('render() calls UsersRepository.list', () => {
    const repoCalls = [];
    const app = buildMockKPYApp(repoCalls, []);
    withView('users.view.js', app, ({ views }) => {
      views.Users.render();
      assert.ok(repoCalls.some(c => c.type === 'list'), 'list() must be called on render');
    });
  });

  // Test 525
  test('Users.render is exposed on window.KPYApp.views.Users', () => {
    const app = buildMockKPYApp([], []);
    withView('users.view.js', app, ({ views }) => {
      assert.ok(views.Users, 'KPYApp.views.Users must exist');
      assert.equal(typeof views.Users.render, 'function');
    });
  });
});

// ══════════════════════════════════════════════
// Users View — Source code analysis
// ══════════════════════════════════════════════

// Test 526
describe('users.view.js — source code', () => {
  const code = readView('users.view.js');

  test('calls UsersRepository.list for fetching users', () => {
    assert.ok(code.includes('UsersRepository.list'), 'Must call UsersRepository.list');
  });

  // Test 527
  test('calls UsersRepository.create for new user', () => {
    assert.ok(code.includes('UsersRepository.create') || code.includes('.create('), 'Must call create');
  });

  // Test 528
  test('calls UsersRepository.updateRole for role change', () => {
    assert.ok(code.includes('UsersRepository.updateRole') || code.includes('.updateRole('), 'Must call updateRole');
  });

  // Test 529
  test('calls UsersRepository.setActive for active toggle', () => {
    assert.ok(code.includes('UsersRepository.setActive') || code.includes('.setActive('), 'Must call setActive');
  });

  // Test 530
  test('calls UsersRepository.resetPassword for password reset', () => {
    assert.ok(code.includes('UsersRepository.resetPassword') || code.includes('.resetPassword('), 'Must call resetPassword');
  });

  // Test 531
  test('checks users.manage permission for management actions', () => {
    assert.ok(code.includes("'users.manage'") || code.includes('"users.manage"'), 'Must check users.manage permission');
  });

  // Test 532
  test('does not interpolate user data into innerHTML', () => {
    const dangerous = /innerHTML\s*=\s*[^;]*(?:user\.|\.username|\.fullName|\.role)/i.test(code);
    assert.equal(dangerous, false, 'User data must not be interpolated into innerHTML');
  });

  // Test 533
  test('role badge classes are hardcoded not interpolated unsafely', () => {
    assert.ok(code.includes('badge-navy') || code.includes('badge-teal') || code.includes('badge-gray'),
      'Role badge CSS classes must be defined');
  });

  // Test 534
  test('password reset uses type=password input', () => {
    assert.ok(code.includes("type = 'password'") || code.includes("input.type = 'password'") || code.includes('"password"'),
      'Password field must use type=password');
  });

  // Test 535
  test('password confirmation is required before submitting reset', () => {
    assert.ok(code.includes('temporaryPasswordConfirmation'), 'Password confirmation field must be sent');
  });

  // Test 536
  test('prevents disabling own account (checks current user id)', () => {
    assert.ok(code.includes('isCurrentLoggedInUser') || (code.includes('currentUser') && code.includes('user.id')),
      'Must prevent disabling own account');
  });

  // Test 536a — mustChangePassword badge
  test('renders a must-change-password badge from user.mustChangePassword', () => {
    assert.ok(code.includes('mustChangePassword'), 'Must read user.mustChangePassword');
    assert.ok(code.includes('badge-warning') || code.includes('must-change-password'),
      'Must render a distinct badge for forced password change');
  });

  // Test 536b — inactive rows are visually distinct
  test('applies row-inactive class to deactivated user rows', () => {
    assert.ok(code.includes('row-inactive'), 'Inactive user rows must be visually distinct');
    assert.ok(/!user\.isActive/.test(code), 'row-inactive must be gated on !user.isActive');
  });

  // Test 536c — last login and created columns are shown
  test('displays last login and created date columns', () => {
    assert.ok(code.includes('lastLoginAt'), 'Must show lastLoginAt');
    assert.ok(code.includes('createdAt'), 'Must show createdAt');
    assert.ok(code.includes('Son Giriş') && code.includes('Oluşturma'),
      'Table header must include last-login and created columns');
  });

  // Test 536d — dates rendered via textContent (no innerHTML interpolation)
  test('date values are assigned via textContent not innerHTML', () => {
    const dangerous = /innerHTML\s*=\s*[^;]*(?:lastLoginAt|createdAt|formatDate)/i.test(code);
    assert.equal(dangerous, false, 'Date values must not be injected into innerHTML');
  });
});

// ══════════════════════════════════════════════
// Users View — Integration: role-based rendering
// ══════════════════════════════════════════════

// Test 537
describe('users.view.js — role-based access', () => {
  test('source code gates manage actions on users.manage permission', () => {
    const code = readView('users.view.js');
    assert.ok(code.includes('hasPermission') || code.includes("'users.manage'"),
      'Must gate manage actions on users.manage permission');
  });

  // Test 538
  test('source code checks for admin role before showing password reset', () => {
    const code = readView('users.view.js');
    assert.ok(code.includes("'admin'") || code.includes('"admin"'), 'Must check for admin role before showing reset');
  });

  // Test 539
  test('render() with users.manage calls list correctly', () => {
    const repoCalls = [];
    const app = buildMockKPYApp(repoCalls, [], ['users.manage']);
    withView('users.view.js', app, ({ views }) => {
      views.Users.render();
      const listCall = repoCalls.find(c => c.type === 'list');
      assert.ok(listCall, 'list must be called');
    });
  });

  // Test 540
  test('render() without users.manage still calls list (view-only access)', () => {
    const repoCalls = [];
    const app = buildMockKPYApp(repoCalls, [], []);
    withView('users.view.js', app, ({ views }) => {
      views.Users.render();
      assert.ok(repoCalls.some(c => c.type === 'list'), 'list() must be called regardless of permission');
    });
  });
});

// ══════════════════════════════════════════════
// Accessibility — users
// ══════════════════════════════════════════════

describe('users UI — accessibility', () => {
  const code = readView('users.view.js');

  test('list error uses role="alert"', () => {
    assert.ok(code.includes("'alert'"), 'Error must be announced with role="alert"');
  });

  test('results toggle aria-busy while loading', () => {
    assert.ok(code.includes('aria-busy'), 'Loading state must set aria-busy');
  });

  test('modals expose role=dialog and aria-modal', () => {
    assert.ok(code.includes("'dialog'"), 'Modal overlay must be a dialog');
    assert.ok(code.includes('aria-modal'), 'Modal overlay must set aria-modal');
  });

  test('modals close on Escape key', () => {
    assert.ok(code.includes('Escape'), 'Modals must close on Escape');
  });

  test('modals move focus into the dialog', () => {
    assert.ok(code.includes('focusFirstField') || code.includes('.focus('),
      'Modals must move focus for keyboard users');
  });

  test('form labels are associated with inputs (htmlFor/for)', () => {
    assert.ok(code.includes('htmlFor') || code.includes("'for'"),
      'Form labels must be associated with inputs');
  });
});

// ══════════════════════════════════════════════
// main.js route registration
// ══════════════════════════════════════════════

// Test 541
describe('main.js — route registration for WEB-06B', () => {
  const mainCode = readFileSync(path.resolve(__dirname, '../public/assets/js/main.js'), 'utf8');

  test('main.js registers companies route', () => {
    assert.ok(mainCode.includes("R.register('companies'") || mainCode.includes('R.register("companies"'),
      'companies route must be registered');
  });

  // Test 542
  test('main.js registers users route', () => {
    assert.ok(mainCode.includes("R.register('users'") || mainCode.includes('R.register("users"'),
      'users route must be registered');
  });

  // Test 543
  test('main.js companies route calls Companies.render for list', () => {
    assert.ok(mainCode.includes('Companies.render'), 'Companies.render must be called from main.js');
  });

  // Test 544
  test('main.js companies route calls CompanyDetail.render for detail', () => {
    assert.ok(mainCode.includes('CompanyDetail.render'), 'CompanyDetail.render must be called for detail route');
  });

  // Test 545
  test('main.js users route calls Users.render', () => {
    assert.ok(mainCode.includes('Users.render'), 'Users.render must be called from main.js');
  });
});

// ══════════════════════════════════════════════
// Users View — zenginleştirme (istatistik + filtre + firma)
// ══════════════════════════════════════════════

function fire(el, type) {
  if (!el || !el._listeners || !el._listeners[type]) return;
  el._listeners[type].forEach(function (fn) { fn.call(el, { preventDefault() {}, target: el }); });
}
const tick = () => new Promise((r) => setTimeout(r, 0));
async function flush(n) { for (let i = 0; i < (n || 20); i++) await tick(); }

function loadUsersHelpers() {
  const app = { KPYApp: { views: {}, State: { get() { return []; }, set() {} } } };
  const savedDoc = global.document;
  global.document = buildMockDocument();
  try { new Function('window', readView('users.view.js'))(app); }
  finally { global.document = savedDoc || global.document; }
  return app.KPYApp.views.Users.helpers;
}

const USERS_FIX = [
  { id: 'u1', username: 'admin1', fullName: 'Admin Bir', role: 'admin', isActive: true, mustChangePassword: false, companyId: null },
  { id: 'u2', username: 'uzman1', fullName: 'Uzman Bir', role: 'field_expert', isActive: true, mustChangePassword: true, companyId: null },
  { id: 'u3', username: 'firma1', fullName: 'Firma Yetkilisi', role: 'company_user', isActive: false, mustChangePassword: false, companyId: 'c-1' },
];

function appWithUsers(users) {
  const app = buildMockKPYApp([], []);
  app.UsersRepository.list = () => Promise.resolve({ ok: true, users: users, total: users.length });
  app.CompaniesRepository = { list: () => Promise.resolve({ ok: true, items: [{ id: 'c-1', companyName: 'Anadolu A.Ş.', isArchived: false }] }) };
  return app;
}

// Async DOM testleri için: global.document'i kur ve GERİ ALMA (async render devamları
// aynı doc'a yazsın). Her test başında yeniden kurulur.
function renderUsers(app) {
  const doc = buildMockDocument();
  global.document = doc;
  new Function('window', readView('users.view.js'))({ KPYApp: app });
  app.views.Users.render();
  return doc;
}

describe('users helpers', () => {
  const H = loadUsersHelpers();

  test('computeUserStats counts total/active/inactive/mustChange/byRole', () => {
    const s = H.computeUserStats(USERS_FIX);
    assert.equal(s.total, 3);
    assert.equal(s.active, 2);
    assert.equal(s.inactive, 1);
    assert.equal(s.mustChange, 1);
    assert.equal(s.byRole.admin, 1);
    assert.equal(s.byRole.field_expert, 1);
    assert.equal(s.byRole.company_user, 1);
    assert.equal(s.byRole.viewer, 0);
  });

  test('filterUsers by search query (username or full name)', () => {
    assert.deepEqual(H.filterUsers(USERS_FIX, { q: 'firma' }).map((u) => u.id), ['u3']);
    assert.deepEqual(H.filterUsers(USERS_FIX, { q: 'admin' }).map((u) => u.id), ['u1']);
    assert.equal(H.filterUsers(USERS_FIX, { q: 'yok' }).length, 0);
  });

  test('filterUsers by role', () => {
    assert.deepEqual(H.filterUsers(USERS_FIX, { role: 'admin' }).map((u) => u.id), ['u1']);
    assert.deepEqual(H.filterUsers(USERS_FIX, { role: 'company_user' }).map((u) => u.id), ['u3']);
    assert.equal(H.filterUsers(USERS_FIX, { role: 'all' }).length, 3);
  });

  test('filterUsers by status', () => {
    assert.deepEqual(H.filterUsers(USERS_FIX, { status: 'inactive' }).map((u) => u.id), ['u3']);
    assert.deepEqual(H.filterUsers(USERS_FIX, { status: 'active' }).map((u) => u.id), ['u1', 'u2']);
  });

  test('roleLabel maps company_user', () => {
    assert.equal(H.roleLabel('company_user'), 'Firma Kullanıcısı');
    assert.equal(H.roleLabel('admin'), 'Yönetici');
  });
});

describe('users view — istatistik & filtre', () => {
  test('stat cards render with counts', async () => {
    const doc = renderUsers(appWithUsers(USERS_FIX));
    await flush();
    assert.equal(doc.getElementById('users-stat-total').textContent, '3');
    assert.equal(doc.getElementById('users-stat-active').textContent, '2');
    assert.equal(doc.getElementById('users-stat-inactive').textContent, '1');
    assert.equal(doc.getElementById('users-stat-mustchange').textContent, '1');
  });

  test('filter bar + role chips rendered', async () => {
    const doc = renderUsers(appWithUsers(USERS_FIX));
    await flush();
    assert.ok(doc.getElementById('users-search'));
    assert.ok(doc.getElementById('users-status-filter'));
    assert.ok(doc.getElementById('users-role-chips'));
  });

  test('live search filters table rows', async () => {
    const doc = renderUsers(appWithUsers(USERS_FIX));
    await flush();
    const tbody = doc.getElementById('users-tbody');
    assert.equal(tbody._children.length, 3, 'başlangıçta 3 satır');
    const search = doc.getElementById('users-search');
    search.value = 'firma';
    fire(search, 'input');
    assert.equal(tbody._children.length, 1, 'arama sonrası 1 satır');
  });

  test('meta shows filtered/total when filtered', async () => {
    const doc = renderUsers(appWithUsers(USERS_FIX));
    await flush();
    const search = doc.getElementById('users-search');
    search.value = 'firma';
    fire(search, 'input');
    assert.ok(doc.getElementById('users-meta').textContent.indexOf('1 / 3') !== -1);
  });

  test('company_user row shows firm name in Firma column', async () => {
    const doc = renderUsers(appWithUsers(USERS_FIX));
    await flush();
    const tbody = doc.getElementById('users-tbody');
    const firmaRow = tbody._children[2]; // u3 company_user
    assert.equal(firmaRow._children[3].textContent, 'Anadolu A.Ş.');
  });
});
