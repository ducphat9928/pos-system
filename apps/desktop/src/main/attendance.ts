/**
 * Chấm công bằng PIN trên máy bán hàng (gói có tính năng payroll) — dữ liệu nằm trên máy chủ
 * (backend modules/payroll.ts), cần có mạng. Chủ shop xem / sửa công, tính lương ở Cổng chủ cửa hàng.
 */
import { hostname } from 'node:os';
import type { AttendanceEmployee, MyAttendance, PunchResult } from '@shared/ipc';
import { posRequest, requireFeature } from './license';

const NO_FEATURE = 'Gói hiện tại chưa có chấm công & tính lương';
const OFFLINE = 'Không kết nối được máy chủ — chấm công cần có mạng';

export function listAttendanceEmployees(): Promise<AttendanceEmployee[]> {
  requireFeature('payroll', NO_FEATURE);
  return posRequest<AttendanceEmployee[]>('GET', '/pos/attendance/employees', undefined, OFFLINE);
}

/** Vào ca nếu chưa vào (trễ quá mức cho phép → cần lý do), ra ca nếu đang trong ca. */
export function punch(employeeId: string, pin: string, lateReason?: string): Promise<PunchResult> {
  requireFeature('payroll', NO_FEATURE);
  if (!/^\d{4,6}$/.test(pin)) throw new Error('PIN gồm 4–6 chữ số');
  const reason = lateReason?.trim().slice(0, 300) || undefined;
  return posRequest<PunchResult>('POST', '/pos/attendance/punch', { employeeId, pin, deviceName: hostname().slice(0, 60), lateReason: reason }, OFFLINE);
}

/** Nhân viên xem công gần đây + kết quả duyệt đi trễ. */
export function myAttendance(employeeId: string, pin: string): Promise<MyAttendance> {
  requireFeature('payroll', NO_FEATURE);
  if (!/^\d{4,6}$/.test(pin)) throw new Error('PIN gồm 4–6 chữ số');
  return posRequest<MyAttendance>('POST', '/pos/attendance/mine', { employeeId, pin }, OFFLINE);
}
