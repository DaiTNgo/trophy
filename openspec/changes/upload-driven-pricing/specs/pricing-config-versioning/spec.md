## ADDED Requirements

### Requirement: Independent versioned configs
The system SHALL keep two independent configuration kinds, `pricing_table` and `ward_zoning`, each with its own version history. Each kind SHALL have at most one `active` and at most one `pending` version.

#### Scenario: Activating pricing leaves zoning untouched
- **WHEN** a new pricing table version is activated
- **THEN** the active ward zoning version is unchanged

### Requirement: Admin uploads require super-admin approval
An upload by a user with role `admin` that passes validation SHALL create a `pending` version and return its diff against the active version. A newer pending upload for the same kind SHALL replace the previous pending version (marked `rejected` with note "replaced").

#### Scenario: Admin upload
- **WHEN** an `admin` uploads a valid pricing table
- **THEN** a pending version is created, the active version keeps being used for quotes, and the response includes the diff

#### Scenario: Second pending upload
- **WHEN** an `admin` uploads another valid pricing table while one is pending
- **THEN** the earlier pending version becomes `rejected` with note "replaced" and the new one is pending

### Requirement: Super-admin review
A `super-admin` SHALL be able to approve or reject a pending version. Approval SHALL re-run full validation including cross-file region consistency against the other kind's active version; on success the pending version becomes `active` and the previous active becomes `superseded`. Rejection SHALL require a note. A `super-admin` upload SHALL become active immediately.

#### Scenario: Approve
- **WHEN** a super-admin approves a pending pricing table
- **THEN** it becomes active and subsequent quotes use it

#### Scenario: Approval fails cross-check
- **WHEN** a super-admin approves a pending pricing table that drops a region now used by the active zoning
- **THEN** approval is rejected with the cross-file error and the version stays pending

#### Scenario: Admin cannot approve
- **WHEN** a user with role `admin` calls the approve endpoint
- **THEN** the response is 403

#### Scenario: Super-admin self upload
- **WHEN** a super-admin uploads a valid ward zoning file
- **THEN** it becomes active without a pending step

### Requirement: Diff preview
For any uploaded or pending version the system SHALL provide a diff against the active version: for pricing, changed season factor and changed/added/removed rows and region columns; for ward zoning, counts and lists of added, removed and region-changed wards.

#### Scenario: Ward region change
- **WHEN** a zoning upload moves ward `07192` from `TINH_CON_LAI` to `TINH_PHUC_VU`
- **THEN** the diff lists `07192 Đặc khu Cô Tô: TINH_CON_LAI → TINH_PHUC_VU` and reports 0 added, 0 removed

### Requirement: History and rollback
The system SHALL list versions per kind with uploader, upload time, reviewer, review time, status and note, allow downloading the original file of any version, and allow restoring an older version. A restore SHALL create a new version copying the older payload and follow the same approval rules as an upload.

The history SHALL be paged: the active and pending versions are always returned on their own, and closed versions (`superseded`, `rejected`) come newest first in pages of 10 (max 50) with a cursor, filterable by status. The admin screen SHALL pin the active and pending versions above the closed history, show only superseded versions by default with a filter for rejected or all, and load older versions on demand ("Xem thêm"). Versions are never deleted.

#### Scenario: Paged history
- **WHEN** a kind has 12 superseded versions and one active version and the history is requested without options
- **THEN** the response holds the active version, the 10 newest superseded versions, and a cursor that returns the remaining 2

#### Scenario: Admin restore
- **WHEN** an `admin` restores a superseded pricing version
- **THEN** a pending version referencing the restored version is created

#### Scenario: Super-admin restore
- **WHEN** a super-admin restores a superseded pricing version
- **THEN** it becomes active immediately

### Requirement: Access control
Only authenticated `admin` or `super-admin` users SHALL access configuration endpoints. Storefront endpoints SHALL only expose data needed for checkout (province list, wards of a province, quote results), never version metadata or coefficient tables.

#### Scenario: Anonymous access
- **WHEN** an unauthenticated request calls the admin upload endpoint
- **THEN** the response is 401

### Requirement: Admin settings screen
The admin app SHALL provide Settings → "Bảng giá & phân vùng" with one tab per kind, each offering download template, upload, diff preview, approve/reject (super-admin), and version history with restore. The settings navigation SHALL show a pending badge when a pending version exists.

#### Scenario: Pending badge
- **WHEN** a pricing version is pending
- **THEN** the settings entry shows a "1 chờ duyệt" badge

### Requirement: Initial data
The system SHALL provide a seed that activates the initial pricing table (from the CSV parameters) and ward zoning (from the ward list, with ward `07192` Đặc khu Cô Tô assigned to `TINH_CON_LAI`).

#### Scenario: Fresh database
- **WHEN** the seed runs on a database without active versions
- **THEN** both kinds have an active version and a quote for a Hà Nội inner ward with 5 items and 3–5 days returns coefficient 200%
