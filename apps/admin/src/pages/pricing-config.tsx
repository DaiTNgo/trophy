import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { Badge, Button, Container, Heading, Label, Select, StatusBadge, Table, Tabs, Text, Textarea, toast, usePrompt } from "@medusajs/ui";
import { Check, Download, FileDown, History, RotateCcw, Upload, X } from "lucide-react";
import { useAuth } from "../hooks/use-auth";
import { isSuperAdmin } from "../lib/auth-utils";
import { formatAdminDate } from "../lib/orders-client";
import {
  approvePricingConfig,
  downloadPricingTemplate,
  downloadPricingVersionFile,
  fetchPricingConfigDiff,
  fetchPricingConfigHistory,
  formatPercentBps,
  PricingConfigValidationError,
  rejectPricingConfig,
  restorePricingConfig,
  uploadPricingConfig,
  type ConfigValidationError,
  type PricingConfigDiff,
  type PricingConfigHistoryFilter,
  type PricingConfigHistoryPage,
  type PricingConfigKind,
  type PricingConfigVersion,
  type PricingTableDiff,
  type WardZoningDiff,
} from "../lib/pricing-config-client";

const KIND_LABELS: Record<PricingConfigKind, string> = {
  pricing_table: "Bảng giá",
  ward_zoning: "Phân vùng xã",
};

const STATUS: Record<PricingConfigVersion["status"], { label: string; color: "green" | "orange" | "grey" | "red" }> = {
  active: { label: "Đang áp dụng", color: "green" },
  pending: { label: "Chờ duyệt", color: "orange" },
  superseded: { label: "Đã thay thế", color: "grey" },
  rejected: { label: "Từ chối", color: "red" },
};

const HISTORY_FILTERS: Array<{ value: PricingConfigHistoryFilter; label: string }> = [
  { value: "superseded", label: "Đã thay thế" },
  { value: "rejected", label: "Từ chối" },
  { value: "all", label: "Tất cả" },
];

const HISTORY_EMPTY: Record<PricingConfigHistoryFilter, string> = {
  superseded: "Chưa có phiên bản cũ nào bị thay thế.",
  rejected: "Chưa có phiên bản nào bị từ chối.",
  all: "Chưa có phiên bản cũ nào.",
};

const LIST_LIMIT = 200;
const range = (min: number, max: number | null, unit = "") => (max === null ? `từ ${min}${unit}` : `${min}–${max}${unit}`);

function ErrorTable({ errors }: { errors: ConfigValidationError[] }) {
  return (
    <div className="flex flex-col gap-y-2 rounded-lg border border-ui-border-error bg-ui-bg-subtle p-3">
      <Text size="small" weight="plus" className="text-ui-fg-error">
        File có {errors.length} lỗi. Chưa có thay đổi nào được lưu — sửa file rồi upload lại.
      </Text>
      <div className="max-h-80 overflow-auto">
        <Table>
          <Table.Header>
            <Table.Row>
              <Table.HeaderCell>Sheet</Table.HeaderCell>
              <Table.HeaderCell>Dòng</Table.HeaderCell>
              <Table.HeaderCell>Cột</Table.HeaderCell>
              <Table.HeaderCell>Lỗi</Table.HeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {errors.slice(0, LIST_LIMIT).map((error, index) => (
              <Table.Row key={`${error.row}-${error.column}-${index}`}>
                <Table.Cell>{error.sheet ?? "—"}</Table.Cell>
                <Table.Cell>{error.row ?? "—"}</Table.Cell>
                <Table.Cell className="font-mono">{error.column ?? "—"}</Table.Cell>
                <Table.Cell className="whitespace-normal">{error.message}</Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table>
      </div>
      {errors.length > LIST_LIMIT ? (
        <Text size="xsmall" className="text-ui-fg-muted">Đang hiển thị {LIST_LIMIT}/{errors.length} lỗi.</Text>
      ) : null}
    </div>
  );
}

function PricingDiffView({ diff }: { diff: PricingTableDiff }) {
  const changes = diff.rowsChanged.flatMap((row) =>
    row.changes.map((change) => ({ ...change, key: `${row.key}-${change.region}`, row })),
  );
  return (
    <div className="flex flex-col gap-y-3">
      {diff.seasonFactor ? (
        <Text size="small">
          Hệ số mùa vụ: {formatPercentBps(diff.seasonFactor.fromBps)} → <strong>{formatPercentBps(diff.seasonFactor.toBps)}</strong>
        </Text>
      ) : null}
      {diff.regionsAdded.length > 0 ? <Text size="small">Thêm vùng: {diff.regionsAdded.join(", ")}</Text> : null}
      {diff.regionsRemoved.length > 0 ? <Text size="small">Bỏ vùng: {diff.regionsRemoved.join(", ")}</Text> : null}
      {diff.rowsAdded.length > 0 || diff.rowsRemoved.length > 0 ? (
        <Text size="small">
          Thêm {diff.rowsAdded.length} dòng, bỏ {diff.rowsRemoved.length} dòng (nhóm số lượng / khoảng ngày).
        </Text>
      ) : null}
      {changes.length > 0 ? (
        <Table>
          <Table.Header>
            <Table.Row>
              <Table.HeaderCell>Số lượng</Table.HeaderCell>
              <Table.HeaderCell>Thời gian SX</Table.HeaderCell>
              <Table.HeaderCell>Vùng</Table.HeaderCell>
              <Table.HeaderCell>Cũ → Mới</Table.HeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {changes.map((change) => (
              <Table.Row key={change.key}>
                <Table.Cell>{range(change.row.qtyMin, change.row.qtyMax)}</Table.Cell>
                <Table.Cell>{range(change.row.daysMin, change.row.daysMax, " ngày")}</Table.Cell>
                <Table.Cell className="font-mono">{change.region}</Table.Cell>
                <Table.Cell>
                  {formatPercentBps(change.fromBps)} → <strong>{formatPercentBps(change.toBps)}</strong>
                </Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table>
      ) : null}
    </div>
  );
}

function WardDiffView({ diff }: { diff: WardZoningDiff }) {
  return (
    <div className="flex flex-col gap-y-3">
      <div className="flex flex-wrap gap-2">
        <Badge size="small">Thêm {diff.addedCount} xã</Badge>
        <Badge size="small">Bỏ {diff.removedCount} xã</Badge>
        <Badge size="small">Đổi vùng {diff.regionChangedCount} xã</Badge>
        <Badge size="small">Đổi tên/tỉnh {diff.renamedCount} xã</Badge>
      </div>
      {diff.regionChanged.length > 0 ? (
        <Table>
          <Table.Header>
            <Table.Row>
              <Table.HeaderCell>Mã</Table.HeaderCell>
              <Table.HeaderCell>Xã</Table.HeaderCell>
              <Table.HeaderCell>Tỉnh</Table.HeaderCell>
              <Table.HeaderCell>Vùng</Table.HeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {diff.regionChanged.slice(0, LIST_LIMIT).map((ward) => (
              <Table.Row key={ward.code}>
                <Table.Cell className="font-mono">{ward.code}</Table.Cell>
                <Table.Cell>{ward.name}</Table.Cell>
                <Table.Cell>{ward.provinceName}</Table.Cell>
                <Table.Cell className="font-mono">
                  {ward.fromRegion} → <strong>{ward.toRegion}</strong>
                </Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table>
      ) : null}
      {diff.removed.length > 0 ? (
        <Text size="small" className="text-ui-fg-subtle">
          Xã bị bỏ: {diff.removed.slice(0, 30).map((ward) => `${ward.code} ${ward.name}`).join("; ")}
          {diff.removed.length > 30 ? "; …" : ""}
        </Text>
      ) : null}
      {diff.added.length > 0 && diff.added.length <= 30 ? (
        <Text size="small" className="text-ui-fg-subtle">
          Xã mới: {diff.added.map((ward) => `${ward.code} ${ward.name} (${ward.region})`).join("; ")}
        </Text>
      ) : null}
    </div>
  );
}

function DiffView({ diff }: { diff: PricingConfigDiff }) {
  if (diff.isEmpty) {
    return <Text size="small" className="text-ui-fg-subtle">Không có thay đổi so với dữ liệu đang áp dụng.</Text>;
  }
  return diff.kind === "pricing_table" ? <PricingDiffView diff={diff} /> : <WardDiffView diff={diff} />;
}

function PendingCard({
  version,
  canReview,
  onReviewed,
}: {
  version: PricingConfigVersion;
  canReview: boolean;
  onReviewed: () => void;
}) {
  const [diff, setDiff] = useState<PricingConfigDiff | null>(null);
  const [errors, setErrors] = useState<ConfigValidationError[] | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchPricingConfigDiff(version.id)
      .then((response) => !cancelled && setDiff(response.diff as PricingConfigDiff))
      .catch((error) => !cancelled && toast.error(error instanceof Error ? error.message : "Không tải được so sánh"));
    return () => {
      cancelled = true;
    };
  }, [version.id]);

  async function approve() {
    setBusy("approve");
    setErrors(null);
    try {
      await approvePricingConfig(version.id);
      toast.success("Đã duyệt — phiên bản mới đang được áp dụng");
      onReviewed();
    } catch (error) {
      if (error instanceof PricingConfigValidationError) setErrors(error.errors);
      else toast.error(error instanceof Error ? error.message : "Duyệt thất bại");
    } finally {
      setBusy(null);
    }
  }

  async function reject() {
    if (!note.trim()) {
      toast.error("Nhập lý do từ chối");
      return;
    }
    setBusy("reject");
    try {
      await rejectPricingConfig(version.id, note.trim());
      toast.success("Đã từ chối phiên bản chờ duyệt");
      onReviewed();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Từ chối thất bại");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-y-3 rounded-lg border border-ui-tag-orange-border bg-ui-tag-orange-bg/30 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-col">
          <Text size="small" weight="plus">
            Phiên bản #{version.id} chờ duyệt{version.restoredFromVersionId ? ` (khôi phục từ #${version.restoredFromVersionId})` : ""}
          </Text>
          <Text size="xsmall" className="text-ui-fg-subtle">
            {version.uploadedBy.name} · {formatAdminDate(version.uploadedAt)}
            {version.sourceFileName ? ` · ${version.sourceFileName}` : ""}
          </Text>
        </div>
        <StatusBadge color="orange">Chờ duyệt</StatusBadge>
      </div>
      {diff ? <DiffView diff={diff} /> : <Text size="small" className="text-ui-fg-muted">Đang tải thay đổi…</Text>}
      {errors ? <ErrorTable errors={errors} /> : null}
      {canReview ? (
        <div className="flex flex-col gap-y-2">
          <Label htmlFor={`reject-note-${version.id}`}>Lý do từ chối</Label>
          <Textarea
            id={`reject-note-${version.id}`}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Bắt buộc khi từ chối"
            rows={2}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="small" onClick={reject} isLoading={busy === "reject"} disabled={busy !== null}>
              <X className="h-4 w-4" />
              Từ chối
            </Button>
            <Button size="small" onClick={approve} isLoading={busy === "approve"} disabled={busy !== null}>
              <Check className="h-4 w-4" />
              Duyệt và áp dụng
            </Button>
          </div>
        </div>
      ) : (
        <Text size="xsmall" className="text-ui-fg-subtle">Đang chờ super-admin duyệt. Bảng đang áp dụng vẫn được dùng để tính giá.</Text>
      )}
    </div>
  );
}

function HistoryTable({
  versions,
  emptyText,
  superAdmin,
  onRestored,
}: {
  versions: PricingConfigVersion[];
  emptyText: string;
  superAdmin: boolean;
  onRestored: (diff: PricingConfigDiff, version: PricingConfigVersion) => void;
}) {
  const prompt = usePrompt();
  const [restoring, setRestoring] = useState<number | null>(null);

  async function restore(version: PricingConfigVersion) {
    const confirmed = await prompt({
      title: `Khôi phục phiên bản #${version.id}?`,
      description: superAdmin
        ? "Dữ liệu của phiên bản này sẽ được áp dụng ngay."
        : "Một phiên bản chờ duyệt mới sẽ được tạo từ dữ liệu này.",
      confirmText: "Khôi phục",
      cancelText: "Hủy",
    });
    if (!confirmed) return;
    setRestoring(version.id);
    try {
      const result = await restorePricingConfig(version.id);
      toast.success(superAdmin ? "Đã khôi phục và áp dụng" : "Đã tạo phiên bản chờ duyệt");
      onRestored(result.diff, result.version);
    } catch (error) {
      if (error instanceof PricingConfigValidationError) {
        toast.error(error.errors.map((item) => item.message).join(" "));
      } else {
        toast.error(error instanceof Error ? error.message : "Khôi phục thất bại");
      }
    } finally {
      setRestoring(null);
    }
  }

  if (versions.length === 0) {
    return <Text size="small" className="text-ui-fg-muted">{emptyText}</Text>;
  }

  return (
    <Table>
      <Table.Header>
        <Table.Row>
          <Table.HeaderCell>#</Table.HeaderCell>
          <Table.HeaderCell>Trạng thái</Table.HeaderCell>
          <Table.HeaderCell>Upload</Table.HeaderCell>
          <Table.HeaderCell>Duyệt</Table.HeaderCell>
          <Table.HeaderCell>Ghi chú</Table.HeaderCell>
          <Table.HeaderCell className="text-right">Thao tác</Table.HeaderCell>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {versions.map((version) => (
          <Table.Row key={version.id}>
            <Table.Cell>
              #{version.id}
              {version.restoredFromVersionId ? (
                <Text size="xsmall" className="text-ui-fg-muted">từ #{version.restoredFromVersionId}</Text>
              ) : null}
            </Table.Cell>
            <Table.Cell>
              <StatusBadge color={STATUS[version.status].color}>{STATUS[version.status].label}</StatusBadge>
            </Table.Cell>
            <Table.Cell>
              <Text size="small">{version.uploadedBy.name}</Text>
              <Text size="xsmall" className="text-ui-fg-muted">{formatAdminDate(version.uploadedAt)}</Text>
            </Table.Cell>
            <Table.Cell>
              {version.reviewedBy ? (
                <>
                  <Text size="small">{version.reviewedBy.name}</Text>
                  <Text size="xsmall" className="text-ui-fg-muted">
                    {version.reviewedAt ? formatAdminDate(version.reviewedAt) : ""}
                  </Text>
                </>
              ) : (
                "—"
              )}
            </Table.Cell>
            <Table.Cell className="max-w-60 whitespace-normal">
              {version.reviewNote === "replaced" ? "Bị thay bởi bản upload mới hơn" : version.reviewNote ?? "—"}
            </Table.Cell>
            <Table.Cell>
              <div className="flex justify-end gap-1">
                {version.hasSourceFile ? (
                  <Button
                    variant="transparent"
                    size="small"
                    onClick={() =>
                      downloadPricingVersionFile(version).catch((error) =>
                        toast.error(error instanceof Error ? error.message : "Tải file thất bại"),
                      )
                    }
                  >
                    <FileDown className="h-4 w-4" />
                    File gốc
                  </Button>
                ) : null}
                {version.status === "superseded" || version.status === "rejected" ? (
                  <Button
                    variant="transparent"
                    size="small"
                    onClick={() => restore(version)}
                    isLoading={restoring === version.id}
                  >
                    <RotateCcw className="h-4 w-4" />
                    Khôi phục
                  </Button>
                ) : null}
              </div>
            </Table.Cell>
          </Table.Row>
        ))}
      </Table.Body>
    </Table>
  );
}

function KindPanel({ kind, superAdmin }: { kind: PricingConfigKind; superAdmin: boolean }) {
  const [filter, setFilter] = useState<PricingConfigHistoryFilter>("superseded");
  const [history, setHistory] = useState<PricingConfigHistoryPage | null>(null);
  const [loadError, setLoadError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const latestRequest = useRef(0);
  const [uploading, setUploading] = useState(false);
  const [uploadErrors, setUploadErrors] = useState<ConfigValidationError[] | null>(null);
  const [lastResult, setLastResult] = useState<{ version: PricingConfigVersion; diff: PricingConfigDiff } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  // Reloads the first history page; responses of superseded requests (filter switched meanwhile) are dropped.
  const reload = useCallback(() => {
    const request = ++latestRequest.current;
    fetchPricingConfigHistory(kind, { status: filter })
      .then((page) => {
        if (request !== latestRequest.current) return;
        setHistory(page);
        setLoadError("");
      })
      .catch((error) => {
        if (request === latestRequest.current) setLoadError(error instanceof Error ? error.message : "Không tải được lịch sử");
      });
  }, [kind, filter]);

  useEffect(reload, [reload]);

  async function loadMore() {
    if (!history?.nextCursor) return;
    const request = ++latestRequest.current;
    setLoadingMore(true);
    try {
      const page = await fetchPricingConfigHistory(kind, { status: filter, before: history.nextCursor });
      if (request !== latestRequest.current) return;
      setHistory({ ...page, versions: [...history.versions, ...page.versions] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Không tải được lịch sử");
    } finally {
      setLoadingMore(false);
    }
  }

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setUploading(true);
    setUploadErrors(null);
    setLastResult(null);
    try {
      const result = await uploadPricingConfig(kind, file);
      setLastResult(result);
      toast.success(result.version.status === "active" ? "Đã áp dụng phiên bản mới" : "Đã gửi phiên bản chờ super-admin duyệt");
      reload();
    } catch (error) {
      if (error instanceof PricingConfigValidationError) setUploadErrors(error.errors);
      else toast.error(error instanceof Error ? error.message : "Upload thất bại");
    } finally {
      setUploading(false);
    }
  }

  const pending = history?.pending ?? null;
  const active = history?.active ?? null;
  const pinned = [pending, active].filter((version): version is PricingConfigVersion => version !== null);

  return (
    <div className="flex flex-col gap-y-4">
      <Container>
        <div className="flex flex-col gap-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-y-1">
              <Heading level="h3">{KIND_LABELS[kind]}</Heading>
              <Text size="small" className="text-ui-fg-subtle">
                {active
                  ? `Đang áp dụng phiên bản #${active.id} (${formatAdminDate(active.reviewedAt ?? active.uploadedAt)}).`
                  : "Chưa có phiên bản nào được áp dụng — checkout sẽ yêu cầu khách liên hệ."}{" "}
                Tải template (chứa dữ liệu đang áp dụng), sửa trong Excel rồi upload lại.
                {superAdmin ? " Upload của super-admin được áp dụng ngay." : " Upload sẽ chờ super-admin duyệt."}
              </Text>
            </div>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="small"
                onClick={() =>
                  downloadPricingTemplate(kind).catch((error) =>
                    toast.error(error instanceof Error ? error.message : "Không tải được template"),
                  )
                }
              >
                <Download className="h-4 w-4" />
                Tải template
              </Button>
              <Button size="small" onClick={() => fileInput.current?.click()} isLoading={uploading}>
                <Upload className="h-4 w-4" />
                Upload file
              </Button>
              <input
                ref={fileInput}
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="hidden"
                onChange={handleFile}
              />
            </div>
          </div>
          {uploadErrors ? <ErrorTable errors={uploadErrors} /> : null}
          {lastResult && lastResult.version.status === "active" ? (
            <div className="flex flex-col gap-y-2 rounded-lg border border-ui-border-base p-3">
              <Text size="small" weight="plus">Thay đổi vừa áp dụng (phiên bản #{lastResult.version.id})</Text>
              <DiffView diff={lastResult.diff} />
            </div>
          ) : null}
          {pending ? <PendingCard key={pending.id} version={pending} canReview={superAdmin} onReviewed={reload} /> : null}
        </div>
      </Container>

      <Container>
        <div className="flex flex-col gap-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Heading level="h3">
              <History className="-ml-1 mr-1 inline h-4 w-4 text-ui-fg-muted" />
              Lịch sử phiên bản
            </Heading>
            <div className="w-40">
              <Select size="small" value={filter} onValueChange={(value) => setFilter(value as PricingConfigHistoryFilter)}>
                <Select.Trigger aria-label="Lọc lịch sử theo trạng thái">
                  <Select.Value />
                </Select.Trigger>
                <Select.Content>
                  {HISTORY_FILTERS.map((option) => (
                    <Select.Item key={option.value} value={option.value}>
                      {option.label}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select>
            </div>
          </div>
          {loadError ? (
            <Text size="small" className="text-ui-fg-error">{loadError}</Text>
          ) : history ? (
            <>
              <HistoryTable
                versions={[...pinned, ...history.versions]}
                emptyText={pinned.length === 0 && filter !== "rejected" ? "Chưa có phiên bản nào. Hãy upload file đầu tiên." : HISTORY_EMPTY[filter]}
                superAdmin={superAdmin}
                onRestored={(diff, version) => {
                  if (version.status === "active") setLastResult({ diff, version });
                  reload();
                }}
              />
              {pinned.length > 0 && history.versions.length === 0 ? (
                <Text size="small" className="text-ui-fg-muted">{HISTORY_EMPTY[filter]}</Text>
              ) : null}
              {history.nextCursor ? (
                <div className="flex justify-center">
                  <Button variant="secondary" size="small" onClick={loadMore} isLoading={loadingMore}>
                    Xem thêm
                  </Button>
                </div>
              ) : null}
            </>
          ) : (
            <Text size="small" className="text-ui-fg-muted">Đang tải…</Text>
          )}
        </div>
      </Container>
    </div>
  );
}

export function PricingConfigPage() {
  const auth = useAuth();
  const superAdmin = isSuperAdmin(auth.user?.role);

  return (
    <div className="flex flex-col gap-y-6">
      <Container>
        <div className="flex flex-col gap-y-1">
          <Text size="small" className="uppercase tracking-wider text-ui-fg-muted">Settings</Text>
          <Heading level="h2">Bảng giá & phân vùng</Heading>
          <Text size="base" className="text-ui-fg-subtle">
            Giá bán ở checkout = giá tham chiếu × hệ số (nhóm số lượng, thời gian sản xuất, vùng của xã giao hàng) × hệ số
            mùa vụ, làm tròn đến 1.000 ₫, cộng VAT.
          </Text>
        </div>
      </Container>
      <Tabs defaultValue="pricing_table">
        <Tabs.List>
          <Tabs.Trigger value="pricing_table">{KIND_LABELS.pricing_table}</Tabs.Trigger>
          <Tabs.Trigger value="ward_zoning">{KIND_LABELS.ward_zoning}</Tabs.Trigger>
        </Tabs.List>
        <Tabs.Content value="pricing_table" className="mt-4">
          <KindPanel kind="pricing_table" superAdmin={superAdmin} />
        </Tabs.Content>
        <Tabs.Content value="ward_zoning" className="mt-4">
          <KindPanel kind="ward_zoning" superAdmin={superAdmin} />
        </Tabs.Content>
      </Tabs>
    </div>
  );
}
