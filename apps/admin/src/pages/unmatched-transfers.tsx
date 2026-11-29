import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { Button, Container, FocusModal, Heading, IconButton, Input, Label, Table, Text, toast } from "@medusajs/ui";
import { RefreshCw } from "lucide-react";

import {
  assignPaymentTransaction,
  fetchAdminOrderDetail,
  fetchUnmatchedPaymentTransactions,
  formatAdminCurrency,
  formatAdminDate,
  type AdminOrderDetail,
  type AdminUnmatchedTransaction,
} from "../lib/orders-client";

const CURRENCY = "VND";

/** Looks up the target order so the operator can compare amounts before crediting the transfer. */
function AssignTransferModal({
  transaction,
  onClose,
  onAssigned,
}: {
  transaction: AdminUnmatchedTransaction;
  onClose: () => void;
  onAssigned: (orderNumber: string) => void;
}) {
  const [orderNumber, setOrderNumber] = useState("");
  const [order, setOrder] = useState<AdminOrderDetail | null>(null);
  const [lookupError, setLookupError] = useState("");
  const [looking, setLooking] = useState(false);
  const [assigning, setAssigning] = useState(false);

  async function lookUpOrder() {
    const trimmed = orderNumber.trim();
    if (!trimmed) return;
    setLooking(true);
    setLookupError("");
    setOrder(null);
    try {
      const found = await fetchAdminOrderDetail(trimmed);
      if (found) setOrder(found);
      else setLookupError(`Order #${trimmed} was not found.`);
    } catch (error) {
      setLookupError(error instanceof Error ? error.message : "Failed to load the order");
    } finally {
      setLooking(false);
    }
  }

  async function assign() {
    if (!order) return;
    setAssigning(true);
    try {
      const result = await assignPaymentTransaction(transaction.id, order.orderNumber);
      toast.success(
        result.paymentStatus === "paid"
          ? `Order #${result.orderNumber} is now paid`
          : `Credited to order #${result.orderNumber}`,
      );
      onAssigned(result.orderNumber);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to assign the transfer");
    } finally {
      setAssigning(false);
    }
  }

  const paidAfter = order ? order.payment.paidAmount + transaction.amount : 0;

  return (
    <FocusModal open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <FocusModal.Content>
        <FocusModal.Header>
          <FocusModal.Title asChild>
            <Heading level="h2">Assign transfer to an order</Heading>
          </FocusModal.Title>
        </FocusModal.Header>
        <FocusModal.Body className="flex flex-col gap-6 px-6 py-6">
          <div className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 rounded-lg border border-ui-border-base p-4">
            <Text size="small" className="text-ui-fg-subtle">Amount</Text>
            <Text size="small" className="font-medium">{formatAdminCurrency(transaction.amount, CURRENCY)}</Text>
            <Text size="small" className="text-ui-fg-subtle">Transfer note</Text>
            <Text size="small" className="break-words">{transaction.description ?? "—"}</Text>
            <Text size="small" className="text-ui-fg-subtle">Received</Text>
            <Text size="small">{formatAdminDate(transaction.transTime ?? transaction.createdAt)}</Text>
            <Text size="small" className="text-ui-fg-subtle">JETPAY trans ID</Text>
            <Text size="small" className="break-all">{transaction.transId}</Text>
          </div>

          <form
            className="flex items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void lookUpOrder();
            }}
          >
            <div className="flex flex-1 flex-col gap-2">
              <Label htmlFor="assign-order-number">Order number</Label>
              <Input
                id="assign-order-number"
                value={orderNumber}
                onChange={(event) => {
                  setOrderNumber(event.target.value);
                  setOrder(null);
                }}
                placeholder="e.g. 1001"
                autoComplete="off"
              />
            </div>
            <Button type="submit" variant="secondary" isLoading={looking} disabled={!orderNumber.trim()}>
              Look up
            </Button>
          </form>
          {lookupError ? <Text size="small" className="text-ui-fg-error">{lookupError}</Text> : null}

          {order ? (
            <div className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 rounded-lg border border-ui-border-base p-4">
              <Text size="small" className="text-ui-fg-subtle">Customer</Text>
              <Text size="small">{order.customer.name} · {order.customer.phone}</Text>
              <Text size="small" className="text-ui-fg-subtle">Order total</Text>
              <Text size="small">{formatAdminCurrency(order.totals.totalAmount, order.totals.currencyCode)}</Text>
              <Text size="small" className="text-ui-fg-subtle">Already paid</Text>
              <Text size="small">{formatAdminCurrency(order.payment.paidAmount, order.totals.currencyCode)}</Text>
              <Text size="small" className="text-ui-fg-subtle">Paid after assigning</Text>
              <Text size="small" className="font-medium">
                {formatAdminCurrency(paidAfter, order.totals.currencyCode)}
                {paidAfter > order.totals.totalAmount ? " (overpaid — refund in MISA)" : ""}
              </Text>
            </div>
          ) : null}
          <Text size="xsmall" className="text-ui-fg-muted">
            Assigning cannot be undone from trophy. The amount is added to the order and pushed to MISA.
          </Text>
        </FocusModal.Body>
        <FocusModal.Footer>
          <FocusModal.Close asChild>
            <Button variant="secondary" disabled={assigning}>Cancel</Button>
          </FocusModal.Close>
          <Button isLoading={assigning} disabled={!order || assigning} onClick={() => void assign()}>
            Assign {formatAdminCurrency(transaction.amount, CURRENCY)}
            {order ? ` to #${order.orderNumber}` : ""}
          </Button>
        </FocusModal.Footer>
      </FocusModal.Content>
    </FocusModal>
  );
}

export function UnmatchedTransfersPage() {
  const [transactions, setTransactions] = useState<AdminUnmatchedTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [assigning, setAssigning] = useState<AdminUnmatchedTransaction | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setTransactions(await fetchUnmatchedPaymentTransactions());
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Failed to load unmatched transfers");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Container className="overflow-hidden p-0">
      <div className="flex items-center justify-between border-b border-ui-border-base px-6 py-4">
        <div className="flex flex-col gap-1">
          <Heading level="h2">Unmatched transfers</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Bank transfers BankHub could not link to an order, usually because the transfer note was wrong.
          </Text>
        </div>
        <IconButton
          variant="transparent"
          size="small"
          onClick={() => void load()}
          disabled={loading}
          aria-label="Refresh unmatched transfers"
        >
          <RefreshCw className={loading ? "h-4 w-4 animate-spin text-ui-fg-muted" : "h-4 w-4 text-ui-fg-muted"} />
        </IconButton>
      </div>

      {loading && transactions.length === 0 ? (
        <Text size="small" className="px-6 py-8 text-center text-ui-fg-muted">Loading transfers…</Text>
      ) : error ? (
        <Text size="small" className="px-6 py-8 text-center text-ui-fg-error">{error}</Text>
      ) : transactions.length === 0 ? (
        <Text size="small" className="px-6 py-8 text-center text-ui-fg-muted">
          Every received transfer is linked to an order.
        </Text>
      ) : (
        <div className="overflow-x-auto">
          <Table className="min-w-[720px]">
            <Table.Header>
              <Table.Row>
                <Table.HeaderCell>Received</Table.HeaderCell>
                <Table.HeaderCell>Transfer note</Table.HeaderCell>
                <Table.HeaderCell>Reference</Table.HeaderCell>
                <Table.HeaderCell className="text-right">Amount</Table.HeaderCell>
                <Table.HeaderCell />
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {transactions.map((transaction) => (
                <Table.Row key={transaction.id}>
                  <Table.Cell>{formatAdminDate(transaction.transTime ?? transaction.createdAt)}</Table.Cell>
                  <Table.Cell className="max-w-[280px] truncate" title={transaction.description ?? undefined}>
                    {transaction.description ?? "—"}
                  </Table.Cell>
                  <Table.Cell className="text-ui-fg-subtle">{transaction.orderRef ?? "—"}</Table.Cell>
                  <Table.Cell className="text-right">{formatAdminCurrency(transaction.amount, CURRENCY)}</Table.Cell>
                  <Table.Cell className="text-right">
                    <Button size="small" variant="secondary" onClick={() => setAssigning(transaction)}>
                      Assign to order
                    </Button>
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
        </div>
      )}

      {assigning ? (
        <AssignTransferModal
          transaction={assigning}
          onClose={() => setAssigning(null)}
          onAssigned={() => {
            setAssigning(null);
            void load();
          }}
        />
      ) : null}
      <div className="border-t border-ui-border-base px-6 py-3">
        <Text size="xsmall" className="text-ui-fg-muted">
          After assigning, open the order from <Link to="/orders" className="text-ui-fg-interactive">Orders</Link> to check the MISA payment push.
        </Text>
      </div>
    </Container>
  );
}
