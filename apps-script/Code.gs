/**
 * Interactive Park Maps – order receiver
 * Saves each website order into Google Drive:  New Orders / <date> – <park> – <order id> /
 * and emails you a notification.
 *
 * Setup: see the steps Claude sent you. Only change the two settings below.
 */

// ---- SETTINGS ----
const ORDERS_FOLDER_NAME = 'New Orders';               // Drive folder orders are saved into (created if missing)
const NOTIFY_EMAIL = Session.getEffectiveUser().getEmail(); // or put your email in quotes, e.g. 'hello@interactiveparkmaps.com.au'
// -------------------

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);

    // Spam trap: real people never fill in this hidden field
    if (data.website) return reply({ ok: true });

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
