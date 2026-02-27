const vscode = acquireVsCodeApi();

const state = {
  rows: [],
  busy: false,
  pendingRequestIds: new Set(),
  pendingBySandbox: new Map()
};

const pendingResolvers = new Map();

const bannerEl = document.getElementById('banner');
const tableBodyEl = document.getElementById('sandboxTableBody');
const refreshButtonEl = document.getElementById('refreshButton');
const openCreateButtonEl = document.getElementById('openCreateButton');
const filterRealmEl = document.getElementById('filterRealm');
const filterStateEl = document.getElementById('filterState');
const filterQueryEl = document.getElementById('filterQuery');
const createDialogEl = document.getElementById('createDialog');
const createFormEl = document.getElementById('createForm');
const cancelCreateButtonEl = document.getElementById('cancelCreateButton');

window.addEventListener('message', (event) => {
  const message = event.data;
  if (!message || message.type !== 'dashboard/response' || !message.requestId) {
    return;
  }

  const resolver = pendingResolvers.get(message.requestId);
  if (!resolver) {
    if (Array.isArray(message.rows)) {
      state.rows = message.rows;
      renderRows();
      setBanner('Dashboard refreshed.', false);
    }
    return;
  }

  pendingResolvers.delete(message.requestId);
  resolver(message);
});

refreshButtonEl.addEventListener('click', () => {
  void requestAndApply('dashboard/refresh', {}, 'Refreshing sandbox list...');
});

openCreateButtonEl.addEventListener('click', () => {
  createFormEl.reset();
  createDialogEl.showModal();
});

cancelCreateButtonEl.addEventListener('click', () => {
  createDialogEl.close();
});

createFormEl.addEventListener('submit', (event) => {
  event.preventDefault();

  const form = new FormData(createFormEl);
  const realm = String(form.get('realm') || '').trim().toLowerCase();
  if (!realm || realm.length !== 4) {
    setBanner('Realm is required and must be 4 characters.', true);
    return;
  }

  const ttlRaw = String(form.get('ttl') || '').trim();
  const ttl = ttlRaw.length > 0 ? Number.parseInt(ttlRaw, 10) : undefined;
  if (ttlRaw.length > 0 && Number.isNaN(ttl)) {
    setBanner('TTL must be a valid integer.', true);
    return;
  }

  const profileRaw = String(form.get('profile') || '').trim();
  const payload = {
    realm,
    ttl,
    profile: profileRaw.length > 0 ? profileRaw : undefined,
    wait: true
  };

  createDialogEl.close();
  void requestAndApply('sandbox/create', { payload }, `Creating sandbox in realm ${realm}...`);
});

for (const el of [filterRealmEl, filterStateEl, filterQueryEl]) {
  el.addEventListener('input', () => {
    renderRows();
  });
}

tableBodyEl.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action][data-id]');
  if (!button) {
    return;
  }

  const action = button.dataset.action;
  const sandboxId = button.dataset.id;
  if (!action || !sandboxId) {
    return;
  }

  state.pendingBySandbox.set(sandboxId, action);
  renderRows();
  void requestAndApply(`sandbox/${action}`, { sandboxId }, `${action} in progress for ${sandboxId}...`, sandboxId);
});

void requestAndApply('dashboard/init', {}, 'Loading sandboxes...');

async function requestAndApply(type, body, busyMessage, sandboxId) {
  setBusy(true, busyMessage);

  const requestId = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  state.pendingRequestIds.add(requestId);

  try {
    const response = await request(type, requestId, body);
    if (response.status === 'error') {
      setBanner(response.error || 'Unknown error.', true);
      return;
    }

    state.rows = Array.isArray(response.rows) ? response.rows : state.rows;
    setBanner(`Completed ${response.operation || type}.`, false);
    renderRows();
  } catch (error) {
    setBanner(error instanceof Error ? error.message : String(error), true);
  } finally {
    state.pendingRequestIds.delete(requestId);
    if (sandboxId) {
      state.pendingBySandbox.delete(sandboxId);
    }

    if (state.pendingRequestIds.size === 0) {
      setBusy(false);
    }

    renderRows();
  }
}

function request(type, requestId, body) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingResolvers.delete(requestId);
      reject(new Error(`Timeout waiting for ${type} response.`));
    }, 180000);

    pendingResolvers.set(requestId, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });

    vscode.postMessage({
      type,
      requestId,
      ...body
    });
  });
}

function setBusy(busy, message) {
  state.busy = busy;
  if (busy) {
    setBanner(message || 'Working...', false, true);
    refreshButtonEl.disabled = true;
    openCreateButtonEl.disabled = true;
  } else {
    refreshButtonEl.disabled = false;
    openCreateButtonEl.disabled = false;
  }
}

function setBanner(message, isError, isBusy = false) {
  bannerEl.textContent = message;
  bannerEl.classList.toggle('error', Boolean(isError));
  bannerEl.classList.toggle('busy', Boolean(isBusy));
}

function renderRows() {
  const realmFilter = filterRealmEl.value.trim().toLowerCase();
  const stateFilter = filterStateEl.value.trim().toLowerCase();
  const queryFilter = filterQueryEl.value.trim().toLowerCase();

  const filtered = state.rows.filter((row) => {
    const realm = toSafe(row.realm).toLowerCase();
    const stateValue = toSafe(row.state).toLowerCase();
    const id = toSafe(row.id).toLowerCase();
    const hostname = toSafe(row.hostname).toLowerCase();

    if (realmFilter && !realm.includes(realmFilter)) {
      return false;
    }

    if (stateFilter && stateValue !== stateFilter) {
      return false;
    }

    if (queryFilter && !(`${id} ${hostname}`.includes(queryFilter))) {
      return false;
    }

    return true;
  });

  if (filtered.length === 0) {
    tableBodyEl.innerHTML = '<tr><td colspan="10">No sandboxes found for current filters.</td></tr>';
    return;
  }

  tableBodyEl.innerHTML = filtered
    .map((row) => {
      const sandboxId = toSafe(row.id);
      const statusClass = normalizeStatusClass(toSafe(row.state));
      const pendingAction = state.pendingBySandbox.get(sandboxId);

      return `
        <tr>
          <td>${escapeHtml(toSafe(row.realm))}</td>
          <td>${escapeHtml(toSafe(row.instance))}</td>
          <td><span class="statusTag ${statusClass}">${escapeHtml(toSafe(row.state))}</span></td>
          <td>${escapeHtml(toSafe(row.profile))}</td>
          <td>${escapeHtml(toSafe(row.created))}</td>
          <td>${escapeHtml(toSafe(row.eol))}</td>
          <td>${escapeHtml(sandboxId)}</td>
          <td>${escapeHtml(toSafe(row.hostname))}</td>
          <td>${escapeHtml(toSafe(row.createdBy))}</td>
          <td>
            <div class="actionsCell">
              <button type="button" class="secondary" data-action="start" data-id="${escapeHtml(sandboxId)}" ${pendingAction ? 'disabled' : ''}>Start</button>
              <button type="button" class="secondary" data-action="stop" data-id="${escapeHtml(sandboxId)}" ${pendingAction ? 'disabled' : ''}>Stop</button>
              <button type="button" class="secondary" data-action="restart" data-id="${escapeHtml(sandboxId)}" ${pendingAction ? 'disabled' : ''}>Restart</button>
              <span class="rowNote">${pendingAction ? escapeHtml(`${pendingAction}...`) : ''}</span>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');
}

function normalizeStatusClass(value) {
  const normalized = value.trim().toLowerCase();
  if (normalized === 'started' || normalized === 'stopped' || normalized === 'failed') {
    return normalized;
  }

  return '';
}

function toSafe(value) {
  return typeof value === 'string' ? value : '';
}

function escapeHtml(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
