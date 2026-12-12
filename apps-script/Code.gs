/**
 * Interactive Park Maps – order receiver
 * Saves each website order into Google Drive:  New Orders / <date> – <park> – <order id> /
 * and emails you a notification.
 *
 * Also emails tax invoices: when someone asks for one on a client preview page, it makes the PDF, emails it to
 * them (with a copy to you) and saves it in Drive:  Tax Invoices /
 *
 * Setup: see the steps Claude sent you. Only change the settings below.
 */

// ---- SETTINGS ----
const ORDERS_FOLDER_NAME = 'New Orders';               // Drive folder orders are saved into (created if missing)
const NOTIFY_EMAIL = Session.getEffectiveUser().getEmail(); // or put your email in quotes, e.g. 'hello@interactiveparkmaps.com.au'

// ---- YOUR BUSINESS, FOR TAX INVOICES ----
// A tax invoice must show your ABN. Until ABN is filled in, invoice requests are emailed to you instead of being sent.
const BUSINESS = {
  name: 'Interactive Park Maps',            // trading name, at the top of the invoice
  legalName: '',                             // optional: the legal name behind the ABN (e.g. your own name if a sole trader)
  abn: '',                                   // e.g. '12 345 678 901'
  email: 'hello@interactiveparkmaps.com.au',
  phone: '',                                 // optional
  address: '',                               // optional
  bankName: '',                              // optional, for paying by bank transfer: account name
  bsb: '',                                   //   BSB
  account: '',                               //   account number
  daysToPay: 14,                             // payment terms
};
const INVOICE_FOLDER_NAME = 'Tax Invoices';             // Drive folder the PDFs are saved into
const SITE = 'https://interactiveparkmaps.com.au';      // where the preview pages live

// The quote for each client preview page. Keep these the same as PREVIEWS in the website's src/worker.js.
// The invoice always uses these prices, never anything sent with the request.
const QUOTES = {
  'mount-barker-8x92k': {
    client: 'Mount Barker Caravan & Tourist Park',
    owner: 'Mount Barker District Council',
    expires: '2027-01-11T23:59:59+10:30',
    base: { name: 'Custom To-Scale 2D Park Check-In Map', detail: 'Print-ready A4 PDF + web assets', amount: 249 },
    addon: { name: 'Upgrade to an Interactive 3D Park Map', detail: 'Guests can spin, zoom and tap any site for directions', amount: 100 },
  },
};
// -------------------

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);

    // Spam trap: real people never fill in this hidden field
    if (data.website) return reply({ ok: true });

    // Messages from the website's Contact page
    if (data.kind === 'contact') return contactMessage(data);

    // "Request a tax invoice" on a client preview page
    if (data.kind === 'invoice') return taxInvoice(data);

    const required = ['orderId', 'park', 'address', 'town', 'state', 'postcode', 'email'];
    for (const k of required) {
      if (!data[k] || String(data[k]).trim() === '') return reply({ ok: false, error: 'Missing ' + k });
    }
    if (!data.files || !data.files.length) return reply({ ok: false, error: 'Missing site map' });

    const root = getOrCreateFolder(ORDERS_FOLDER_NAME);
    const stamp = Utilities.formatDate(new Date(), 'Australia/Sydney', 'yyyy-MM-dd HHmm');
    const safePark = String(data.park).replace(/[\\/:*?"<>|]/g, '').slice(0, 60);
    const folder = root.createFolder(stamp + ' – ' + safePark + ' – ' + data.orderId);

    // Save uploaded files
    const saved = [];
    data.files.forEach(function (f, i) {
      const name = (f.role === 'map' ? 'site-map' : 'drone-' + i) + '__' + String(f.name).replace(/[\\/:*?"<>|]/g, '_');
      const blob = Utilities.newBlob(Utilities.base64Decode(f.data), f.type || 'application/octet-stream', name);
      folder.createFile(blob);
      saved.push(name);
    });

    // Save order details
    const details = [
      'Order ID: ' + data.orderId,
      'Received: ' + stamp + ' (Sydney time)',
      'Status: paid by card at checkout (find this order ID in Stripe); package, size and price are at the top of the notes',
      '',
      'Park name: ' + data.park,
      'Address: ' + data.address + ', ' + data.town + ' ' + data.state + ' ' + data.postcode,
      'Email: ' + data.email,
      '',
      'Notes, package and extras:',
      data.notes ? data.notes : '(none)',
      '',
      'Files: ' + saved.join(', ')
    ].join('\n');
    folder.createFile('order-details.txt', details, MimeType.PLAIN_TEXT);
    folder.createFile('order-details.json', JSON.stringify({
      orderId: data.orderId, received: stamp, park: data.park, address: data.address,
      town: data.town, state: data.state, postcode: data.postcode, email: data.email,
      notes: data.notes || '', files: saved
    }, null, 2), 'application/json');

    // Email you
    MailApp.sendEmail({
      to: NOTIFY_EMAIL,
      subject: 'New map order: ' + data.park + ' (' + data.orderId + ')',
      body: details + '\n\nDrive folder: ' + folder.getUrl()
    });

    return reply({ ok: true, orderId: data.orderId });
  } catch (err) {
    return reply({ ok: false, error: String(err) });
  }
}

// Emails you a message sent from the Contact page; reply straight from your inbox
function contactMessage(d) {
  const clean = function (v, n) { return String(v || '').trim().slice(0, n); };
  const name = clean(d.name, 100), email = clean(d.email, 200), msg = clean(d.message, 5000);
  if (!name || !msg || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply({ ok: false, error: 'Missing name, email or message' });
  const body = [
    'Name: ' + name,
    'Email: ' + email,
    'Phone: ' + (clean(d.phone, 40) || '(not given)'),
    'Park: ' + (clean(d.park, 120) || '(not given)'),
    '',
    msg
  ].join('\n');
  MailApp.sendEmail({ to: NOTIFY_EMAIL, replyTo: email, subject: 'Website message from ' + name, body: body });
  return reply({ ok: true });
}

// ---- Tax invoices for client previews ----
// The price always comes from QUOTES above, never from the request.
// The invoice is sent automatically unless: your ABN isn't filled in, the preview has expired, or there have been
// unusually many requests. Then it's emailed to you to send yourself.
function taxInvoice(d) {
  const clean = function (v, n) { return String(v || '').trim().slice(0, n); };
  const slug = clean(d.slug, 60), name = clean(d.name, 100), email = clean(d.email, 200);
  if (!/^[a-z0-9-]+$/.test(slug) || !name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply({ ok: false, error: 'Missing name or email' });

  if (!Object.prototype.hasOwnProperty.call(QUOTES, slug)) return reply({ ok: false, error: 'Unknown preview' });
  const q = QUOTES[slug];
  q.expired = Date.now() > Date.parse(q.expires);
  const items = [q.base].concat(d.d3 && q.addon ? [q.addon] : []);
  const total = items.reduce(function (t, it) { return t + it.amount; }, 0);
  const gst = Math.round(total / 11 * 100) / 100;
  const r = {
    name: name, email: email, phone: clean(d.phone, 40), org: clean(d.org, 160) || q.owner || q.client,
    po: clean(d.po, 60), notes: clean(d.notes, 2000)
  };
  const summary = [
    'Client: ' + q.client + (q.owner ? ' (' + q.owner + ')' : ''),
    'Requested by: ' + r.name + ', ' + r.email + (r.phone ? ', ' + r.phone : ''),
    'Organisation: ' + r.org,
    'Purchase order: ' + (r.po || 'not given'),
    items.map(function (it) { return it.name + ': ' + money(it.amount); }).join('\n'),
    'Total: ' + money(total) + ' AUD incl. GST (GST ' + money(gst) + ')',
    'Notes: ' + (r.notes || '-'),
    'Preview: ' + SITE + '/preview/' + slug
  ].join('\n');

  const why = !String(BUSINESS.abn).trim() ? "your ABN isn't filled in yet (BUSINESS.abn at the top of the script)"
    : q.expired ? 'the preview has expired'
    : tooManyInvoices(slug, email) ? 'there have been unusually many requests for this preview today' : '';
  if (why) {
    MailApp.sendEmail({ to: NOTIFY_EMAIL, replyTo: email, subject: 'Tax invoice request to send yourself: ' + q.client,
      body: 'This request was NOT sent automatically because ' + why + '. Please send the invoice yourself.\n\n' + summary });
    return reply({ ok: true, sent: false });
  }

  const no = nextInvoiceNumber();
  const today = new Date(), due = new Date(today.getTime() + BUSINESS.daysToPay * 864e5);
  const html = invoiceHtml({ no: no, date: fmtDate(today), due: fmtDate(due), r: r, q: q, slug: slug, items: items, total: total, gst: gst });
  const fileName = 'Tax invoice ' + no + ' - ' + q.client.replace(/&/g, 'and').replace(/[\\/:*?"<>|]/g, '') + '.pdf';
  const pdf = Utilities.newBlob(html, MimeType.HTML, no + '.html').getAs(MimeType.PDF).setName(fileName);
  const saved = getOrCreateFolder(INVOICE_FOLDER_NAME).createFile(pdf.copyBlob().setName(fileName));

  const bank = BUSINESS.bsb && BUSINESS.account
    ? '\nTo pay by bank transfer: ' + BUSINESS.bankName + ', BSB ' + BUSINESS.bsb + ', account ' + BUSINESS.account + '. Please use ' + no + ' as the reference.\n' : '';
  MailApp.sendEmail({
    to: email, replyTo: BUSINESS.email, name: BUSINESS.name,
    subject: 'Tax invoice ' + no + ' from ' + BUSINESS.name + ' – ' + q.client,
    body: 'Hi ' + name.split(' ')[0] + ',\n\nThanks for your request. Your tax invoice ' + no + ' for the ' + q.client + ' map is attached.\n\n' +
      'Total: ' + money(total) + ' AUD including GST, due by ' + fmtDate(due) + '.' + (r.po ? ' Purchase order: ' + r.po + '.' : '') + '\n\n' +
      'To pay by card, open your preview page and click Approve & Pay:\n' + SITE + '/preview/' + slug + '#quote\n' + bank +
      '\nAny questions, just reply to this email.\n\n' + BUSINESS.name + '\n' + BUSINESS.email,
    attachments: [pdf]
  });
  MailApp.sendEmail({ to: NOTIFY_EMAIL, replyTo: email, subject: 'Tax invoice ' + no + ' sent: ' + q.client + ' (' + money(total) + ')',
    body: 'Sent automatically to ' + email + '.\n\n' + summary + '\n\nSaved copy: ' + saved.getUrl() });
  return reply({ ok: true, sent: true, invoice: no });
}

function invoiceHtml(v) {
  const B = BUSINESS, e = esc;
  const rows = v.items.map(function (it) {
    return '<tr><td style="padding:10px 8px;border-bottom:1px solid #dbe5ee"><b>' + e(it.name) + '</b><br><span style="color:#5b6878;font-size:11px">' +
      e(it.detail || '') + '</span></td><td style="padding:10px 8px;border-bottom:1px solid #dbe5ee;text-align:right;white-space:nowrap">' + money(it.amount) + '</td></tr>';
  }).join('');
  const line = function (label, value, bold) {
    return '<tr><td style="padding:4px 8px;text-align:right;color:' + (bold ? '#16202c' : '#4a5868') + (bold ? ';font-weight:bold;font-size:15px' : '') + '">' + label +
      '</td><td style="padding:4px 8px;text-align:right;white-space:nowrap' + (bold ? ';font-weight:bold;font-size:15px' : '') + '">' + value + '</td></tr>';
  };
  const bank = B.bsb && B.account
    ? '<p style="margin:4px 0"><b>Bank transfer:</b> ' + e(B.bankName) + ' &middot; BSB ' + e(B.bsb) + ' &middot; Account ' + e(B.account) + ' &middot; Reference <b>' + e(v.no) + '</b></p>' : '';
  return '<html><head><meta charset="utf-8"><style>@page{size:A4;margin:16mm}body{font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#16202c}</style></head><body>' +
    '<table style="width:100%;border-collapse:collapse"><tr>' +
      '<td style="vertical-align:top"><div style="font-size:20px;font-weight:bold">' + e(B.name) + '</div>' +
        (B.legalName ? '<div>' + e(B.legalName) + '</div>' : '') +
        '<div>ABN ' + e(B.abn) + '</div>' + (B.address ? '<div>' + e(B.address) + '</div>' : '') +
        '<div>' + e(B.email) + (B.phone ? ' &middot; ' + e(B.phone) : '') + '</div></td>' +
      '<td style="vertical-align:top;text-align:right"><div style="font-size:26px;font-weight:bold;color:#0369a1">TAX INVOICE</div>' +
        '<div><b>Invoice no:</b> ' + e(v.no) + '</div><div><b>Date:</b> ' + e(v.date) + '</div><div><b>Due:</b> ' + e(v.due) + '</div>' +
        (v.r.po ? '<div><b>Purchase order:</b> ' + e(v.r.po) + '</div>' : '') + '</td>' +
    '</tr></table>' +
    '<table style="width:100%;border-collapse:collapse;margin-top:24px"><tr>' +
      '<td style="vertical-align:top;width:50%"><div style="color:#5b6878;font-size:11px;font-weight:bold">BILL TO</div><div style="font-weight:bold">' + e(v.r.org) + '</div>' +
        '<div>Attn: ' + e(v.r.name) + '</div><div>' + e(v.r.email) + (v.r.phone ? ' &middot; ' + e(v.r.phone) : '') + '</div></td>' +
      '<td style="vertical-align:top"><div style="color:#5b6878;font-size:11px;font-weight:bold">FOR</div><div style="font-weight:bold">' + e(v.q.client) + '</div><div>Custom park map</div></td>' +
    '</tr></table>' +
    '<table style="width:100%;border-collapse:collapse;margin-top:24px"><tr style="background:#f1f7fc">' +
      '<th style="padding:8px;text-align:left">Description</th><th style="padding:8px;text-align:right">Amount (incl. GST)</th></tr>' + rows + '</table>' +
    '<table style="width:60%;margin-left:40%;border-collapse:collapse;margin-top:10px">' +
      line('Subtotal (excl. GST)', money(Math.round((v.total - v.gst) * 100) / 100)) + line('GST (10%)', money(v.gst)) + line('Total (AUD, incl. GST)', money(v.total), true) +
    '</table>' +
    '<p style="margin-top:6px;color:#4a5868">The total price includes GST.</p>' +
    '<div style="margin-top:24px;padding:12px 14px;border:1px solid #dbe5ee;background:#f1f7fc">' +
      '<div style="font-weight:bold;margin-bottom:4px">How to pay (due ' + e(v.due) + ')</div>' +
      '<p style="margin:4px 0"><b>Card:</b> open your preview page and click Approve &amp; Pay: ' + e(SITE + '/preview/' + v.slug) + '</p>' + bank +
    '</div>' +
    '<p style="margin-top:24px;color:#5b6878">Thank you for your business. Questions? ' + e(B.email) + '</p>' +
    '</body></html>';
}

function money(n) { return '$' + Number(n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
function fmtDate(dt) { return Utilities.formatDate(dt, 'Australia/Sydney', 'd MMMM yyyy'); }
function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

// Invoice numbers run on from one another: INV-0001, INV-0002, ...
function nextInvoiceNumber() {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const p = PropertiesService.getScriptProperties(), n = Number(p.getProperty('INVOICE_NO') || 0) + 1;
    p.setProperty('INVOICE_NO', String(n));
    return 'INV-' + ('000' + n).slice(-4);
  } finally { lock.releaseLock(); }
}

// At most 5 automatic invoices per preview and 3 per email address in 6 hours; more are sent to you instead.
function tooManyInvoices(slug, email) {
  const c = CacheService.getScriptCache(), k1 = 'inv-s-' + slug, k2 = 'inv-e-' + email.toLowerCase().slice(0, 200);
  const a = Number(c.get(k1) || 0) + 1, b = Number(c.get(k2) || 0) + 1;
  c.put(k1, String(a), 21600); c.put(k2, String(b), 21600);
  return a > 5 || b > 3;
}

// Lets you open the web app URL in a browser to check it's running
function doGet() {
  return reply({ ok: true, message: 'Interactive Park Maps order receiver is running.' });
}

function getOrCreateFolder(name) {
  const it = DriveApp.getFoldersByName(name);
  return it.hasNext() ? it.next() : DriveApp.createFolder(name);
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
