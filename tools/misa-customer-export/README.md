# MISA customer export

Standalone scripts: pull every Customer (`export.mjs`) or Contact (`export-contacts.mjs`) page from
MISA AMIS CRM and save each raw response to its own file. Nothing is converted or merged; processing (Excel, DB import) comes later.
No dependencies and no link to the rest of the repo; it only needs Node 20+.
Endpoints and parameters follow https://developer.misa.vn/products-openapi/AMISCRM.

## Run

```bash
cd tools/misa-customer-export
cp .env.example .env        # fill MISA_CLIENT_ID, MISA_CLIENT_SECRET, MISA_API_KEY
node --env-file=.env export.mjs --max-pages 1   # probe: one page only
node --env-file=.env export.mjs                 # everything
node --env-file=.env export-contacts.mjs        # same, for Contacts (GET /Contacts)
```

## Output

`misa-customers-out/page-0000.json`, `page-0001.json`, ... (Contacts go to `misa-contacts-out/`): the
response body exactly as MISA sent it.
The script stops at the first page with fewer than 100 records. A page that MISA answers with an error leaves
`page-NNNN.error.txt` with the raw failing body.

Re-running skips pages already on disk, so an interrupted run resumes. `--fresh` fetches everything again.

| Option               | Default                                    |                                                                   |
| -------------------- | ------------------------------------------ | ----------------------------------------------------------------- |
| `--out <dir>`        | `misa-customers-out` / `misa-contacts-out` | where the page files go                                           |
| `--resource <name>`  | `Customers`                                | `Customers` or `Contacts` (`export-contacts.mjs` sets it for you) |
| `--page-size <n>`    | `100`                                      | MISA maximum is 100                                               |
| `--order-by <field>` | `modified_date`                            |                                                                   |
| `--desc`             | off (ascending)                            |                                                                   |
| `--max-pages <n>`    | all                                        | stop after n fetched pages                                        |
| `--fresh`            | off                                        | ignore saved pages                                                |

## Limits and errors

- Pacing is ~170 calls/min, under MISA's 200 per 60 s for `customers` and for `contacts`.
- There are no automatic retries: any failed request (network, 5xx, rate limit, expired token) stops the run with a message. Saved pages are kept; run the same command to resume.

## Privacy

The output contains customer names, phone numbers and emails. The folder is git-ignored; do not
share it. The script logs counts only, never customer values or credentials.
