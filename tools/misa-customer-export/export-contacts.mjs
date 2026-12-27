#!/usr/bin/env node
/**
 * Fetch MISA AMIS CRM Contacts (GET /Contacts), one raw response file per page.
 * Same behaviour, options and env as export.mjs; output goes to misa-contacts-out/ by default.
 *
 *   node --env-file=.env export-contacts.mjs --max-pages 1   # probe
 *   node --env-file=.env export-contacts.mjs                 # everything
 */
process.argv.push("--resource", "Contacts");
await import("./export.mjs");
