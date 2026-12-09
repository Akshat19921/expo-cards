/**
 * Expo Cards - settings you may want to change in code.
 * Secrets do NOT go here. They live in Project Settings > Script Properties:
 *   ADMIN_NAME      - your name as it should appear in the app (e.g. "Akshat")
 *   ADMIN_PIN       - your 4-6 digit PIN (set from the app's first-run screen)
 *   GEMINI_API_KEY  - from aistudio.google.com (pasted on the first-run screen or in app Settings)
 *   HMAC_SECRET     - optional; setup() creates a random one if missing
 * setup() adds SPREADSHEET_ID and ROOT_FOLDER_ID itself.
 */
var CONFIG = {
  // Cheapest current Gemini model that reads images well (checked Dec 2026).
  // To change: see https://ai.google.dev/gemini-api/docs/models
  GEMINI_MODEL: 'gemini-3.5-flash-lite',
  GEMINI_TEMPERATURE: 0,

  ROOT_FOLDER_NAME: 'Exhibition Cards',
  SPREADSHEET_NAME: 'Exhibition Contacts DB',
  TIMEZONE: 'Asia/Kolkata'
};
