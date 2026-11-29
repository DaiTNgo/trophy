## ADDED Requirements

### Requirement: Column codes identify template columns
The system SHALL identify every data column of an uploaded pricing or ward zoning workbook by a machine code written in square brackets at the end of the header cell, matching `\[([A-Z][A-Z0-9_]{1,40})\]\s*$`. Text before the code SHALL be ignored. Column order SHALL NOT matter.

#### Scenario: Header with label and code
- **WHEN** a header cell contains `Hệ số nhân với nội thành HN và HCM (%) [REGION_NOI_THANH]`
- **THEN** the column is read as region `NOI_THANH`

#### Scenario: Header with code only
- **WHEN** a header cell contains only `[QTY_MIN]`
- **THEN** the column is read as `QTY_MIN`

#### Scenario: Reordered columns
- **WHEN** the `DAYS_MIN` column is moved before `QTY_MIN`
- **THEN** the file parses to the same data as the original order

#### Scenario: Missing or duplicate code
- **WHEN** a required code is absent, or the same code appears in two header cells
- **THEN** the upload is rejected with an error naming the code

### Requirement: Pricing table workbook format
The pricing table workbook SHALL contain one season factor cell labelled with `[SEASON_FACTOR]` above the table (value in the cell to its right) and a table with columns `QTY_MIN`, `QTY_MAX`, `DAYS_MIN`, `DAYS_MAX` and one or more `REGION_<CODE>` columns. The set of `REGION_<CODE>` columns SHALL define the region codes available to ward zoning.

#### Scenario: Seed table parses
- **WHEN** the template generated from the initial CSV parameters is uploaded unchanged
- **THEN** it parses to 4 quantity bands (1–10, 11–25, 26–50, 51–100), 3 day ranges per band, 4 regions and season factor 100%

#### Scenario: Season factor missing
- **WHEN** no cell contains `[SEASON_FACTOR]` or its right-hand cell is empty
- **THEN** the upload is rejected with error `season_factor_missing`

### Requirement: Coefficients are percentage numbers
Coefficient cells and the season factor SHALL be numeric cells expressed in percent (`210` means 210%), non-negative, with at most 2 decimal places. `0` SHALL mean "not served". Values greater than 0 and less than 10 SHALL be rejected as likely mistakes. Text cells SHALL be rejected. Accepted values SHALL be stored as integer basis points (`value × 100`).

#### Scenario: Valid percentage
- **WHEN** a coefficient cell contains the number `207.5`
- **THEN** it is stored as `20750` basis points

#### Scenario: Old ratio style rejected
- **WHEN** a coefficient cell contains `2.1`
- **THEN** the upload is rejected with an error for that row and column suggesting `210`

#### Scenario: Text percentage rejected
- **WHEN** a coefficient cell contains the text `"210%"`
- **THEN** the upload is rejected with an error for that row and column

### Requirement: Pricing table ranges are complete and non-overlapping
Quantity bands (`QTY_MIN..QTY_MAX`, inclusive, empty `QTY_MAX` meaning unbounded) SHALL start at 1 and be contiguous without overlap. Within each band, day ranges (`DAYS_MIN..DAYS_MAX`, inclusive) SHALL start at 1, be contiguous without overlap, and the last range SHALL have an empty `DAYS_MAX`.

#### Scenario: Gap between bands
- **WHEN** bands are 1–10 and 12–25
- **THEN** the upload is rejected with a gap error referencing the rows

#### Scenario: Overlapping day ranges
- **WHEN** a band has day ranges 1–3 and 3–5
- **THEN** the upload is rejected with an overlap error referencing the rows

#### Scenario: Last day range bounded
- **WHEN** the last day range of a band has `DAYS_MAX` = 10
- **THEN** the upload is rejected with error `days_range_not_open_ended`

### Requirement: Ward zoning workbook format
The ward zoning workbook SHALL contain columns `WARD_CODE`, `WARD_NAME`, `WARD_LEVEL`, `PROVINCE_CODE`, `PROVINCE_NAME`, `REGION`. Each ward SHALL have exactly one region code. `WARD_CODE` SHALL be unique. Numeric codes SHALL be normalised (`WARD_CODE` left-padded to 5 digits, `PROVINCE_CODE` to 2 digits) and names trimmed with internal line breaks collapsed. A province code SHALL map to a single province name.

#### Scenario: Excel dropped leading zeros
- **WHEN** `WARD_CODE` is the number `4`
- **THEN** it is stored as `00004`

#### Scenario: Name with line break
- **WHEN** `WARD_NAME` is `Phường \nHoàn Kiếm`
- **THEN** it is stored as `Phường Hoàn Kiếm`

#### Scenario: Missing region
- **WHEN** a ward row has an empty `REGION`
- **THEN** the upload is rejected with an error for that row

#### Scenario: Duplicate ward code
- **WHEN** two rows share `WARD_CODE` `00004`
- **THEN** the upload is rejected listing both rows

### Requirement: Cross-file region consistency
Every `REGION` value in the ward zoning SHALL exist as a `REGION_<CODE>` column in the pricing table that is active at the time of activation, and a pricing table SHALL NOT be activated if it drops a region code used by the active ward zoning.

#### Scenario: Ward uses unknown region
- **WHEN** a ward zoning file with region `DA_NANG` is activated while the active pricing table has no `REGION_DA_NANG`
- **THEN** activation is rejected listing the offending rows

#### Scenario: Pricing drops used region
- **WHEN** a pricing table without `REGION_NGOAI_THANH` is activated while 184 wards use `NGOAI_THANH`
- **THEN** activation is rejected stating 184 wards use that region

### Requirement: Validation errors are reported per cell
A rejected upload SHALL return all errors found (not only the first), each with sheet name, row number, column code (when applicable), error code and Vietnamese message. A rejected upload SHALL NOT change any stored version.

#### Scenario: Multiple errors
- **WHEN** a file has a text coefficient on row 5 and a missing region on row 9
- **THEN** the response lists both errors and no version is created

### Requirement: Template download reflects active data
Downloading a template SHALL return an xlsx containing the currently active data of that kind (or the seed defaults when none is active), with a `Hướng dẫn` sheet that the parser ignores, code columns formatted as Text, and the ward `REGION` column constrained by a dropdown of the active region codes.

#### Scenario: Round trip
- **WHEN** an admin downloads the active pricing template and uploads it unchanged
- **THEN** validation passes and the diff is empty
