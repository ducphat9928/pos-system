import assert from 'node:assert/strict';
import { test } from 'node:test';
import { networkKey } from './network.js';

test('networkKey: IPv4 giữ nguyên, IPv4 dạng ::ffff: bỏ tiền tố, IPv6 theo dải /64, rác → null', () => {
  assert.equal(networkKey('113.161.10.25'), '113.161.10.25');
  assert.equal(networkKey('::ffff:127.0.0.1'), '127.0.0.1');
  assert.equal(networkKey('2001:ee0:4f12:9a10:1c2d:3e4f:5a6b:7c8d'), '2001:ee0:4f12:9a10::/64');
  assert.equal(networkKey('2001:0ee0:4f12:9a10::1'), '2001:ee0:4f12:9a10::/64', 'cùng modem, địa chỉ máy khác → cùng dải');
  assert.equal(networkKey('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(networkKey('::1'), '0:0:0:0::/64');
  assert.equal(networkKey('1.2.3'), null);
  assert.equal(networkKey(''), null);
  assert.equal(networkKey(undefined), null);
});
