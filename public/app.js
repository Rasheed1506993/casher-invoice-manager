// ============ STATE ============
let currentDB = null;
let currentStats = null;
let currentTab = 'sessions';

// ============ HELPERS ============
function formatCurrency(amount) {
  return Number(amount).toLocaleString('ar-SA') + ' ر.س';
}
function formatDate(iso) {
  if (!iso) return '-';
  const d = iso.replace('T', ' ').substring(0, 19);
  return d;
}
const monthNames = {
  '01': 'يناير', '02': 'فبراير', '03': 'مارس', '04': 'أبريل',
  '05': 'مايو', '06': 'يونيو', '07': 'يوليو', '08': 'أغسطس',
  '09': 'سبتمبر', '10': 'أكتوبر', '11': 'نوفمبر', '12': 'ديسمبر'
};
function monthLabel(m) {
  const parts = m.split('-');
  return monthNames[parts[1]] + ' ' + parts[0];
}

function showToast(message, type = 'info') {
  const c = document.getElementById('toast-container');
  const t = document.createElement('div');
  t.className = 'toast ' + type;
  t.textContent = message;
  c.appendChild(t);
  setTimeout(() => t.remove(), 3000);
}

function showLoading() { document.getElementById('loading-overlay').style.display = 'flex'; }
function hideLoading() { document.getElementById('loading-overlay').style.display = 'none'; }

async function api(url, opts) {
  const resp = await fetch(url, opts);
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ error: 'خطأ في الخادم' }));
    throw new Error(err.error);
  }
  return resp;
}

// ============ INIT ============
document.addEventListener('DOMContentLoaded', () => {
  loadDatabases();
  setupTabs();
  setupFilters();
  setupPrint();
});

// ============ DATABASES LIST ============
async function loadDatabases() {
  try {
    const resp = await api('/api/databases');
    const dbs = await resp.json();
    const container = document.getElementById('db-list');
    if (dbs.length === 0) {
      container.innerHTML = '<div class="loading-placeholder">لا توجد قواعد بيانات.<br>ضع ملفات .db في مجلد databases/</div>';
      return;
    }
    container.innerHTML = dbs.map(db => `
      <div class="db-item" data-filename="${db.filename}" onclick="selectDB('${db.filename}')">
        <div class="db-item-name">🗃️ ${db.name}</div>
        <div class="db-item-meta">${db.sizeFormatted}</div>
      </div>
    `).join('');
  } catch (err) {
    showToast('فشل تحميل قواعد البيانات: ' + err.message, 'error');
  }
}

async function selectDB(filename) {
  currentDB = filename;
  showLoading();

  // Update sidebar active state
  document.querySelectorAll('.db-item').forEach(el => {
    el.classList.toggle('active', el.dataset.filename === filename);
  });

  try {
    const resp = await api(`/api/databases/${filename}/stats`);
    currentStats = await resp.json();

    // Show quick stats
    const quickStats = document.getElementById('db-quick-stats');
    quickStats.innerHTML = `
      <div class="quick-stat">
        <span class="quick-stat-label">إجمالي الطلبات</span>
        <span class="quick-stat-value">${Number(currentStats.totalOrders).toLocaleString('ar-SA')}</span>
      </div>
      <div class="quick-stat">
        <span class="quick-stat-label">إجمالي المبيعات</span>
        <span class="quick-stat-value">${formatCurrency(currentStats.totalSales)}</span>
      </div>
      <div class="quick-stat">
        <span class="quick-stat-label">عدد الأشهر</span>
        <span class="quick-stat-value">${currentStats.months.length}</span>
      </div>
    `;
    document.getElementById('db-info').style.display = 'block';

    // Populate filters
    populateFilters();

    // Show content
    document.getElementById('empty-state').style.display = 'none';
    document.getElementById('db-content').style.display = 'block';

    // Load current tab data
    await loadTabData();
  } catch (err) {
    showToast('فشل تحميل البيانات: ' + err.message, 'error');
  } finally {
    hideLoading();
  }
}

function populateFilters() {
  const monthSelects = [document.getElementById('filter-month'), document.getElementById('print-month')];
  const branchSelects = [document.getElementById('filter-branch'), document.getElementById('print-branch')];

  monthSelects.forEach(sel => {
    sel.innerHTML = '<option value="">الكل</option>' +
      currentStats.months.map(m => `<option value="${m.month}">${monthLabel(m.month)}</option>`).join('');
  });
  branchSelects.forEach(sel => {
    sel.innerHTML = '<option value="">الكل</option>' +
      currentStats.salePoints.map(sp => `<option value="${sp.id}">${sp.name}</option>`).join('');
  });
}

// ============ TABS ============
function setupTabs() {
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
      tab.classList.add('active');
      const tabName = tab.dataset.tab;
      document.getElementById('tab-' + tabName).classList.add('active');
      currentTab = tabName;
      if (currentDB) loadTabData();
    });
  });
}

async function loadTabData() {
  if (currentTab === 'sessions') await loadSessions();
  else if (currentTab === 'stats') renderStats();
}

// ============ FILTERS ============
function setupFilters() {
  document.getElementById('btn-apply-filter').addEventListener('click', () => {
    if (currentDB) loadSessions();
  });
  document.getElementById('btn-close-orders').addEventListener('click', () => {
    document.getElementById('orders-panel').style.display = 'none';
  });
}

// ============ SESSIONS ============
async function loadSessions() {
  const month = document.getElementById('filter-month').value;
  const branch = document.getElementById('filter-branch').value;
  let url = `/api/databases/${currentDB}/sessions?`;
  if (month) url += `month=${month}&`;
  if (branch) url += `branch=${branch}&`;

  try {
    const resp = await api(url);
    const sessions = await resp.json();
    const tbody = document.getElementById('sessions-tbody');

    if (sessions.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:#64748b;padding:30px;">لا توجد جلسات</td></tr>';
      return;
    }

    tbody.innerHTML = sessions.map(s => `
      <tr class="clickable" onclick="loadOrders(${s.id}, '${s.branchName}')">
        <td>${s.id}</td>
        <td>${formatDate(s.startDate)}</td>
        <td>${formatDate(s.endDate)}</td>
        <td><span class="branch-badge branch-${s.salePointId}">${s.branchName}</span></td>
        <td>${Number(s.orderCount).toLocaleString('ar-SA')}</td>
        <td class="amount">${formatCurrency(s.totalSales)}</td>
        <td><button class="btn btn-sm" onclick="event.stopPropagation(); loadOrders(${s.id}, '${s.branchName}')">عرض الطلبات</button></td>
      </tr>
    `).join('');
  } catch (err) {
    showToast('فشل تحميل الجلسات: ' + err.message, 'error');
  }
}

async function loadOrders(sessionId, branchName, page = 1) {
  try {
    const resp = await api(`/api/databases/${currentDB}/orders?session_id=${sessionId}&page=${page}&limit=50`);
    const data = await resp.json();

    document.getElementById('orders-panel-title').textContent = `طلبات الجلسة #${sessionId} - ${branchName}`;
    document.getElementById('orders-panel').style.display = 'block';

    const tbody = document.getElementById('orders-tbody');
    tbody.innerHTML = data.orders.map(o => `
      <tr>
        <td>${o.id}</td>
        <td>${formatDate(o.createdAt)}</td>
        <td>${o.quantity}</td>
        <td class="amount">${formatCurrency(o.totalAmount)}</td>
        <td>${o.paymentMethod === 'Cash' ? 'نقدي' : 'شبكة'}</td>
        <td><button class="btn btn-sm" onclick="downloadInvoice(${o.id})">📄</button></td>
      </tr>
    `).join('');

    // Pagination
    const pagDiv = document.getElementById('orders-pagination');
    if (data.totalPages > 1) {
      let html = '';
      for (let p = 1; p <= Math.min(data.totalPages, 10); p++) {
        html += `<button class="page-btn ${p === data.page ? 'active' : ''}" onclick="loadOrders(${sessionId}, '${branchName}', ${p})">${p}</button>`;
      }
      if (data.totalPages > 10) html += `<span style="color:#64748b;">... (${data.totalPages} صفحة)</span>`;
      pagDiv.innerHTML = html;
    } else {
      pagDiv.innerHTML = '';
    }

    // Scroll to orders panel
    document.getElementById('orders-panel').scrollIntoView({ behavior: 'smooth' });
  } catch (err) {
    showToast('فشل تحميل الطلبات: ' + err.message, 'error');
  }
}

// ============ STATS ============
function renderStats() {
  if (!currentStats) return;
  const s = currentStats;
  const vat = s.totalSales - (s.totalSales / 1.15);
  const net = s.totalSales / 1.15;

  document.getElementById('stats-cards').innerHTML = `
    <div class="stat-card blue">
      <div class="stat-card-label">إجمالي المبيعات</div>
      <div class="stat-card-value">${formatCurrency(s.totalSales)}</div>
    </div>
    <div class="stat-card green">
      <div class="stat-card-label">إجمالي الطلبات</div>
      <div class="stat-card-value">${Number(s.totalOrders).toLocaleString('ar-SA')}</div>
    </div>
    <div class="stat-card purple">
      <div class="stat-card-label">الضريبة (15%)</div>
      <div class="stat-card-value">${formatCurrency(vat.toFixed(2))}</div>
    </div>
    <div class="stat-card orange">
      <div class="stat-card-label">صافي المبيعات</div>
      <div class="stat-card-value">${formatCurrency(net.toFixed(2))}</div>
    </div>
    ${s.branches.map(b => `
    <div class="stat-card blue">
      <div class="stat-card-label">${b.name}</div>
      <div class="stat-card-value">${Number(b.orderCount).toLocaleString('ar-SA')} طلب</div>
      <div class="stat-card-sub">${formatCurrency(b.totalSales)}</div>
    </div>
    `).join('')}
  `;

  document.getElementById('monthly-tbody').innerHTML = s.months.map(m => {
    const mVat = m.totalSales - (m.totalSales / 1.15);
    const mNet = m.totalSales / 1.15;
    return `
      <tr>
        <td>${monthLabel(m.month)}</td>
        <td>${Number(m.orderCount).toLocaleString('ar-SA')}</td>
        <td class="amount">${formatCurrency(m.totalSales)}</td>
        <td>${formatCurrency(mVat.toFixed(2))}</td>
        <td>${formatCurrency(mNet.toFixed(2))}</td>
      </tr>
    `;
  }).join('');
}

// ============ INVOICE DOWNLOAD ============
function downloadInvoice(orderId) {
  showToast('جاري تحميل الفاتورة...', 'info');
  const url = `/api/databases/${currentDB}/invoice/${orderId}`;
  const a = document.createElement('a');
  a.href = url;
  a.download = `invoice_${orderId}.pdf`;
  a.click();
}

// ============ PRINT ============
function setupPrint() {
  document.getElementById('btn-print-bulk').addEventListener('click', async () => {
    const month = document.getElementById('print-month').value;
    const branch = document.getElementById('print-branch').value;
    const count = document.getElementById('print-count').value;

    if (!currentDB) {
      showToast('يرجى اختيار قاعدة بيانات أولاً', 'error');
      return;
    }

    showLoading();
    try {
      const resp = await fetch(`/api/databases/${currentDB}/invoices/bulk`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ month, branch: branch || undefined, count: parseInt(count) }),
      });
      if (!resp.ok) {
        const err = await resp.json();
        throw new Error(err.error);
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `invoices_${month || 'all'}_${count}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`تم تحميل ${count} فاتورة بنجاح`, 'success');
    } catch (err) {
      showToast('فشل توليد الفواتير: ' + err.message, 'error');
    } finally {
      hideLoading();
    }
  });

  document.getElementById('btn-print-single').addEventListener('click', () => {
    const orderId = document.getElementById('print-order-id').value;
    if (!orderId) {
      showToast('أدخل رقم الطلب', 'error');
      return;
    }
    if (!currentDB) {
      showToast('يرجى اختيار قاعدة بيانات أولاً', 'error');
      return;
    }
    downloadInvoice(orderId);
  });
}
