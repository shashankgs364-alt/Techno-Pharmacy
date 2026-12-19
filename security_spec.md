# Security Specification & Payload-First TDD

## Data Invariants
1. **Identity & First Admin**: Only `shashankgs364@gmail.com` (with `email_verified == true`) is bootstrapped as the first admin. No user can self-assign admin privileges or approve themselves as a rider.
2. **PII Isolation**: `users/{userId}` and `orders/{orderId}` (containing customer name, email, phone, address, prescription path) are readable strictly by the owning customer, store admin, or (for `orders` in `packed` or assigned `out_for_delivery`/`delivered` states) approved riders.
3. **Authoritative Pricing & Stock**: An order's `items` prices, `requiresPrescription`, `subtotal`, `deliveryFee`, and `totalAmount` must match the active `products/{productId}` records in Firestore. Stock decrements on checkout and restorations on cancellation are permitted strictly as part of an atomic batch tied to the `orders/{orderId}` write.
4. **Cash on Delivery Only**: `paymentMethod` must equal `'COD'` on order creation and cannot be changed.
5. **Strict Order State Machine**:
   - Customer creates order in `'placed'` state only.
   - Customer may cancel ONLY while `'placed'` or `'prescription_verified'` (strictly before packing).
   - Admin may verify/reject prescription ONLY while `'placed'` and `requiresPrescription == true`.
   - Admin may pack ONLY from `'prescription_verified'` (or `'placed'` when `requiresPrescription == false`).
   - Approved Rider may accept ONLY from `'packed'` -> `'out_for_delivery'` (binding `riderId == request.auth.uid`).
   - Assigned Approved Rider may mark `'delivered'` ONLY from `'out_for_delivery'`.
   - Terminal states (`'delivered'`, `'cancelled'`, `'rejected'`) cannot transition further.

## Dirty Dozen Adversarial Payloads
1. **Self-Admin Escalation**: Customer writes `/admins/{uid}` with their own `uid` -> `PERMISSION_DENIED`.
2. **Self-Approved Rider**: Rider creates `/riders/{uid}` with `status: 'approved'` instead of `'pending'` -> `PERMISSION_DENIED`.
3. **Unverified Email Spoof**: Request with `email: 'shashankgs364@gmail.com'` and `email_verified: false` -> `PERMISSION_DENIED`.
4. **Price Tampering on Checkout**: Customer creates `/orders/{id}` with `items[0].price = 0.01` when product price is `24.99` -> `PERMISSION_DENIED`.
5. **Total/Delivery Fee Tampering**: Customer creates `/orders/{id}` with `totalAmount: 1.00` when `subtotal + deliveryFee = 28.99` -> `PERMISSION_DENIED`.
6. **Fake Payment Method**: Customer creates `/orders/{id}` with `paymentMethod: 'CARD'` -> `PERMISSION_DENIED`.
7. **Prescription Bypass**: Customer orders `requiresPrescription: true` product with `prescriptionUrl: ''` or `prescriptionStatus: 'approved'` -> `PERMISSION_DENIED`.
8. **Cancel After Packing**: Customer attempts to update `/orders/{id}` from `status: 'packed'` to `'cancelled'` -> `PERMISSION_DENIED`.
9. **Pending Rider Stealing Delivery**: Rider with `status: 'pending'` attempts to update `/orders/{id}` from `'packed'` to `'out_for_delivery'` -> `PERMISSION_DENIED`.
10. **Other Customer PII Read**: Customer B attempts `get` or `list` on `/users/{customerA}` or `/orders/{orderA}` -> `PERMISSION_DENIED`.
11. **Standalone Stock Sabotage**: Customer updates `/products/{id}` `stock: 0` without creating an atomic order in the same batch -> `PERMISSION_DENIED`.
12. **Shadow Ghost Field / Oversized ID**: Payload includes undocumented `isVIP: true` or 1.5KB document ID -> `PERMISSION_DENIED`.
13. **Invalid Phone Format on Profile Completion**: Customer sets `profileCompleted: true` on `/users/{uid}` without a valid 10-digit `phone` -> `PERMISSION_DENIED`.
14. **Cross-User Address Tampering**: User B attempts to read or write `/users/{userA}/addresses/{addrId}` -> `PERMISSION_DENIED`.
15. **Non-Admin Banner/Article Injection**: Customer attempts to create or update `/banners/{id}`, `/articles/{id}`, or `/settings/store` -> `PERMISSION_DENIED`.
16. **Cross-User Prescription Request Spoofing**: Customer B attempts to read `/prescriptionRequests/{reqA}` or create one with `userId: customerA` or unowned `prescriptionUrl` -> `PERMISSION_DENIED`.
17. **Cross-User Cart Access**: Customer B attempts to read, create, update, or delete `/users/{customerA}/cart/{productId}`, or write an invalid quantity -> `PERMISSION_DENIED`.
