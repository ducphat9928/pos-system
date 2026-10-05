/**
 * Sổ thu chi: phiếu thu ngân lập chờ chủ shop duyệt. Chạy: pnpm --filter @pos/desktop test
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { closeDatabase, getDb, openDatabase } from '../db/database';
import { cashbookSummary, createCashEntry, listCashEntries, removeCashEntry, reviewCashEntry } from './cashbook';
import { ensureDefaultStaff } from './staff';

const dir = mkdtempSync(join(tmpdir(), 'pos-cashbook-test-'));
after(() => {
  closeDatabase();
  rmSync(dir, { recursive: true, force: true });
});

/** Người đăng nhập máy (license/index.ts đọc settings.pos_user); null = máy kích hoạt bằng mã. */
function signIn(role: 'owner' | 'cashier' | null): void {
  getDb().prepare("DELETE FROM settings WHERE key = 'pos_user'").run();
  if (role) {
    const user = { id: role, name: role === 'owner' ? 'Chị Hà (chủ)' : 'Lan', email: `${role}@shop.vn`, role, mustChangePassword: false };
    getDb().prepare("INSERT INTO settings (key, value) VALUES ('pos_user', ?)").run(JSON.stringify(user));
  }
}

describe('Phiếu thu chi chờ duyệt', () => {
  before(() => {
    openDatabase(join(dir, 'pos.sqlite'));
    ensureDefaultStaff();
  });

  test('chủ shop / máy kích hoạt bằng mã lập phiếu → đã duyệt, tính vào sổ ngay', () => {
    signIn(null);
    const a = createCashEntry({ type: 'expense', amount: 500_000, category: 'Tiền điện', method: 'cash' });
    assert.deepEqual([a.status, a.requestedBy], ['approved', null]);
    signIn('owner');
    const b = createCashEntry({ type: 'income', amount: 200_000, category: 'Thu sửa chữa', method: 'bank' });
    assert.deepEqual([b.status, b.requestedBy], ['approved', 'Chị Hà (chủ)']);
    const s = cashbookSummary();
    assert.deepEqual([s.expense, s.otherIncome, s.pending], [500_000, 200_000, 0]);
  });

  test('thu ngân lập phiếu → chờ duyệt, không tính vào sổ; không tự duyệt, không xoá phiếu đã duyệt', () => {
    signIn('cashier');
    const p = createCashEntry({ type: 'expense', amount: 80_000, category: 'Mua đá', method: 'cash' });
    assert.deepEqual([p.status, p.requestedBy], ['pending', 'Lan']);
    const s = cashbookSummary();
    assert.deepEqual([s.expense, s.cashNet, s.pending], [500_000, -500_000, 1], 'phiếu chờ không trừ vào két');
    assert.throws(() => reviewCashEntry(p.id, true), /Chỉ chủ cửa hàng/);
    const approved = listCashEntries({ status: 'approved' })[0]!;
    assert.throws(() => removeCashEntry(approved.id), /đã được duyệt/);
    assert.deepEqual(listCashEntries({ status: 'pending' }).map((e) => e.id), [p.id]);
  });

  test('chủ shop duyệt → tính vào sổ, đánh dấu cần đồng bộ; từ chối phải có lý do, không tính', () => {
    signIn('cashier');
    const q = createCashEntry({ type: 'income', amount: 30_000, category: 'Thu khác', method: 'cash' });
    const [p] = listCashEntries({ status: 'pending', type: 'expense' });
    signIn('owner');
    const ok = reviewCashEntry(p!.id, true);
    assert.deepEqual([ok.status, ok.reviewedBy, ok.version], ['approved', 'Chị Hà (chủ)', 2]);
    assert.equal((getDb().prepare('SELECT dirty FROM cash_entries WHERE id = ?').get(p!.id) as { dirty: number }).dirty, 1);
    assert.throws(() => reviewCashEntry(p!.id, false, 'x'), /không còn chờ duyệt/);

    assert.throws(() => reviewCashEntry(q.id, false, '  '), /lý do/);
    const no = reviewCashEntry(q.id, false, 'Không có chứng từ');
    assert.deepEqual([no.status, no.reviewNote], ['rejected', 'Không có chứng từ']);
    const s = cashbookSummary();
    assert.deepEqual([s.expense, s.otherIncome, s.pending], [580_000, 200_000, 0]);

    // Thu ngân xoá được phiếu bị từ chối của mình
    signIn('cashier');
    removeCashEntry(q.id);
    assert.equal(listCashEntries({ status: 'rejected' }).length, 0);
  });
});
