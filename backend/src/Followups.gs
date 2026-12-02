/**
 * Expo Cards - daily follow-up email.
 * Run installTriggers() once. It emails follow-ups due today or overdue
 * (Status not "Done") every morning at the hour in Settings > "Digest Hour (IST)".
 */
function installTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sendFollowupDigest') ScriptApp.deleteTrigger(t);
  });
  var hour = EC.createApi(realDeps_()).settings().digestHour;
  ScriptApp.newTrigger('sendFollowupDigest').timeBased().everyDays(1).atHour(hour).inTimezone(CONFIG.TIMEZONE).create();
  Logger.log('Daily follow-up email scheduled around ' + hour + ':00 IST.');
}

function sendFollowupDigest() {
  var api = EC.createApi(realDeps_());
  var s = api.settings();
  var today = EC.ymdIST(new Date());
  var digest = EC.buildDigest(api.contactRows(), today, s);
  if (!digest.count) { Logger.log('No follow-ups due.'); return 0; }
  var to = s.digestEmail || Session.getEffectiveUser().getEmail();
  MailApp.sendEmail({ to: to, subject: digest.subject, htmlBody: digest.html, name: 'Expo Cards' });
  Logger.log('Sent ' + digest.count + ' follow-up(s) to ' + to);
  return digest.count;
}
