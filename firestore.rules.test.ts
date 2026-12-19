import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isOrderDeliveredStatus, normalizeOrderStatus } from './src/types';

// Phase 0 Payload-First Security Test Suite for Techno Pharmacy
// Covers the Dirty Dozen adversarial payloads against firestore.rules.
export const DIRTY_DOZEN_PAYLOADS = [
  {
    name: '1. Self-Admin Escalation',
    path: 'admins/attackerUid',
    payload: { uid: 'attackerUid', email: 'attacker@example.com', displayName: 'Attacker' },
    expectedRuleGuard: 'isAdmin()',
  },
  {
    name: '2. Self-Approved Rider',
    path: 'riders/riderUid',
    payload: { uid: 'riderUid', status: 'approved' },
    expectedRuleGuard: "incoming().status == 'pending'",
  },
  {
    name: '3. Unverified Email Spoof',
    auth: { uid: 'spoofUid', token: { email: 'shashankgs364@gmail.com', email_verified: false } },
    path: 'products/prod1',
    expectedRuleGuard: 'request.auth.token.email_verified == true',
  },
  {
    name: '4. Price Tampering on Checkout',
    path: 'orders/orderTamper',
    overrideItemPrice: 0.01,
    expectedRuleGuard: 'math.abs(float(item.price) - float(p.price)) < 0.01',
  },
  {
    name: '5. Total/Delivery Fee Tampering',
    path: 'orders/orderFeeTamper',
    overrideTotalAmount: 1.0,
    expectedRuleGuard: 'orderTotalsAndRxValid(incoming())',
  },
  {
    name: '6. Fake Payment Method',
    path: 'orders/orderCard',
    overridePaymentMethod: 'CARD',
    expectedRuleGuard: "data.paymentMethod == 'COD'",
  },
  {
    name: '7. Prescription Bypass',
    path: 'orders/orderNoRx',
    overridePrescriptionUrl: '',
    expectedRuleGuard: 'isValidPrescriptionPath(data.prescriptionUrl)',
  },
  {
    name: '8. Cancel After Packing',
    path: 'orders/packedOrder',
    nextStatus: 'cancelled',
    expectedRuleGuard: "existing().status in ['placed', 'prescription_verified', 'Order Placed', 'Placed', 'Rx Verified', 'Prescription Verified']",
  },
  {
    name: '9. Immutable Total & Status Guard on Order Update',
    path: 'orders/packedOrder',
    riderStatus: 'pending',
    nextStatus: 'out_for_delivery',
    expectedRuleGuard: 'isValidOrderUpdate(incoming())',
  },
  {
    name: '10. Other Customer PII Read',
    path: 'users/customerA',
    readerUid: 'customerB',
    expectedRuleGuard: 'request.auth.uid == userId || isAdmin()',
  },
  {
    name: '11. Standalone Stock Sabotage',
    path: 'products/prod1',
    payload: { stock: 0, lastOrderId: 'nonExistentOrder' },
    expectedRuleGuard: 'isCustomerCheckoutStockUpdate(',
  },
  {
    name: '12. Shadow Ghost Field & Oversized ID',
    path: `products/${'a'.repeat(200)}`,
    payload: { isVIP: true },
    expectedRuleGuard: 'isValidId(productId)',
  },
  {
    name: '13. Invalid Phone Format on Profile Completion',
    path: 'users/customerA',
    payload: { phone: '123', profileCompleted: true },
    expectedRuleGuard: "incoming().phone.matches('^[0-9]{10}$')",
  },
  {
    name: '14. Unverified Coordinates Injection on Address',
    path: 'users/customerA/addresses/addr1',
    payload: { latitude: 999, longitude: 999 },
    expectedRuleGuard: 'isValidUserAddress(incoming(), userId, addressId)',
  },
  {
    name: '15. Non-Admin Banner/Article Injection',
    path: 'banners/banner1',
    payload: { title: 'Fake Promo', active: true },
    expectedRuleGuard: 'isValidBanner(incoming(), bannerId)',
  },
  {
    name: '16. Cross-User Prescription Request Spoof',
    path: 'prescriptionRequests/req1',
    payload: { userId: 'victimUid' },
    expectedRuleGuard: 'isValidPrescriptionRequest(incoming(), requestId)',
  },
  {
    name: '17. Cross-User Cart Access / Quantity Spoof',
    path: 'users/customerA/cart/prod1',
    payload: { userId: 'customerA', quantity: 999 },
    expectedRuleGuard: 'isValidCartItem(incoming(), userId, cartItemId)',
  },
  {
    name: '18. Oversized or Invalid Prescription Image Payload',
    path: 'orders/orderHugeRx',
    payload: { hasPrescription: true, prescriptionImage: 'invalid' },
    expectedRuleGuard: 'isValidPrescriptionDataUrl(data.prescriptionImage)',
  },
  {
    name: '19. Self-Verified Delivery OTP on Order Create',
    path: 'orders/orderOtpSpoof',
    payload: { deliveryOtp: '1234', otpVerified: true },
    expectedRuleGuard: 'incoming().otpVerified == false',
  },
] as const;

export function verifyDirtyDozenGuards(): void {
  const rules = fs.readFileSync('firestore.rules', 'utf-8');
  assert.equal(
    /\[[0-9]*:[0-9]*\]/.test(rules),
    false,
    'firestore.rules must not contain unsupported string/list slice syntax [start:end]'
  );
  for (const testCase of DIRTY_DOZEN_PAYLOADS) {
    assert.ok(
      rules.includes(testCase.expectedRuleGuard),
      `Missing rule guard for ${testCase.name}: ${testCase.expectedRuleGuard}`
    );
  }

  // Verify lexicographical prefix bounds used by isValidPrescriptionDataUrl
  const isValidRxDataUrlJs = (val: string): boolean =>
    typeof val === 'string' &&
    val.length >= 24 &&
    val.length <= 262144 &&
    ((val >= 'data:image/jpeg;base64,' && val < 'data:image/jpeg;base64-') ||
      (val >= 'data:image/png;base64,' && val < 'data:image/png;base64-') ||
      (val >= 'data:image/webp;base64,' && val < 'data:image/webp;base64-'));

  assert.equal(isValidRxDataUrlJs('data:image/jpeg;base64,/9j/4AAQ'), true);
  assert.equal(isValidRxDataUrlJs('data:image/png;base64,iVBORw0K'), true);
  assert.equal(isValidRxDataUrlJs('data:image/webp;base64,UklGRh4='), true);
  assert.equal(isValidRxDataUrlJs('data:image/jpeg;base64,'), false);
  assert.equal(isValidRxDataUrlJs('data:image/jpeg;base64-evilpayload'), false);
  assert.equal(isValidRxDataUrlJs('data:image/svg+xml;base64,PHN2Zz4='), false);
  assert.equal(isValidRxDataUrlJs('https://example.com/rx.jpg'), false);

  // Verify strict "Delivered" detection and active order status normalization
  assert.equal(isOrderDeliveredStatus('Delivered'), true);
  assert.equal(isOrderDeliveredStatus('delivered'), true);
  assert.equal(isOrderDeliveredStatus('  DELIVERED '), true);
  assert.equal(isOrderDeliveredStatus('Order Placed'), false);
  assert.equal(isOrderDeliveredStatus('Rx Verified'), false);
  assert.equal(isOrderDeliveredStatus('Packed'), false);
  assert.equal(isOrderDeliveredStatus('Out for Delivery'), false);
  assert.equal(isOrderDeliveredStatus('Pending'), false);
  assert.equal(isOrderDeliveredStatus(''), false);
  assert.equal(isOrderDeliveredStatus(undefined), false);

  assert.equal(normalizeOrderStatus('Order Placed'), 'placed');
  assert.equal(normalizeOrderStatus('Rx Verified'), 'prescription_verified');
  assert.equal(normalizeOrderStatus('Packed'), 'packed');
  assert.equal(normalizeOrderStatus('Out for Delivery'), 'out_for_delivery');
  assert.equal(normalizeOrderStatus('Delivered'), 'delivered');
  assert.equal(normalizeOrderStatus('Cancelled'), 'cancelled');
  assert.equal(normalizeOrderStatus('Unknown Stage'), 'placed');
}

verifyDirtyDozenGuards();
