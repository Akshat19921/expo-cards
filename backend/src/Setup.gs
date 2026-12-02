/**
 * Expo Cards - one-time setup. Safe to run again at any time.
 *
 * Creates (or finds):
 *   My Drive / Exhibition Cards /
 *     Exhibition Contacts DB   (spreadsheet with all tabs and headers)
 * Seeds Settings, Templates and the first Admin (from ADMIN_NAME).
 * Stores SPREADSHEET_ID and ROOT_FOLDER_ID in Script Properties.
 */
function setup() {
  var props = PropertiesService.getScriptProperties();
  var adminName = (props.getProperty('ADMIN_NAME') || '').trim();
  var adminPin = (props.getProperty('ADMIN_PIN') || '').trim();
  if (!adminName || !/^\d{4,6}$/.test(adminPin)) {
    throw new Error('Add Script Properties ADMIN_NAME and ADMIN_PIN (4 to 6 digits) first. See SETUP.md step 3.');
  }
  if (!props.getProperty('HMAC_SECRET')) {
    props.setProperty('HMAC_SECRET', Utilities.getUuid() + Utilities.getUuid());
  }

  // 1. Root Drive folder
  var root = null;
  var rootId = props.getProperty('ROOT_FOLDER_ID');
  if (rootId) { try { root = DriveApp.getFolderById(rootId); if (root.isTrashed()) root = null; } catch (e) { root = null; } }
  if (!root) {
    var it = DriveApp.getRootFolder().getFoldersByName(CONFIG.ROOT_FOLDER_NAME);
    root = it.hasNext() ? it.next() : DriveApp.createFolder(CONFIG.ROOT_FOLDER_NAME);
    props.setProperty('ROOT_FOLDER_ID', root.getId());
  }

  // 2. Spreadsheet inside the root folder
  var ss = null;
  var ssId = props.getProperty('SPREADSHEET_ID');
  if (ssId) { try { ss = SpreadsheetApp.openById(ssId); if (DriveApp.getFileById(ssId).isTrashed()) ss = null; } catch (e) { ss = null; } }
  if (!ss) {
    var files = root.getFilesByName(CONFIG.SPREADSHEET_NAME);
    if (files.hasNext()) {
      ss = SpreadsheetApp.open(files.next());
    } else {
      ss = SpreadsheetApp.create(CONFIG.SPREADSHEET_NAME);
      DriveApp.getFileById(ss.getId()).moveTo(root);
    }
    props.setProperty('SPREADSHEET_ID', ss.getId());
  }
  ss.setSpreadsheetTimeZone(CONFIG.TIMEZONE);

  // 3. Tabs and headers
  var order = [EC.SHEETS.EXHIBITIONS, EC.SHEETS.CONTACTS, EC.SHEETS.TEAM, EC.SHEETS.TEMPLATES, EC.SHEETS.SETTINGS, EC.SHEETS.LOG];
  order.forEach(function (name) { ensureTab_(ss, name, EC.HEADERS[name]); });
  var def = ss.getSheetByName('Sheet1');
  if (def && def.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(def);
  ss.getSheetByName(EC.SHEETS.LOG).hideSheet();

  // Status dropdown on Contacts
  var contacts = ss.getSheetByName(EC.SHEETS.CONTACTS);
  var statusCol = EC.HEADERS.Contacts.indexOf('Status') + 1;
  contacts.getRange(2, statusCol, contacts.getMaxRows() - 1, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(['New', 'Contacted', 'Done'], true).setAllowInvalid(true).build());
  var teamSheet = ss.getSheetByName(EC.SHEETS.TEAM);
  teamSheet.getRange(2, 3, teamSheet.getMaxRows() - 1, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(['Admin', 'Staff'], true).setAllowInvalid(false).build());
  teamSheet.getRange(2, 4, teamSheet.getMaxRows() - 1, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(['Yes', 'No'], true).setAllowInvalid(true).build());

  // 4. Seed data (only what is missing)
  var deps = realDeps_();
  var settingsT = deps.db.table(EC.SHEETS.SETTINGS);
  var have = {};
  settingsT.all().forEach(function (r) { have[String(r['Key']).trim()] = true; });
  EC.DEFAULT_SETTINGS.forEach(function (kv) {
    if (!have[kv[0]]) settingsT.append({ 'Key': kv[0], 'Value': kv[0] === 'My Display Name' ? adminName : kv[1] });
  });

  var tplT = deps.db.table(EC.SHEETS.TEMPLATES);
  var haveTpl = {};
  tplT.all().forEach(function (r) { var c = EC.category(r['Category']); if (c) haveTpl[c.key] = true; });
  EC.CATEGORIES.forEach(function (c) {
    if (!haveTpl[c.key]) tplT.append({ 'Category': c.label, 'WhatsApp Message': EC.defaultTemplate(c.key) });
  });

  var teamT = deps.db.table(EC.SHEETS.TEAM);
  var hasAdmin = teamT.all().some(function (r) { return String(r['Name']).trim().toLowerCase() === adminName.toLowerCase(); });
  if (!hasAdmin) {
    // PIN cell left empty on purpose: the admin PIN stays in Script Properties (ADMIN_PIN).
    teamT.append({ 'Name': adminName, 'PIN': '', 'Role': 'Admin', 'Active': 'Yes' });
    teamSheet.getRange(teamSheet.getLastRow(), 2).setNote('Admin PIN is kept in Script Properties (ADMIN_PIN), not here.');
  }

  Logger.log('Setup complete.');
  Logger.log('Drive folder: ' + root.getUrl());
  Logger.log('Spreadsheet: ' + ss.getUrl());
  Logger.log('Next: Deploy > New deployment > Web app. See SETUP.md.');
  return { folder: root.getUrl(), spreadsheet: ss.getUrl() };
}

function ensureTab_(ss, name, headers) {
  var sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  var lastCol = sh.getLastColumn();
  var current = lastCol ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); }) : [];
  var missing = headers.filter(function (h) { return current.indexOf(h) === -1; });
  if (missing.length) {
    var startCol = current.filter(String).length ? current.length + 1 : 1;
    sh.getRange(1, startCol, 1, missing.length).setValues([missing]);
  }
  var width = sh.getLastColumn();
  // Everything as plain text so phone numbers like +9198... and PINs like 0123 stay exactly as typed.
  sh.getRange(1, 1, sh.getMaxRows(), width).setNumberFormat('@');
  sh.getRange(1, 1, 1, width).setFontWeight('bold').setBackground('#3B2414').setFontColor('#FBF5EA');
  sh.setFrozenRows(1);
  return sh;
}
