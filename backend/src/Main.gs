/**
 * Expo Cards - web app entry point (JSON API).
 *
 * Deploy as: Web app, Execute as "Me", Who has access "Anyone".
 * Security comes from the signed PIN token checked on every action (see Logic.js).
 *
 * CORS GOTCHA (important):
 *   Apps Script web apps cannot answer CORS "preflight" (OPTIONS) requests.
 *   So the PWA must send a "simple" request:
 *     fetch(URL, { method: 'POST',
 *                  headers: { 'Content-Type': 'text/plain;charset=utf-8' },
 *                  body: JSON.stringify({...}),
 *                  redirect: 'follow' })
 *   - text/plain (NOT application/json) avoids the preflight.
 *   - The body is still a JSON string; we parse it from e.postData.contents.
 *   - Apps Script replies with a 302 redirect to script.googleusercontent.com,
 *     which serves the JSON with Access-Control-Allow-Origin: *. fetch follows it.
 */
function doPost(e) {
  var req;
  try {
    req = JSON.parse((e && e.postData && e.postData.contents) || '');
  } catch (x) {
    return json_({ ok: false, error: 'bad_request', message: 'Body must be JSON text.' });
  }
  return json_(api_().handle(req));
}

function doGet() {
  return json_({ ok: true, app: 'Expo Cards API', message: 'This address is for the Expo Cards app. It is working.' });
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

var API_ = null;
function api_() {
  if (!API_) API_ = EC.createApi(realDeps_());
  return API_;
}
