import React from 'react';
import { type AddressInput } from '../context/AuthContext';
import {
  type AddressLabel,
  isValidPincode,
  isValidTenDigitPhone,
  normalizeTenDigitPhone,
  VALIDATION_LIMITS,
} from '../types';

export function validateAddressInput(
  raw: AddressInput
): { valid: true; value: AddressInput } | { valid: false; error: string } {
  const fullName = raw.fullName.trim();
  const phone = normalizeTenDigitPhone(raw.phone);
  const house = raw.house.trim();
  const street = raw.street.trim();
  const area = raw.area.trim();
  const city = raw.city.trim();
  const state = raw.state.trim();
  const pincode = raw.pincode.trim();
  const notes = raw.notes.trim().slice(0, VALIDATION_LIMITS.NOTES_MAX);

  if (fullName.length < VALIDATION_LIMITS.NAME_MIN || fullName.length > VALIDATION_LIMITS.NAME_MAX) {
    return { valid: false, error: 'Recipient full name must be at least 2 characters.' };
  }
  if (!isValidTenDigitPhone(phone)) {
    return { valid: false, error: 'Address contact phone must be exactly 10 digits.' };
  }
  if (house.length < VALIDATION_LIMITS.HOUSE_MIN || house.length > VALIDATION_LIMITS.HOUSE_MAX) {
    return { valid: false, error: 'Please enter house / flat / building number.' };
  }
  if (street.length < VALIDATION_LIMITS.STREET_MIN || street.length > VALIDATION_LIMITS.STREET_MAX) {
    return { valid: false, error: 'Please enter street or road name (at least 2 characters).' };
  }
  if (area.length < VALIDATION_LIMITS.AREA_MIN || area.length > VALIDATION_LIMITS.AREA_MAX) {
    return { valid: false, error: 'Please enter area / locality (at least 2 characters).' };
  }
  if (city.length < VALIDATION_LIMITS.CITY_MIN || city.length > VALIDATION_LIMITS.CITY_MAX) {
    return { valid: false, error: 'Please enter your city.' };
  }
  if (state.length < VALIDATION_LIMITS.STATE_MIN || state.length > VALIDATION_LIMITS.STATE_MAX) {
    return { valid: false, error: 'Please enter your state.' };
  }
  if (!isValidPincode(pincode)) {
    return { valid: false, error: 'Please enter a valid 5 or 6 digit pincode.' };
  }

  const value: AddressInput = {
    ...(raw.id ? { id: raw.id } : {}),
    label: raw.label || 'Home',
    fullName,
    phone,
    house,
    street,
    area,
    city,
    state,
    pincode,
    notes,
    ...(typeof raw.isDefault === 'boolean' ? { isDefault: raw.isDefault } : {}),
  };

  return { valid: true, value };
}

interface AddressFormFieldsProps {
  value: AddressInput;
  onChange: React.Dispatch<React.SetStateAction<AddressInput>>;
  hideRecipientFields?: boolean;
}

const LABELS: AddressLabel[] = ['Home', 'Work', 'Other'];

export const AddressFormFields: React.FC<AddressFormFieldsProps> = ({
  value,
  onChange,
  hideRecipientFields = false,
}) => {
  return (
    <div className="space-y-4">
      {/* Address Label */}
      <div>
        <span className="block text-xs font-semibold text-slate-700 mb-1.5">Address Type</span>
        <div className="inline-flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl">
          {LABELS.map((label) => (
            <button
              key={label}
              type="button"
              onClick={() => onChange((p) => ({ ...p, label }))}
              className={`min-h-[38px] px-4 rounded-lg text-xs font-semibold transition-colors ${
                value.label === label
                  ? 'bg-white text-emerald-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {!hideRecipientFields && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Recipient Full Name *
            </label>
            <input
              type="text"
              required
              minLength={VALIDATION_LIMITS.NAME_MIN}
              maxLength={VALIDATION_LIMITS.NAME_MAX}
              value={value.fullName}
              onChange={(e) => onChange((p) => ({ ...p, fullName: e.target.value }))}
              placeholder="Full name"
              className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Contact Phone (10 digits) *
            </label>
            <input
              type="tel"
              inputMode="numeric"
              required
              maxLength={10}
              value={value.phone}
              onChange={(e) =>
                onChange((p) => ({ ...p, phone: normalizeTenDigitPhone(e.target.value) }))
              }
              placeholder="10-digit mobile number"
              className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm font-mono-num text-slate-900 placeholder:font-sans focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            House / Flat / Building No. *
          </label>
          <input
            type="text"
            required
            minLength={VALIDATION_LIMITS.HOUSE_MIN}
            maxLength={VALIDATION_LIMITS.HOUSE_MAX}
            value={value.house}
            onChange={(e) => onChange((p) => ({ ...p, house: e.target.value }))}
            placeholder="e.g. Flat 302, Green Residency"
            className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            Street / Road *
          </label>
          <input
            type="text"
            required
            minLength={VALIDATION_LIMITS.STREET_MIN}
            maxLength={VALIDATION_LIMITS.STREET_MAX}
            value={value.street}
            onChange={(e) => onChange((p) => ({ ...p, street: e.target.value }))}
            placeholder="e.g. 4th Cross, MG Road"
            className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            Area / Locality *
          </label>
          <input
            type="text"
            required
            minLength={VALIDATION_LIMITS.AREA_MIN}
            maxLength={VALIDATION_LIMITS.AREA_MAX}
            value={value.area}
            onChange={(e) => onChange((p) => ({ ...p, area: e.target.value }))}
            placeholder="e.g. Indiranagar"
            className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">City *</label>
          <input
            type="text"
            required
            minLength={VALIDATION_LIMITS.CITY_MIN}
            maxLength={VALIDATION_LIMITS.CITY_MAX}
            value={value.city}
            onChange={(e) => onChange((p) => ({ ...p, city: e.target.value }))}
            placeholder="City"
            className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">State *</label>
          <input
            type="text"
            required
            minLength={VALIDATION_LIMITS.STATE_MIN}
            maxLength={VALIDATION_LIMITS.STATE_MAX}
            value={value.state}
            onChange={(e) => onChange((p) => ({ ...p, state: e.target.value }))}
            placeholder="State"
            className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">Pincode *</label>
          <input
            type="text"
            inputMode="numeric"
            required
            minLength={VALIDATION_LIMITS.PINCODE_MIN}
            maxLength={VALIDATION_LIMITS.PINCODE_MAX}
            value={value.pincode}
            onChange={(e) =>
              onChange((p) => ({ ...p, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) }))
            }
            placeholder="6-digit pincode"
            className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm font-mono-num text-slate-900 placeholder:font-sans focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
        </div>

        <div className="sm:col-span-2">
          <label className="block text-xs font-semibold text-slate-700 mb-1.5">
            Delivery Landmark / Instructions (Optional)
          </label>
          <input
            type="text"
            maxLength={VALIDATION_LIMITS.NOTES_MAX}
            value={value.notes}
            onChange={(e) => onChange((p) => ({ ...p, notes: e.target.value }))}
            placeholder="Near park gate, call on arrival"
            className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
        </div>
      </div>
    </div>
  );
};
