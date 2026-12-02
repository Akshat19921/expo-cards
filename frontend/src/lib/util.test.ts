import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, buildVcf, emptyFields, fillEmpty, fillTemplate, firstNameOf, toE164, waLink } from './util.ts';

test('template filling matches backend rules', () => {
  const tpl = 'Hi {first_name}, this is {my_name} from {brand}. Great meeting you at {expo}. {website}';
  assert.equal(fillTemplate(tpl, { first_name: 'Rahul', my_name: 'Akshat', brand: 'The Gourmet Stories', expo: 'Aahar Delhi', website: 'thegourmetstories.com' }),
    'Hi Rahul, this is Akshat from The Gourmet Stories. Great meeting you at Aahar Delhi. thegourmetstories.com');
  assert.equal(fillTemplate(tpl, { my_name: 'A', brand: 'B', expo: 'X' }), 'Hi, this is A from B. Great meeting you at X.');
});

test('phones and wa.me links', () => {
  assert.equal(toE164('98765 43210'), '+919876543210');
  assert.equal(toE164('09876543210'), '+919876543210');
  assert.equal(toE164('+971 50 123 4567'), '+971501234567');
  assert.equal(waLink('98765 43210', 'Hi there'), 'https://wa.me/919876543210?text=Hi%20there');
});

test('names, fill-empty and dates', () => {
  assert.equal(firstNameOf({ fullName: 'Dr. Meera Iyer' }), 'Meera');
  const f = fillEmpty({ ...emptyFields(), fullName: 'Typed' }, { fullName: 'Card', email: 'a@b.in' });
  assert.equal(f.fullName, 'Typed');
  assert.equal(f.email, 'a@b.in');
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
});

test('vCard has the essentials and escapes commas', () => {
  const v = buildVcf({ ...emptyFields(), fullName: 'Rahul Shah', firstName: 'Rahul', lastName: 'Shah', company: 'ABC, Foods', mobile: '9876543210', altPhone: '020 2612 3456', email: 'r@abc.in' }, 'Buyers | Met at Aahar');
  assert.match(v, /^BEGIN:VCARD\r\nVERSION:3.0\r\nN:Shah;Rahul;;;\r\nFN:Rahul Shah\r\n/);
  assert.match(v, /ORG:ABC\\, Foods/);
  assert.match(v, /TEL;TYPE=CELL:\+919876543210/);
  assert.match(v, /TEL;TYPE=WORK:\+912026123456/);
  assert.match(v, /END:VCARD\r\n$/);
});
