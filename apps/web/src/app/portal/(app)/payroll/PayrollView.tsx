"use client";

import { useState, useTransition } from "react";
import {
  CheckCheck,
  Lock,
  LockOpen,
  Plus,
  Printer,
  Trash2,
} from "lucide-react";
import {
  ADJUSTMENT_LABEL,
  PAY_TYPE_LABEL,
  type AdjustmentKind,
} from "@pos/shared-types";
import {
  Alert,
  Badge,
  Button,
  Card,
  Field,
  FormGrid,
  formatVnd,
  IconButton,
  Input,
  Modal,
  MoneyInput,
  Segmented,
  Stack,
  TableWrap,
  useFieldErrors,
  useToast,
} from "@pos/ui";
import {
  addAdjustment,
  closePayroll,
  deleteAdjustment,
  reopenPayslip,
  setPayslipPaid,
} from "../../actions";
import { hm, monthLabel, viNum, type PayrollRow } from "../_payroll/types";

const vnd = (n: number) => `${formatVnd(n)}đ`;
const units = viNum;

/** Bảng lương tháng: tính trực tiếp từ công + mức lương, chốt thành phiếu lương, đánh dấu đã trả, in phiếu. */
export function PayrollView({
  month,
  rows,
  shopName,
}: {
  month: string;
  rows: PayrollRow[];
  shopName: string;
}) {
  const toast = useToast();
  const [adjFor, setAdjFor] = useState<PayrollRow | null>(null);
  const [pending, start] = useTransition();
  const open = rows.filter((r) => !r.payslip);
  const total = rows.reduce((s, r) => s + r.pay.total, 0);
  const unpaid = rows
    .filter((r) => r.payslip?.status === "closed")
    .reduce((s, r) => s + r.pay.total, 0);

  const run = (
    fn: () => Promise<{ ok: boolean; error?: string }>,
    ok: string,
  ) =>
    start(async () => {
      const r = await fn();
      if (r.ok) toast.success(ok);
      else toast.error("Không thực hiện được", (r as { error: string }).error);
    });

  return (
    <Stack gap={20}>
      <div className="payroll-stats">
        <div>
          <span>Tổng quỹ lương</span>
          <b>{vnd(total)}</b>
        </div>
        <div>
          <span>Chưa chốt</span>
          <b>{open.length} người</b>
        </div>
        <div>
          <span>Đã chốt, chưa trả</span>
          <b>{vnd(unpaid)}</b>
        </div>
      </div>

      <Card
        title={`Bảng lương · ${monthLabel(month)}`}
        description="Số liệu tính trực tiếp từ chấm công cho tới khi chốt — chốt xong sửa công / mức lương không làm đổi phiếu"
        actions={
          open.length > 0 && (
            <Button
              size="sm"
              variant="primary"
              icon={Lock}
              loading={pending}
              onClick={() =>
                confirm(
                  `Chốt lương ${monthLabel(month).toLowerCase()} cho ${open.length} nhân viên?`,
                ) &&
                run(
                  () => closePayroll(month),
                  `Đã chốt lương ${open.length} nhân viên`,
                )
              }
            >
              Chốt lương ({open.length})
            </Button>
          )
        }
      >
        {rows.some((r) => r.openShifts > 0 && !r.payslip) && (
          <Alert tone="warning" className="mb">
            Có ca chưa ra ca (
            {rows
              .filter((r) => r.openShifts > 0)
              .map((r) => r.name)
              .join(", ")}
            ) — ca này chưa tính lương; sửa giờ ra ca ở trang Chấm công trước
            khi chốt.
          </Alert>
        )}
        {rows.length === 0 ? (
          <p className="muted" style={{ fontSize: 13.5 }}>
            Chưa có nhân viên — thêm ở mục Nhân viên.
          </p>
        ) : (
          <TableWrap>
            <table className="ui-table payroll-table">
              <thead>
                <tr>
                  <th>Nhân viên</th>
                  <th className="num">Công / giờ</th>
                  <th className="num">Lương công</th>
                  <th className="num">Phụ cấp</th>
                  <th className="num">Thưởng</th>
                  <th className="num">Phạt</th>
                  <th className="num">Ứng</th>
                  <th className="num">Thực lĩnh</th>
                  <th>Trạng thái</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const p = r.pay;
                  const slip = r.payslip;
                  return (
                    <tr key={r.employeeId}>
                      <td>
                        <b>{r.name}</b>
                        <div className="cell-sub">
                          {PAY_TYPE_LABEL[r.payType]}
                        </div>
                      </td>
                      <td className="num">
                        {r.payType === "hourly"
                          ? `${units(p.hours)} giờ`
                          : `${units(p.workUnits)} công`}
                        <div className="cell-sub">{p.daysWorked} ngày</div>
                        {!!p.otHours && <div className="cell-sub">+{units(p.otHours)} giờ tăng ca</div>}
                      </td>
                      <td className="num">
                        {vnd(p.basePay + (p.otPay ?? 0))}
                        {!!p.otPay && <div className="cell-sub">Tăng ca {vnd(p.otPay)}</div>}
                      </td>
                      <td className="num">
                        {p.allowance ? vnd(p.allowance) : "—"}
                      </td>
                      <td className="num">{p.bonus ? vnd(p.bonus) : "—"}</td>
                      <td className="num">
                        {p.deduction ? `−${vnd(p.deduction)}` : "—"}
                      </td>
                      <td className="num">
                        {p.advance ? `−${vnd(p.advance)}` : "—"}
                      </td>
                      <td className="num">
                        <b className={p.total < 0 ? "text-danger" : undefined}>
                          {vnd(p.total)}
                        </b>
                      </td>
                      <td>
                        {!slip ? (
                          <Badge tone="neutral">Chưa chốt</Badge>
                        ) : slip.status === "paid" ? (
                          <Badge tone="success">Đã trả</Badge>
                        ) : (
                          <Badge tone="primary">Đã chốt</Badge>
                        )}
                      </td>
                      <td>
                        <div className="payroll-actions">
                          {!slip && (
                            <IconButton
                              icon={Plus}
                              label="Thưởng / phạt / ứng lương"
                              size="sm"
                              variant="ghost"
                              onClick={() => setAdjFor(r)}
                            />
                          )}
                          {!slip && (
                            <IconButton
                              icon={Lock}
                              label="Chốt lương người này"
                              size="sm"
                              variant="ghost"
                              disabled={pending}
                              onClick={() =>
                                run(
                                  () => closePayroll(month, [r.employeeId]),
                                  `Đã chốt lương ${r.name}`,
                                )
                              }
                            />
                          )}
                          {slip?.status === "closed" && (
                            <>
                              <IconButton
                                icon={LockOpen}
                                label="Mở lại để sửa"
                                size="sm"
                                variant="ghost"
                                disabled={pending}
                                onClick={() =>
                                  run(
                                    () => reopenPayslip(month, r.employeeId),
                                    "Đã mở lại phiếu lương",
                                  )
                                }
                              />
                              <IconButton
                                icon={CheckCheck}
                                label="Đánh dấu đã trả"
                                size="sm"
                                variant="ghost"
                                disabled={pending}
                                onClick={() =>
                                  run(
                                    () => setPayslipPaid(slip.id, true),
                                    `Đã trả lương ${r.name}`,
                                  )
                                }
                              />
                            </>
                          )}
                          {slip?.status === "paid" && (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={pending}
                              onClick={() =>
                                run(
                                  () => setPayslipPaid(slip.id, false),
                                  "Đã bỏ đánh dấu đã trả",
                                )
                              }
                            >
                              Bỏ đã trả
                            </Button>
                          )}
                          <IconButton
                            icon={Printer}
                            label="In phiếu lương"
                            size="sm"
                            variant="ghost"
                            onClick={() => printPayslip(r, month, shopName)}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Card>

      {rows.some((r) => r.adjustments.length) && (
        <Card title="Thưởng / phạt / ứng lương trong tháng">
          <ul className="invoice-mini">
            {rows.flatMap((r) =>
              r.adjustments.map((a) => (
                <li key={a.id}>
                  <span>
                    <b>{r.name}</b> · {ADJUSTMENT_LABEL[a.kind]}
                    {a.note && <span className="muted"> — {a.note}</span>}
                  </span>
                  <span
                    className={
                      a.kind === "bonus" ? "text-success" : "text-danger"
                    }
                  >
                    {a.kind === "bonus" ? "+" : "−"}
                    {vnd(a.amount)}
                  </span>
                  {!r.payslip && (
                    <IconButton
                      icon={Trash2}
                      label="Xoá"
                      size="sm"
                      variant="ghost"
                      disabled={pending}
                      onClick={() =>
                        run(() => deleteAdjustment(a.id), "Đã xoá")
                      }
                    />
                  )}
                </li>
              )),
            )}
          </ul>
        </Card>
      )}
      {adjFor && (
        <AdjustmentModal
          month={month}
          row={adjFor}
          onClose={() => setAdjFor(null)}
        />
      )}
    </Stack>
  );
}

function AdjustmentModal({
  month,
  row,
  onClose,
}: {
  month: string;
  row: PayrollRow;
  onClose: () => void;
}) {
  const toast = useToast();
  const [kind, setKind] = useState<AdjustmentKind>("bonus");
  const [amount, setAmount] = useState(0);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const fe = useFieldErrors<"amount" | "note">();
  const [pending, start] = useTransition();

  const submit = () =>
    start(async () => {
      setError(null);
      if (!fe.check({ amount: amount <= 0 && "Nhập số tiền" })) return;
      const r = await addAdjustment({
        employeeId: row.employeeId,
        month,
        kind,
        amount,
        note: note.trim() || null,
      });
      if (!r.ok) {
        fe.setErrors(r.fields ?? {});
        return setError(r.error);
      }
      toast.success(
        `Đã thêm ${ADJUSTMENT_LABEL[kind].toLowerCase()}`,
        `${row.name} · ${vnd(amount)}`,
      );
      onClose();
    });

  return (
    <Modal
      title="Thưởng / phạt / ứng lương"
      subtitle={`${row.name} · ${monthLabel(month)}`}
      size="sm"
      onClose={onClose}
      onSubmit={submit}
      footer={
        <Button
          type="submit"
          variant="primary"
          block
          loading={pending}
        >
          Lưu
        </Button>
      }
    >
      <Stack gap={14}>
        {error && <Alert>{error}</Alert>}
        <Segmented
          value={kind}
          onChange={setKind}
          items={(Object.keys(ADJUSTMENT_LABEL) as AdjustmentKind[]).map(
            (k) => ({ id: k, label: ADJUSTMENT_LABEL[k] }),
          )}
        />
        <FormGrid cols={1}>
          <Field label="Số tiền" required error={fe.errors.amount}>
            <MoneyInput
              autoFocus
              value={amount}
              onChange={(v) => {
                setAmount(v);
                fe.clear("amount");
              }}
            />
          </Field>
          <Field label="Ghi chú" error={fe.errors.note}>
            <Input
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                fe.clear("note");
              }}
              placeholder={
                kind === "advance"
                  ? "Ứng ngày…"
                  : kind === "bonus"
                    ? "Thưởng doanh số…"
                    : "Đi trễ, làm hỏng…"
              }
            />
          </Field>
        </FormGrid>
      </Stack>
    </Modal>
  );
}

/** Phiếu lương A5 in từ trình duyệt. */
function printPayslip(r: PayrollRow, month: string, shopName: string) {
  const p = r.pay;
  const e = (s: string) =>
    s.replace(
      /[&<>"]/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!,
    );
  const line = (label: string, value: string, strong = false) =>
    `<tr${strong ? ' class="sum"' : ""}><td>${label}</td><td>${value}</td></tr>`;
  const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Phiếu lương ${e(r.name)} ${month}</title><style>
    @page { size: A5; margin: 12mm; } body { font-family: Arial, sans-serif; color: #111; font-size: 13px; }
    h1 { font-size: 18px; margin: 0 0 2px; text-align: center; } .sub { text-align: center; color: #555; margin-bottom: 14px; }
    table { width: 100%; border-collapse: collapse; } td { padding: 6px 0; border-bottom: 1px dashed #ccc; } td:last-child { text-align: right; }
    .sum td { font-size: 16px; font-weight: 700; border-bottom: 0; border-top: 2px solid #111; padding-top: 10px; }
    .sign { display: flex; justify-content: space-between; margin-top: 28px; text-align: center; } .sign div { width: 45%; } .sign i { color: #777; font-size: 12px; }
  </style></head><body>
    <h1>PHIẾU LƯƠNG ${monthLabel(month).toUpperCase()}</h1>
    <div class="sub">${e(shopName)}</div>
    <table>
      ${line("Nhân viên", `<b>${e(r.name)}</b>${r.position ? ` · ${e(r.position)}` : ""}`)}
      ${line("Cách tính", PAY_TYPE_LABEL[r.payType])}
      ${line("Số ngày làm / công", `${p.daysWorked} ngày · ${units(p.workUnits)} công`)}
      ${line("Tổng giờ làm", hm(Math.round(p.hours * 60)))}
      ${line("Lương theo công / giờ", vnd(p.basePay))}
      ${p.otPay ? line(`Tăng ca (${units(p.otHours ?? 0)} giờ)`, vnd(p.otPay)) : ""}
      ${line("Phụ cấp", vnd(p.allowance))}
      ${line("Thưởng", vnd(p.bonus))}
      ${line("Phạt / khấu trừ", `−${vnd(p.deduction)}`)}
      ${line("Đã ứng", `−${vnd(p.advance)}`)}
      ${line("THỰC LĨNH", vnd(p.total), true)}
    </table>
    <div class="sign"><div><b>Người nhận</b><br><i>(ký, ghi rõ họ tên)</i></div><div><b>Chủ cửa hàng</b><br><i>(ký, ghi rõ họ tên)</i></div></div>
    <script>window.onload = () => { window.print(); }</script>
  </body></html>`;
  const w = window.open("", "_blank", "width=720,height=900");
  if (!w) return;
  w.document.write(html);
  w.document.close();
}
