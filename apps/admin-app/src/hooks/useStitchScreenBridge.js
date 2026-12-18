import { useCallback, useState } from 'react';
import { useAdminState } from '../context/AdminStateContext.jsx';
import { ADMIN_SCREENS } from '../app/adminScreens.js';
import { apiRequest, canAccess } from '../services/adminApi.js';

const menuPermission = Object.fromEntries(ADMIN_SCREENS.filter((screen) => !screen.route.includes('/:')).map((screen) => [
  `/admin/${screen.route.replace(/\/:[^/]+/g, '')}`,
  screen.permission,
]));
menuPermission['/admin/documents'] = 'workers:verify';
const menuPrefixes = Object.entries(menuPermission).sort(([first], [second]) => second.length - first.length);

const dataSource = {
  '01': '/admin/dashboard',
  '02': '/admin/customers',
  '03': '/admin/workers',
  '04': '/admin/workers',
  '05': '/admin/workers?verificationStatus=pending',
  '07': '/admin/categories',
  '08': '/admin/categories',
  '09': '/admin/service-areas',
  '10': '/admin/services',
  '11': '/admin/bookings',
  '15': '/admin/payments',
  '16': '/admin/refunds',
  '17': '/admin/commission-rules',
  '18': '/admin/subscriptions',
  '19': '/admin/payouts',
  '20': '/admin/promotions',
  '21': '/admin/reviews',
  '22': '/admin/support-tickets',
  '23': '/admin/complaints',
  '25': '/admin/notifications',
  '26': '/admin/dashboard',
  '27': '/admin/reports/financial',
  '29': '/admin/audit-logs',
  '30': '/admin/risk-alerts',
  '31': '/admin/settings',
  '32': '/admin/compliance',
};

function getScreenTable(element) {
  const container = element.closest('main') || element.ownerDocument;
  return container.querySelector('table');
}

function filterTable(table, query) {
  if (!table) return;
  const normalized = query.trim().toLocaleLowerCase();
  table.querySelectorAll('tbody tr[data-record-id]').forEach((row) => {
    row.hidden = Boolean(normalized) && !row.textContent.toLocaleLowerCase().includes(normalized);
  });
}

function sortTable(table, header) {
  const body = table?.tBodies[0];
  if (!body) return;
  const column = [...header.parentElement.children].indexOf(header);
  const ascending = header.dataset.sortDirection !== 'ascending';
  header.dataset.sortDirection = ascending ? 'ascending' : 'descending';
  const rows = [...body.rows];
  rows.sort((a, b) => {
    const first = a.cells[column]?.textContent.trim() || '';
    const second = b.cells[column]?.textContent.trim() || '';
    return first.localeCompare(second, undefined, { numeric: true, sensitivity: 'base' }) * (ascending ? 1 : -1);
  });
  rows.forEach((row) => body.appendChild(row));
}

function amountInRupees(amountPaise) {
  return `₹${(Number(amountPaise || 0) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function getRecordValues(screen, record) {
  switch (screen) {
    case '01':
      return [record.name, 'Worker', record.verificationStatus, '—', 'Review'];
    case '02':
      return [record.name, record.addresses?.[0]?.city || '—', '—', '—', record.status, ''];
    case '03':
    case '04':
      return [record.name, record.skills?.map((skill) => skill.name).join(', ') || '—', record.status, '—', ''];
    case '05':
      return [record.name, record.verificationStatus, record.verificationReviewedAt ? new Date(record.verificationReviewedAt).toLocaleDateString() : 'Pending review', record.verificationStatus, ''];
    case '06':
      return [record.type, record.status, record.reviewNote || '—', ''];
    case '07':
    case '08':
      return [record.name, record.slug, record.parent?.name || 'Top level', record.isActive ? 'Active' : 'Inactive'];
    case '09':
      return [record.state, record.city, record.area || '—', record.pinCode, record.isActive ? 'Active' : 'Inactive'];
    case '10':
      return [record.name, record.pricingType, amountInRupees(record.pricePaise), record.isActive ? 'Active' : 'Inactive'];
    case '11':
      return ['', record.id, record.customer?.name || '—', record.worker?.name || 'Unassigned', amountInRupees(record.amountPaise), record.status, ''];
    case '15':
      return [record.id, record.method, amountInRupees(record.amountPaise), record.status, record.gatewayReference || '—'];
    case '16':
      return [record.payment?.gatewayReference || record.payment || '—', amountInRupees(record.amountPaise), record.reason, record.status];
    case '17':
      return [record.name, record.type, record.type === 'percentage' ? `${(record.value / 100).toFixed(2)}%` : amountInRupees(record.value), record.category?.name || 'All categories', record.isActive ? 'Active' : 'Inactive'];
    case '18':
      return [record.name, `${amountInRupees(record.monthlyPaise)} / ${amountInRupees(record.annualPaise)}`, record.entitlements?.join(', ') || '—', record.activeBusinesses, record.status];
    case '19':
      return [record.worker?.name || record.worker || '—', '—', '—', amountInRupees(record.amountPaise - record.settledPaise), record.status, ''];
    case '20':
      return [record.placement, `${record.partner} (${record.name})`, record.zone, `${record.startsAt ? new Date(record.startsAt).toLocaleDateString() : '—'} – ${record.endsAt ? new Date(record.endsAt).toLocaleDateString() : '—'}`, record.status];
    case '21':
      return [record.worker?.name || '—', record.rating, record.comment || '—', record.status];
    case '22':
    case '23':
      return [record.subject, record.description, record.priority, record.status];
    case '25':
      return [record.title, record.recipientType, record.channel, record.status, record.createdAt ? new Date(record.createdAt).toLocaleDateString() : '—'];
    case '27':
      return [record._id?.accountType || '—', record._id?.entryType || '—', record.count, amountInRupees(record.amountPaise)];
    case '28':
      return [record.name, record.permissions?.join(', ') || '—', record.isSystem ? 'System role' : 'Custom role'];
    case '29':
      return [record.createdAt ? new Date(record.createdAt).toLocaleString() : '—', record.action, record.resourceType, record.resourceId || '—'];
    case '30':
      return [record.title, record.description, record.severity, record.status];
    case '31':
      return [record.key, JSON.stringify(record.value), record.updatedAt ? new Date(record.updatedAt).toLocaleDateString() : '—'];
    case '32':
      return [record.obligation, record.owner, record.dueDate ? new Date(record.dueDate).toLocaleDateString() : '—', record.status];
    default:
      return Object.values(record).slice(0, 5).map((value) => typeof value === 'object' ? JSON.stringify(value) : String(value ?? '—'));
  }
}

function addActionButton(cell, label, action, document, templateButton) {
  const button = templateButton?.cloneNode(true) || document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.dataset.liveAction = action;
  cell.append(button);
}

function populateTable(table, screen, records, document, emptyMessage = 'No records found.') {
  if (!table?.tBodies[0]) return;
  const body = table.tBodies[0];
  const template = body.rows[0];
  const actionButton = template?.querySelector('button');
  const headerLabels = [...table.querySelectorAll('thead th')].map((cell) => cell.textContent.trim());
  const actionColumn = headerLabels.findIndex((label) => /\b(action|visibility control)\b/i.test(label));
  body.replaceChildren();
  if (!records.length) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = table.querySelectorAll('thead th').length || 1;
    cell.className = 'px-6 py-10 text-center text-light-on-surface-variant';
    cell.textContent = emptyMessage;
    row.append(cell);
    body.append(row);
    return;
  }

  records.forEach((record) => {
    const row = template?.cloneNode(true) || document.createElement('tr');
    [...row.attributes].forEach((attribute) => {
      if (attribute.name !== 'class') row.removeAttribute(attribute.name);
    });
    row.dataset.recordId = record._id || record.id;
    const cells = [...row.cells];
    const values = getRecordValues(screen, record);
    cells.forEach((cell, index) => {
      cell.replaceChildren();
      const value = values[index] ?? '—';
      if (index === actionColumn && ['02', '03', '04', '05', '06', '11', '16', '19', '22', '24'].includes(screen)) {
        if (screen === '05') {
          const documents = document.createElement('a');
          documents.href = `/admin/documents/${record._id || record.id}`;
          documents.className = 'mr-2 text-light-primary font-semibold';
          documents.textContent = 'Documents';
          cell.append(documents);
          addActionButton(cell, 'Approve', 'approve-worker', document, actionButton);
          addActionButton(cell, 'Reject', 'reject-worker', document, actionButton);
        } else if (screen === '02') {
          addActionButton(cell, record.status === 'active' ? 'Suspend' : 'Activate', 'toggle-customer', document, actionButton);
        } else if (screen === '03' || screen === '04') {
          addActionButton(cell, record.status === 'active' ? 'Suspend' : 'Activate', 'toggle-worker', document, actionButton);
        } else if (screen === '06') {
          const link = document.createElement('a');
          link.href = record.url;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.className = 'text-light-primary font-semibold';
          link.textContent = 'Open document';
          cell.append(link);
        } else if (screen === '11' && ['requested', 'confirmed', 'in_progress'].includes(record.status)) {
          addActionButton(cell, 'Cancel', 'cancel-booking', document, actionButton);
        } else if (screen === '16' && record.status === 'pending') {
          addActionButton(cell, 'Process Refund', 'process-refund', document, actionButton);
        } else if (screen === '22') {
          addActionButton(cell, record.status === 'open' ? 'Open Ticket' : 'Update Ticket', 'update-ticket', document, actionButton);
        } else if (screen === '24') {
          addActionButton(cell, 'Edit', 'edit-cms', document, actionButton);
        } else if (screen === '19' && record.status === 'requested') {
          addActionButton(cell, 'Approve', 'approve-payout', document, actionButton);
        }
        return;
      }
      const span = document.createElement('span');
      span.textContent = String(value ?? '—');
      cell.append(span);
    });
  });
}

function setDashboardValues(document, metrics) {
  const setMetric = (label, value, detail) => {
    const labelNode = [...document.querySelectorAll('p')].find((node) => node.textContent.trim() === label);
    const card = labelNode?.parentElement;
    const valueNode = card?.querySelectorAll('p')[1];
    const detailNode = card?.querySelectorAll('p')[2];
    if (valueNode) valueNode.textContent = value;
    if (detailNode && detail) detailNode.textContent = detail;
  };
  const completed = metrics.bookingStatuses?.completed || 0;
  setMetric('Total Customers', Number(metrics.customers || 0).toLocaleString('en-IN'), 'Live customer records');
  setMetric('Freelance / Businesses', Number(metrics.workers || 0).toLocaleString('en-IN'), `${metrics.verifiedWorkers || 0} verified · ${metrics.pendingWorkers || 0} pending`);
  setMetric('Total / Completed Bookings', `${Number(metrics.bookings || 0).toLocaleString('en-IN')} / ${Number(completed).toLocaleString('en-IN')}`, `${metrics.pendingPayouts || 0} payout requests pending`);
  const total = amountInRupees(metrics.collectionsPaise);
  const commission = amountInRupees(metrics.platformCommissionPaise);
  const label = [...document.querySelectorAll('p')].find((node) => node.textContent.trim() === 'Total / Subscription Revenue');
  if (label) label.textContent = 'Collections / Platform Commission';
  setMetric('Collections / Platform Commission', `${total} / ${commission}`, 'Values shown in INR');
}

function sourceForScreen(screen, document) {
  if (screen.number === '06') {
    const path = document.defaultView.parent.location.pathname;
    const workerId = path.match(/\/admin\/documents\/([a-f\d]{24})/i)?.[1];
    return workerId ? `/admin/workers/${workerId}/documents` : null;
  }
  if (screen.number === '12') {
    const path = document.defaultView.parent.location.pathname;
    const bookingId = path.match(/\/admin\/bookings\/([a-f\d]{24})/i)?.[1];
    return bookingId ? `/admin/bookings/${bookingId}` : null;
  }
  return dataSource[screen.number] || null;
}

export function useStitchScreenBridge(screen) {
  const { user } = useAdminState();
  const [message, setMessage] = useState('');

  const attach = useCallback((frame) => {
    const document = frame?.contentDocument;
    if (!document) return false;
    if (document.documentElement.dataset.adminBridge === 'attached') return true;
    document.documentElement.dataset.adminBridge = 'attached';

    document.querySelectorAll('a[href^="/admin/"]').forEach((link) => {
      const path = new URL(link.href, document.location.href).pathname;
      const permission = menuPrefixes.find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`))?.[1];
      if (permission && !canAccess(user, permission)) link.hidden = true;
      if (path.includes('/demo-document') || path.endsWith('/ZM-4842')) {
        link.addEventListener('click', (event) => {
          event.preventDefault();
          setMessage('This Stitch sample link has no live record ID.');
        });
      }
    });

    const source = sourceForScreen(screen, document);
    const table = document.querySelector('main table');
    if (screen.number === '06' && source) {
      apiRequest(source)
        .then((response) => {
          const docs = response.data || [];
          const heading = [...document.querySelectorAll('h1')][0];
          if (heading && docs.length) heading.textContent = `Private Document Review — ${docs[0].workerName || 'Worker'}`;
          setMessage(docs.length ? `${docs.length} live private document(s) available.` : 'No private documents found.');
          docs.forEach((doc, index) => {
            const card = document.querySelectorAll('section article')[index];
            if (card) {
              card.dataset.documentId = doc.id;
              const title = card.querySelector('h2');
              if (title) title.textContent = doc.type || title.textContent;
            }
          });
        })
        .catch((error) => setMessage(error.message || 'Unable to load private documents.'));
    }
    if (screen.number === '06' && !source) {
      const heading = [...document.querySelectorAll('h1')][0];
      if (heading) heading.textContent = 'Private Document Review — Live worker ID required';
      setMessage('No live worker ID is available in this route.');
    }
    if (screen.number === '12' && source) {
      apiRequest(source)
        .then((response) => {
          const booking = response.data;
          const heading = [...document.querySelectorAll('h1')][0];
          if (heading) heading.textContent = `Booking Intervention — #${booking.id}`;
          const paragraphs = [...document.querySelectorAll('section p')];
          if (paragraphs[0]) paragraphs[0].innerHTML = `<span class="text-light-on-surface-variant">Service:</span> ${booking.service?.name || '—'} (${amountInRupees(booking.amountPaise)})`;
          if (paragraphs[1]) paragraphs[1].innerHTML = `<span class="text-light-on-surface-variant">Customer:</span> ${booking.customer?.name || '—'}`;
          if (paragraphs[2]) paragraphs[2].innerHTML = `<span class="text-light-on-surface-variant">Scheduled Slot:</span> ${booking.scheduledAt ? new Date(booking.scheduledAt).toLocaleString() : '—'}`;
          if (paragraphs[3]) paragraphs[3].innerHTML = `<span class="text-light-on-surface-variant">Status:</span> ${booking.status}`;
          const select = document.querySelector('select');
          if (select) {
            select.innerHTML = '';
            apiRequest('/admin/workers?status=active&limit=100')
              .then((workerResponse) => {
                const workers = workerResponse.data || [];
                if (!workers.length) select.innerHTML = '<option value="">No active workers available</option>';
                workers.forEach((worker) => {
                  const option = document.createElement('option');
                  option.value = worker._id || worker.id;
                  option.textContent = worker.name;
                  if ((booking.worker?._id || booking.worker) === option.value) option.selected = true;
                  select.append(option);
                });
              })
              .catch((error) => setMessage(error.message || 'Unable to load reassignment workers.'));
          }
        })
        .catch((error) => setMessage(error.message || 'Unable to load booking details.'));
    }
    if (screen.number === '12' && !source) {
      const heading = [...document.querySelectorAll('h1')][0];
      if (heading) heading.textContent = 'Booking Intervention — Live booking ID required';
      [...document.querySelectorAll('section p')].forEach((paragraph) => { paragraph.textContent = 'No live booking record is available for this route.'; });
      setMessage('No live booking ID is available in this route.');
    }
    if (['21', '23', '30'].includes(screen.number) && source) {
      apiRequest(`${source}?limit=100`)
        .then((response) => {
          const records = response.data || [];
          const cards = [...document.querySelectorAll('main section')];
          records.forEach((record, index) => {
            const card = cards[index];
            if (!card) return;
            card.dataset.recordId = record._id || record.id;
            const headings = card.querySelectorAll('h2');
            const paragraphs = card.querySelectorAll('p');
            if (screen.number === '21') {
              card.dataset.workerId = record.worker?._id || record.worker || '';
              if (headings[0]) headings[0].textContent = record.worker?.name || record.worker || 'Review';
              if (paragraphs[0]) paragraphs[0].textContent = record.comment || `Rating: ${record.rating}/5`;
              if (paragraphs[1]) paragraphs[1].textContent = `Status: ${record.status}`;
            } else if (screen.number === '23') {
              if (headings[0]) headings[0].textContent = record.subject || 'Dispute';
              if (paragraphs[0]) paragraphs[0].textContent = record.description || '—';
              if (paragraphs[1]) paragraphs[1].textContent = `Priority: ${record.priority} • Status: ${record.status}`;
            } else {
              if (headings[0]) headings[0].textContent = record.title;
              if (paragraphs[0]) paragraphs[0].textContent = record.description;
              if (paragraphs[1]) paragraphs[1].textContent = `${record.severity} • ${record.status}`;
            }
          });
          if (!records.length) {
            [...document.querySelectorAll('main section')].forEach((card) => { card.hidden = true; });
          }
          setMessage(records.length ? `${records.length} live record(s) loaded.` : 'No live records found.');
        })
        .catch((error) => setMessage(error.message || 'Unable to load live records.'));
    }
    if (screen.number === '08') {
      apiRequest('/admin/categories?limit=100')
        .then((response) => {
          const categories = response.data || [];
          const container = [...document.querySelectorAll('main section')][0]?.querySelector('.flex.flex-wrap');
          if (container) {
            container.replaceChildren();
            if (!categories.length) {
              container.textContent = 'No live service attributes configured.';
            } else {
              categories.forEach((category) => {
                const tag = document.createElement('span');
                tag.className = 'px-3 py-1.5 rounded-full bg-light-primary-container text-light-on-primary-container text-label-sm';
                tag.textContent = category.name;
                container.append(tag);
              });
            }
          }
          setMessage(categories.length ? `${categories.length} live category/attribute record(s) loaded.` : 'No live service attributes found.');
        })
        .catch((error) => setMessage(error.message || 'Unable to load service attributes.'));
    }
    if (screen.number === '10') {
      apiRequest('/admin/settings?limit=100')
        .then((response) => {
          const setting = (response.data || []).find((item) => item.key === 'booking_rules');
          if (!setting?.value) { setMessage('No live booking rules configured; using the existing screen defaults.'); return; }
          const controls = [...document.querySelectorAll('input, select')];
          Object.values(setting.value).forEach((value, index) => {
            if (controls[index]) controls[index].value = String(value);
          });
          setMessage('Live booking rules loaded.');
        })
        .catch((error) => setMessage(error.message || 'Unable to load booking rules.'));
    }
    if (screen.number === '25') {
      apiRequest('/admin/notifications?limit=100')
        .then((response) => {
          const notifications = response.data || [];
          const historyTable = document.querySelector('table');
          if (historyTable) populateTable(historyTable, '25', notifications, document);
          setMessage(notifications.length ? `${notifications.length} live notification record(s) loaded.` : 'No notification delivery records found.');
        })
        .catch((error) => setMessage(error.message || 'Unable to load notifications.'));
    }
    if (screen.number === '28') {
      apiRequest('/admin/roles?limit=100')
        .then((response) => {
          const roles = response.data || [];
          const headers = [...document.querySelectorAll('thead th')].map((header) => header.textContent.trim());
          const matrixRows = [...document.querySelectorAll('tbody tr')];
          matrixRows.forEach((row) => {
            const permissionLabel = row.cells[0]?.textContent.trim() || '';
            const permissionKey = /unmask/i.test(permissionLabel)
              ? 'workers:verify'
              : /booking/i.test(permissionLabel)
                ? 'bookings:manage'
                : /payout|refund/i.test(permissionLabel)
                  ? 'payouts:manage'
                  : '';
            for (let index = 1; index < row.cells.length; index += 1) {
              const header = headers[index];
              const role = roles.find((item) => item.name === header || item.name?.toLower?.().includes(header.toLower?.()) || header.toLower?.().includes(item.name?.toLower?.()));
              const checkbox = row.cells[index]?.querySelector('input[type="checkbox"]');
              if (checkbox) checkbox.checked = Boolean(role && (role.permissions?.includes('*') || (permissionKey && role.permissions?.includes(permissionKey))));
            }
          });
          setMessage(roles.length ? `${roles.length} live role(s) loaded into the RBAC matrix.` : 'No live roles found.');
        })
        .catch((error) => setMessage(error.message || 'Unable to load RBAC roles.'));
    }
    if (screen.number === '31' && source) {
      apiRequest(`${source}?limit=100`)
        .then((response) => {
          const settings = Object.fromEntries((response.data || []).map((setting) => [setting.key, setting.value]));
          const cards = [...document.querySelectorAll('main section article')];
          cards.forEach((card) => {
            const heading = card.querySelector('h2')?.textContent || '';
            if (/Razorpay/i.test(heading) && settings.payment_gateway) {
              card.dataset.settingKey = 'payment_gateway';
              const detail = card.querySelector('p');
              if (detail) detail.textContent = typeof settings.payment_gateway === 'string' ? settings.payment_gateway : JSON.stringify(settings.payment_gateway);
            }
            if (/MSG91/i.test(heading) && settings.sms_otp) {
              card.dataset.settingKey = 'sms_otp';
              const detail = card.querySelector('p');
              if (detail) detail.textContent = typeof settings.sms_otp === 'string' ? settings.sms_otp : JSON.stringify(settings.sms_otp);
            }
          });
          setMessage(Object.keys(settings).length ? 'Live platform settings loaded.' : 'No platform settings configured.');
        })
        .catch((error) => setMessage(error.message || 'Unable to load platform settings.'));
    }
    if (screen.number === '01' || screen.number === '26') {
      if (source) apiRequest(source)
        .then((response) => setDashboardValues(document, response.data))
        .catch((error) => setMessage(error.message || 'Unable to load dashboard data.'));
      if (screen.number === '01' && canAccess(user, 'workers:read')) {
        apiRequest('/admin/workers?verificationStatus=pending&limit=5')
          .then((response) => populateTable(table, '01', response.data || [], document))
          .catch((error) => populateTable(table, '01', [], document, `Unable to load workers: ${error.message}`));
      } else if (table) {
        populateTable(table, screen.number, [], document, 'This summary has no live table data.');
      }
    } else if (source) {
      populateTable(table, screen.number, [], document, 'Loading live records…');
      apiRequest(`${source}${source.includes('?') ? '&' : '?'}limit=100`)
        .then((response) => {
          const records = Array.isArray(response.data) ? response.data : [];
          const visibleRecords = screen.number === '05'
            ? records.filter((worker) => worker.verificationStatus === 'pending')
            : records;
          populateTable(table, screen.number, visibleRecords, document);
          if (!visibleRecords.length) setMessage('No live records found.');
        })
        .catch((error) => {
          populateTable(table, screen.number, [], document, `Unable to load records: ${error.message}`);
          setMessage(error.message || 'Unable to load records.');
        });
    } else {
      populateTable(table, screen.number, [], document, 'No live API source is available for this screen.');
      setMessage('No live API source is available for this screen.');
    }

    document.addEventListener('click', async (event) => {
      const target = event.target instanceof document.defaultView.Element
        ? event.target
        : event.target?.parentElement;
      const tab = target?.closest('[role="tab"]');
      if (tab) {
        tab.parentElement?.querySelectorAll('[role="tab"]').forEach((sibling) => {
          sibling.setAttribute('aria-selected', String(sibling === tab));
        });
        return;
      }
      const header = target?.closest('th');
      if (header) {
        const foundTable = header.closest('table');
        if (foundTable) sortTable(foundTable, header);
        return;
      }
      const button = target?.closest('button');
      if (!button) return;
      const label = button.textContent.trim().replace(/\s+/g, ' ');
      if (/^(all(?:\s|$)|pending|freelance|business(?:es)?|professional business|online now|currently offline)\b/i.test(label)) {
        const term = label.replace(/\s*\(\d[\d,]*\)\s*/g, '').replace(/^all\b/i, '').trim();
        filterTable(getScreenTable(button), term);
        return;
      }
      const liveCard = button.closest('section[data-record-id]');
      if (liveCard && screen.number === '21') {
        const id = liveCard.dataset.recordId;
        try {
          if (/keep review/i.test(label)) {
            await apiRequest(`/admin/reviews/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status: 'published' }) });
            setMessage('Review kept and published.');
            return;
          }
          if (/warn provider/i.test(label)) {
            const workerId = liveCard.dataset.workerId;
            await apiRequest('/admin/notifications', { method: 'POST', body: JSON.stringify({ recipientType: workerId ? 'worker' : 'all', recipient: workerId, title: 'Review moderation warning', body: 'Please review the moderation notice on this marketplace record.', channel: 'in_app', status: 'queued' }) });
            setMessage('Moderation warning notification queued.');
            return;
          }
          if (/remove listing/i.test(label)) {
            await apiRequest(`/admin/reviews/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status: 'hidden' }) });
            setMessage('Review removed from listings.');
            return;
          }
        } catch (error) { setMessage(error.message || 'Unable to update review.'); return; }
      }
      if (liveCard && screen.number === '23') {
        const id = liveCard.dataset.recordId;
        try {
          if (/dismiss claim/i.test(label)) {
            await apiRequest(`/admin/complaints/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'closed' }) });
            setMessage('Dispute claim dismissed and closed.');
            return;
          }
          if (/partial refund/i.test(label)) {
            const reference = document.defaultView.prompt('Enter the completed refund gateway/UTR reference:', '');
            if (!reference?.trim()) return;
            const complaint = await apiRequest(`/admin/complaints?limit=100`);
            const record = (complaint.data || []).find((item) => (item._id || item.id) === id);
            if (!record?.booking) { setMessage('No linked booking exists for this dispute refund.'); return; }
            const payments = await apiRequest('/admin/payments?limit=100');
            const payment = (payments.data || []).find((item) => (item.booking?._id || item.booking) === (record.booking._id || record.booking));
            if (!payment) { setMessage('No linked payment exists for this dispute.'); return; }
            const refund = await apiRequest('/admin/refunds', { method: 'POST', body: JSON.stringify({ paymentId: payment._id || payment.id, amountPaise: 35000, reason: 'Authorized partial dispute refund' }) });
            await apiRequest(`/admin/refunds/${refund.data._id || refund.data.id}/process`, { method: 'POST', body: JSON.stringify({ gatewayReference: reference.trim() }) });
            await apiRequest(`/admin/complaints/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'resolved' }) });
            setMessage('Partial refund processed and dispute resolved.');
            return;
          }
        } catch (error) { setMessage(error.message || 'Unable to update dispute.'); return; }
      }
      if (liveCard && screen.number === '30') {
        const id = liveCard.dataset.recordId;
        try {
          if (/pause provider/i.test(label)) {
            const alert = await apiRequest('/admin/risk-alerts?limit=100');
            const record = (alert.data || []).find((item) => (item._id || item.id) === id);
            if (!record?.worker) { setMessage('No linked worker is available to pause.'); return; }
            await apiRequest(`/admin/workers/${record.worker}/status`, { method: 'PATCH', body: JSON.stringify({ status: 'suspended' }) });
            await apiRequest(`/admin/risk-alerts/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'resolved' }) });
            setMessage('Provider suspended and risk alert resolved.');
            return;
          }
          if (/acknowledge/i.test(label)) {
            await apiRequest(`/admin/risk-alerts/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'acknowledged' }) });
            setMessage('Risk alert acknowledged.');
            return;
          }
        } catch (error) { setMessage(error.message || 'Unable to update risk alert.'); return; }
      }
      if (/^(approve tier 2|approve)$/i.test(label) && screen.number === '06') {
        const workerId = source?.match(/workers\/([a-f\d]{24})/i)?.[1];
        if (!workerId) { setMessage('A live worker ID is required.'); return; }
        if (!document.defaultView.confirm('Approve this worker after private KYC review?')) return;
        try {
          await apiRequest(`/admin/workers/${workerId}/verification`, { method: 'PATCH', body: JSON.stringify({ status: 'approved' }) });
          setMessage('Worker verification approved.');
        } catch (error) { setMessage(error.message || 'Unable to approve worker.'); }
        return;
      }
      if (/request resubmission/i.test(label) && screen.number === '06') {
        const workerId = source?.match(/workers\/([a-f\d]{24})/i)?.[1];
        const reason = document.defaultView.prompt('Enter the resubmission reason:');
        if (!workerId || !reason?.trim()) return;
        try {
          await apiRequest(`/admin/workers/${workerId}/verification`, { method: 'PATCH', body: JSON.stringify({ status: 'rejected', note: reason.trim() }) });
          setMessage('Worker verification rejected and resubmission requested.');
        } catch (error) { setMessage(error.message || 'Unable to request resubmission.'); }
        return;
      }
      if (/unmask/i.test(label) && screen.number === '06') {
        const workerId = source?.match(/workers\/([a-f\d]{24})/i)?.[1];
        const reason = document.defaultView.prompt('Enter a reason for masked-document access:');
        if (!workerId || !reason?.trim()) return;
        try {
          const response = await apiRequest(source);
          const documentId = response.data?.[0]?.id;
          if (!documentId) throw new Error('No private document is available.');
          const access = await apiRequest(`/admin/workers/${workerId}/documents/${documentId}/access`, { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) });
          document.defaultView.open(access.data.url, '_blank', 'noopener,noreferrer');
          setMessage('Private document access authorized and audited.');
        } catch (error) { setMessage(error.message || 'Unable to authorize document access.'); }
        return;
      }
      if (/apply override/i.test(label) && screen.number === '12') {
        const bookingId = source?.split('/').pop();
        const select = document.querySelector('select');
        const reason = document.querySelector('input')?.value?.trim();
        if (!bookingId || !select?.value || !reason) { setMessage('Select a worker and enter an audit reason.'); return; }
        if (!document.defaultView.confirm('Assign this verified worker and record the override?')) return;
        try {
          await apiRequest(`/admin/bookings/${bookingId}/assign`, { method: 'POST', body: JSON.stringify({ workerId: select.value }) });
          setMessage('Worker reassignment applied.');
        } catch (error) { setMessage(error.message || 'Unable to apply reassignment.'); }
        return;
      }
      if (/force cancel/i.test(label) && screen.number === '12') {
        const bookingId = source?.split('/').pop();
        const reason = document.defaultView.prompt('Enter the cancellation and refund reason:', 'Cancelled after operational intervention');
        if (!bookingId || !reason?.trim()) return;
        if (!document.defaultView.confirm('Cancel this booking and initiate the authorized refund workflow?')) return;
        try {
          await apiRequest(`/admin/bookings/${bookingId}/status`, { method: 'PATCH', body: JSON.stringify({ status: 'cancelled', reason: reason.trim() }) });
          const payments = await apiRequest(`/admin/payments?limit=100`);
          const payment = (payments.data || []).find((item) => (item.booking?._id || item.booking) === bookingId);
          if (payment && ['captured', 'partially_refunded'].includes(payment.status)) {
            const refundable = payment.amountPaise - (payment.refundedPaise || 0);
            const refund = await apiRequest('/admin/refunds', { method: 'POST', body: JSON.stringify({ paymentId: payment._id || payment.id, amountPaise: refundable, reason: reason.trim() }) });
            const gatewayReference = document.defaultView.prompt('Enter the refund gateway/UTR reference:', '');
            if (!gatewayReference?.trim()) throw new Error('Refund was created but requires a gateway/UTR reference to process.');
            await apiRequest(`/admin/refunds/${refund.data._id || refund.data.id}/process`, { method: 'POST', body: JSON.stringify({ gatewayReference: gatewayReference.trim() }) });
          }
          setMessage('Booking cancelled and refund workflow completed where a captured payment existed.');
        } catch (error) { setMessage(error.message || 'Unable to cancel booking.'); }
        return;
      }
      if (/\+\s*create plan/i.test(label) && screen.number === '18') {
        const raw = document.defaultView.prompt('Enter plan JSON: {"name":"Premium","monthlyPaise":149900,"annualPaise":1439000,"entitlements":["Featured Listing"],"status":"active"}');
        if (!raw) return;
        try {
          await apiRequest('/admin/subscriptions', { method: 'POST', body: raw });
          setMessage('Subscription plan created.');
          const refreshed = await apiRequest('/admin/subscriptions?limit=100');
          populateTable(table, screen.number, refreshed.data || [], document);
        } catch (error) { setMessage(error.message || 'Unable to create subscription plan.'); }
        return;
      }
      if (/new placement/i.test(label) && screen.number === '20') {
        const raw = document.defaultView.prompt('Enter placement JSON: {"name":"Summer Campaign","partner":"Partner","placement":"Home Hero","zone":"Ahmedabad","startsAt":"2026-04-01","endsAt":"2026-04-30","status":"draft"}');
        if (!raw) return;
        try {
          await apiRequest('/admin/promotions', { method: 'POST', body: raw });
          setMessage('Promotion placement created.');
          const refreshed = await apiRequest('/admin/promotions?limit=100');
          populateTable(table, screen.number, refreshed.data || [], document);
        } catch (error) { setMessage(error.message || 'Unable to create placement.'); }
        return;
      }
      if (/new page/i.test(label) && screen.number === '24') {
        const title = document.defaultView.prompt('Enter the CMS page title:');
        if (!title?.trim()) return;
        const slug = document.defaultView.prompt('Enter a URL slug:', title.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
        if (!slug?.trim()) return;
        try {
          await apiRequest('/admin/cms', { method: 'POST', body: JSON.stringify({ title: title.trim(), slug: slug.trim(), languages: ['EN'], content: '', status: 'draft' }) });
          setMessage('CMS page created as draft.');
          const refreshed = await apiRequest('/admin/cms?limit=100');
          populateTable(table, screen.number, refreshed.data || [], document);
        } catch (error) { setMessage(error.message || 'Unable to create CMS page.'); }
        return;
      }
      if (/save template/i.test(label) && screen.number === '25') {
        const title = document.querySelector('main h2')?.textContent?.trim() || 'Notification template';
        const body = document.querySelector('main textarea')?.value?.trim();
        if (!body) { setMessage('Notification template body is required.'); return; }
        const channel = document.defaultView.confirm('Use in-app channel?') ? 'in_app' : 'email';
        try {
          await apiRequest('/admin/notifications', { method: 'POST', body: JSON.stringify({ recipientType: 'all', title, body, channel, status: 'queued' }) });
          setMessage('Notification template/delivery record saved.');
          const refreshed = await apiRequest('/admin/notifications?limit=100');
          populateTable(table, screen.number, refreshed.data || [], document);
        } catch (error) { setMessage(error.message || 'Unable to save notification template.'); }
        return;
      }
      if (/save settings/i.test(label) && screen.number === '31') {
        const key = document.defaultView.prompt('Enter setting key:', 'payment_gateway');
        const raw = document.defaultView.prompt('Enter setting JSON value:', '{"enabled":true}');
        if (!key?.trim() || !raw) return;
        try {
          const value = JSON.parse(raw);
          await apiRequest(`/admin/settings/${encodeURIComponent(key.trim())}`, { method: 'PUT', body: JSON.stringify({ value }) });
          setMessage('Platform setting saved.');
        } catch (error) { setMessage(error.message || 'Setting must be valid JSON and the API must accept it.'); }
        return;
      }
      if (/publish rules/i.test(label) && screen.number === '10') {
        const controls = [...document.querySelectorAll('input, select')];
        const rules = Object.fromEntries(controls.map((control, index) => [
          `control_${index + 1}`,
          control.type === 'checkbox' ? control.checked : control.value,
        ]));
        try {
          await apiRequest('/admin/settings/booking_rules', { method: 'PUT', body: JSON.stringify({ value: rules }) });
          setMessage('Booking rules published to platform settings.');
        } catch (error) { setMessage(error.message || 'Unable to publish booking rules.'); }
        return;
      }
      if (/\+\s*add service category/i.test(label) && screen.number === '07') {
        const name = document.defaultView.prompt('Enter the service category name:');
        if (!name?.trim()) return;
        const slug = document.defaultView.prompt('Enter a URL slug:', name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
        try {
          await apiRequest('/admin/categories', { method: 'POST', body: JSON.stringify({ name: name.trim(), slug: slug?.trim() || name.trim().toLowerCase() }) });
          setMessage('Service category created.');
        } catch (error) { setMessage(error.message || 'Unable to create category.'); }
        return;
      }
      if (/\+\s*add skill tag/i.test(label) && screen.number === '08') {
        const name = document.defaultView.prompt('Enter the skill or service attribute name:');
        if (!name?.trim()) return;
        const slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        try {
          await apiRequest('/admin/categories', { method: 'POST', body: JSON.stringify({ name: name.trim(), slug }) });
          setMessage('Skill/service attribute created.');
        } catch (error) { setMessage(error.message || 'Unable to create skill attribute.'); }
        return;
      }
      if (/\+\s*add service zone/i.test(label) && screen.number === '09') {
        const raw = document.defaultView.prompt('Enter zone JSON: {"state":"Gujarat","city":"Ahmedabad","area":"Navrangpura","pinCode":"380009"}');
        if (!raw) return;
        try {
          JSON.parse(raw);
          await apiRequest('/admin/service-areas', { method: 'POST', body: raw });
          setMessage('Service zone created.');
          const refreshed = await apiRequest('/admin/service-areas?limit=100');
          populateTable(table, screen.number, refreshed.data || [], document);
        } catch (error) { setMessage(error.message || 'Zone data must be valid JSON and accepted by the API.'); }
        return;
      }
      if (/update fee slabs/i.test(label) && screen.number === '17') {
        const rawBasisPoints = document.defaultView.prompt('Enter the percentage commission in basis points (1000 = 10%):');
        const basisPoints = Number(rawBasisPoints);
        if (!Number.isInteger(basisPoints) || basisPoints < 0 || basisPoints > 10000) { setMessage('Enter an integer basis-point value from 0 to 10000.'); return; }
        try {
          const rules = await apiRequest('/admin/commission-rules?limit=100');
          const rule = (rules.data || [])[0];
          if (!rule) throw new Error('Create an active commission rule first.');
          await apiRequest(`/admin/commission-rules/${rule._id || rule.id}`, { method: 'PATCH', body: JSON.stringify({ type: 'percentage', value: basisPoints }) });
          setMessage('Commission percentage updated.');
        } catch (error) { setMessage(error.message || 'Unable to update commission rule.'); }
        return;
      }
      if (/bulk reassign/i.test(label) && screen.number === '11') {
        const workerId = document.defaultView.prompt('Enter the active verified worker ObjectId:');
        if (!workerId || !/^[a-f\d]{24}$/i.test(workerId)) { setMessage('A valid worker ObjectId is required.'); return; }
        const rows = [...document.querySelectorAll('tr[data-record-id]')];
        if (!rows.length) { setMessage('No live bookings are available to reassign.'); return; }
        if (!document.defaultView.confirm(`Reassign ${rows.length} live booking(s) to this worker?`)) return;
        try {
          for (const row of rows) {
            await apiRequest(`/admin/bookings/${row.dataset.recordId}/assign`, { method: 'POST', body: JSON.stringify({ workerId }) });
          }
          setMessage(`${rows.length} booking(s) reassigned.`);
          const refreshed = await apiRequest('/admin/bookings?limit=100');
          populateTable(table, screen.number, refreshed.data || [], document);
        } catch (error) { setMessage(error.message || 'Unable to complete bulk reassignment.'); }
        return;
      }
      if (/release payout batch/i.test(label) && screen.number === '19') {
        const reference = document.defaultView.prompt('Enter the bank/UPI batch UTR or transaction reference:');
        if (!reference?.trim()) return;
        try {
          const response = await apiRequest('/admin/payouts?limit=100');
          const payouts = (response.data || []).filter((payout) => ['approved', 'partially_settled'].includes(payout.status));
          if (!payouts.length) throw new Error('No approved payout requests are available.');
          for (const payout of payouts) {
            const remaining = (payout.amountPaise || 0) - (payout.settledPaise || 0);
            if (remaining <= 0) continue;
            await apiRequest(`/admin/payouts/${payout._id || payout.id}/settlements`, {
              method: 'POST',
              headers: { 'Idempotency-Key': `batch-${payout._id || payout.id}-${reference.trim()}` },
              body: JSON.stringify({ amountPaise: remaining, method: 'upi', reference: reference.trim() }),
            });
          }
          setMessage(`${payouts.length} payout batch settlement record(s) processed.`);
          const refreshed = await apiRequest('/admin/payouts?limit=100');
          populateTable(table, screen.number, refreshed.data || [], document);
        } catch (error) { setMessage(error.message || 'Unable to process payout batch.'); }
        return;
      }
      if (/run new export/i.test(label) && screen.number === '27') {
        try {
          const response = await apiRequest('/admin/reports/financial');
          const records = response.data || [];
          const csv = ['accountType,entryType,count,amountPaise', ...records.map((row) => `"${row._id.accountType}","${row._id.entryType}",${row.count},${row.amountPaise}`)].join('\r\n');
          const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
          const url = document.defaultView.URL.createObjectURL(blob);
          const anchor = document.createElement('a');
          anchor.href = url;
          anchor.download = 'lokal-financial-report.csv';
          anchor.click();
          document.defaultView.URL.revokeObjectURL(url);
          setMessage(`${records.length} financial export row(s) downloaded.`);
        } catch (error) { setMessage(error.message || 'Unable to run financial export.'); }
        return;
      }
      if (/save rbac matrix/i.test(label) && screen.number === '28') {
        const roleId = document.defaultView.prompt('Enter the role ObjectId:');
        const permissionList = document.defaultView.prompt('Enter comma-separated permission keys:', '');
        if (!roleId || !/^[a-f\d]{24}$/i.test(roleId) || !permissionList) { setMessage('A role ObjectId and permission list are required.'); return; }
        try {
          await apiRequest(`/admin/roles/${roleId}/permissions`, { method: 'PATCH', body: JSON.stringify({ permissions: permissionList.split(',').map((item) => item.trim()).filter(Boolean) }) });
          setMessage('RBAC permissions updated.');
        } catch (error) { setMessage(error.message || 'Unable to update RBAC permissions.'); }
        return;
      }
      const row = button.closest('tr[data-record-id]');
      if (button.dataset.liveAction && row) {
        const id = row.dataset.recordId;
        const action = button.dataset.liveAction;
        if (action === 'process-refund') {
          const gatewayReference = document.defaultView.prompt('Enter the completed refund gateway/transaction reference:');
          if (!gatewayReference?.trim()) return;
          if (!document.defaultView.confirm('Process this refund and adjust commission/worker earnings?')) return;
          button.disabled = true;
          try {
            await apiRequest(`/admin/refunds/${id}/process`, { method: 'POST', body: JSON.stringify({ gatewayReference: gatewayReference.trim() }) });
            setMessage('Refund processed and financial entries adjusted.');
            if (source) {
              const refreshed = await apiRequest(`${source}?limit=100`);
              populateTable(table, screen.number, refreshed.data || [], document);
            }
          } catch (error) {
            setMessage(error.message || 'Unable to process refund.');
          } finally {
            button.disabled = false;
          }
          return;
        }
        if (action === 'edit-cms') {
          const title = document.defaultView.prompt('Enter the CMS page title:', button.closest('tr')?.cells[0]?.textContent.trim() || '');
          if (!title?.trim()) return;
          const status = document.defaultView.confirm('Publish this page?') ? 'published' : 'draft';
          button.disabled = true;
          try {
            await apiRequest(`/admin/cms/${id}`, { method: 'PATCH', body: JSON.stringify({ title: title.trim(), status }) });
            setMessage(`CMS page ${status}.`);
            const refreshed = await apiRequest('/admin/cms?limit=100');
            populateTable(table, screen.number, refreshed.data || [], document);
          } catch (error) {
            setMessage(error.message || 'Unable to update CMS page.');
          } finally {
            button.disabled = false;
          }
          return;
        }
        if (action === 'update-ticket') {
          button.disabled = true;
          try {
            await apiRequest(`/admin/support-tickets/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'in_progress' }) });
            setMessage('Support ticket opened and claimed.');
            const refreshed = await apiRequest('/admin/support-tickets?limit=100');
            populateTable(table, screen.number, refreshed.data || [], document);
          } catch (error) {
            setMessage(error.message || 'Unable to update support ticket.');
          } finally {
            button.disabled = false;
          }
          return;
        }
        const requestConfig = {
          'approve-worker': [`/admin/workers/${id}/verification`, 'PATCH', { status: 'approved' }],
          'reject-worker': [`/admin/workers/${id}/verification`, 'PATCH', { status: 'rejected' }],
          'toggle-worker': [`/admin/workers/${id}/status`, 'PATCH', { status: label === 'Suspend' ? 'suspended' : 'active' }],
          'toggle-customer': [`/admin/customers/${id}/status`, 'PATCH', { status: label === 'Suspend' ? 'suspended' : 'active' }],
          'cancel-booking': [`/admin/bookings/${id}/status`, 'PATCH', { status: 'cancelled', reason: 'Cancelled by admin' }],
          'approve-payout': [`/admin/payouts/${id}/approve`, 'POST'],
        }[action];
        if (!requestConfig) return;
        if (!document.defaultView.confirm(`Confirm ${label.toLowerCase()} for this record?`)) return;
        button.disabled = true;
        try {
          await apiRequest(requestConfig[0], {
            method: requestConfig[1],
            ...(requestConfig[2] ? { body: JSON.stringify(requestConfig[2]) } : {}),
          });
          setMessage(`${label} completed successfully.`);
          const sourcePath = sourceForScreen(screen, document);
          if (sourcePath) {
            const refreshed = await apiRequest(`${sourcePath}${sourcePath.includes('?') ? '&' : '?'}limit=100`);
            populateTable(getScreenTable(button), screen.number, refreshed.data || [], document);
          }
        } catch (error) {
          setMessage(error.message || `Unable to ${label.toLowerCase()}.`);
        } finally {
          button.disabled = false;
        }
        return;
      }
      if (/export|download/i.test(label)) {
        if (!source) {
          setMessage('No live report export source is available.');
          return;
        }
        event.preventDefault();
        try {
          const response = await apiRequest(`${source}${source.includes('?') ? '&' : '?'}limit=100`);
          const records = Array.isArray(response.data) ? response.data : [response.data].filter(Boolean);
          const columns = records.length ? Object.keys(records[0]) : [];
          const csv = [
            columns.join(','),
            ...records.map((record) => columns.map((key) => `"${String(record[key] ?? '').replace(/"/g, '""')}"`).join(',')),
          ].join('\r\n');
          const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
          const url = document.defaultView.URL.createObjectURL(blob);
          const anchor = document.createElement('a');
          anchor.href = url;
          anchor.download = `lokal-admin-${screen.number}-export.csv`;
          anchor.click();
          document.defaultView.URL.revokeObjectURL(url);
          setMessage(`${records.length} live records exported.`);
        } catch (error) {
          setMessage(error.message || 'Unable to export records.');
        }
        return;
      }
      if (/^(inspect|view|manage|review docs|intervene)\b/i.test(label) && !row) {
        event.preventDefault();
        setMessage('No live record is linked to this action.');
        return;
      }
      if (/^(publish|apply|update|save|create|add|delete|remove|approve|reject|suspend|block|refund|force cancel)\b/i.test(label)) {
        event.preventDefault();
        setMessage('No live backend action is available for this control.');
      }
    }, true);

    let searchTimeout;
    document.addEventListener('input', (event) => {
      const input = event.target;
      if (input instanceof document.defaultView.HTMLInputElement && (input.type === 'search' || /search/i.test(input.placeholder || ''))) {
        if (source && table && !['01', '26', '27'].includes(screen.number)) {
          document.defaultView.clearTimeout(searchTimeout);
          searchTimeout = document.defaultView.setTimeout(async () => {
            try {
              const separator = source.includes('?') ? '&' : '?';
              const response = await apiRequest(`${source}${separator}q=${encodeURIComponent(input.value)}&limit=100`);
              populateTable(table, screen.number, response.data || [], document);
            } catch (error) {
              populateTable(table, screen.number, [], document, `Unable to search records: ${error.message}`);
            }
          }, 250);
        } else {
          filterTable(getScreenTable(input), input.value);
        }
      }
    });
    document.addEventListener('change', (event) => {
      const control = event.target;
      if (control instanceof document.defaultView.HTMLSelectElement) {
        const value = control.value || control.selectedOptions[0]?.textContent || '';
        filterTable(getScreenTable(control), /^all\b/i.test(value) ? '' : value);
      }
    });
    return true;
  }, [screen, user]);

  return { attach, message };
}
