import React, { useState } from 'react';
import { CheckCircle2, Loader2, LogOut, MapPin, Phone, ShieldCheck, User as UserIcon } from 'lucide-react';
import { type AddressInput, useAuth } from '../context/AuthContext';
import { AddressFormFields, validateAddressInput } from './AddressFormFields';
import { isValidTenDigitPhone, normalizeTenDigitPhone, VALIDATION_LIMITS } from '../types';

export const ProfileSetupScreen: React.FC = () => {
  const { user, userProfile, defaultAddress, saveCompleteProfile, logout } = useAuth();

  const [fullName, setFullName] = useState(
    () => userProfile?.displayName || user?.displayName || ''
  );
  const [phone, setPhone] = useState(
    () => normalizeTenDigitPhone(userProfile?.phone || '')
  );

  const [address, setAddress] = useState<AddressInput>(() => ({
    id: defaultAddress?.id,
    label: defaultAddress?.label || 'Home',
    fullName: defaultAddress?.fullName || userProfile?.displayName || user?.displayName || '',
    phone: defaultAddress?.phone || normalizeTenDigitPhone(userProfile?.phone || ''),
    house: defaultAddress?.house || '',
    street: defaultAddress?.street || '',
    area: defaultAddress?.area || '',
    city: defaultAddress?.city || '',
    state: defaultAddress?.state || '',
    pincode: defaultAddress?.pincode || defaultAddress?.postalCode || '',
    notes: defaultAddress?.notes || '',
    isDefault: true,
  }));

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanName = fullName.trim();
    const cleanPhone = normalizeTenDigitPhone(phone);

    if (cleanName.length < VALIDATION_LIMITS.NAME_MIN || cleanName.length > VALIDATION_LIMITS.NAME_MAX) {
      setError('Please enter your full name (at least 2 characters).');
      return;
    }

    if (!isValidTenDigitPhone(cleanPhone)) {
      setError('Please enter a valid 10-digit mobile number.');
      return;
    }

    const addressValidation = validateAddressInput({
      ...address,
      fullName: cleanName,
      phone: cleanPhone,
    });
    if (!addressValidation.valid) {
      setError(addressValidation.error);
      return;
    }

    setSaving(true);
    try {
      await saveCompleteProfile({
        fullName: cleanName,
        phone: cleanPhone,
        address: addressValidation.value,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save your profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto py-4">
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
        <div className="bg-emerald-50/70 border-b border-emerald-100 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>Required Account Setup</span>
            </div>
            <h1 className="mt-1 text-xl font-bold text-slate-900">
              Complete your Techno Pharmacy profile
            </h1>
            <p className="mt-1 text-xs text-slate-600">
              Signed in as <strong>{user?.email}</strong>. Enter your 10-digit mobile number and save a delivery address before placing orders.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 self-start shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            Switch Account
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-6 space-y-6">
          {error && (
            <div role="alert" className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm font-medium text-red-800">
              {error}
            </div>
          )}

          {/* Step 1: Personal Info & 10-digit Phone */}
          <section className="space-y-4">
            <div className="flex items-center gap-2">
              <UserIcon className="w-4 h-4 text-emerald-600" />
              <h2 className="text-base font-bold text-slate-900">1. Personal Details</h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  minLength={VALIDATION_LIMITS.NAME_MIN}
                  maxLength={VALIDATION_LIMITS.NAME_MAX}
                  value={fullName}
                  onChange={(e) => {
                    const next = e.target.value;
                    setFullName(next);
                    setAddress((prev) => ({ ...prev, fullName: next }));
                  }}
                  placeholder="Enter your full legal name"
                  className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Mobile Number (10 digits) *
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="tel"
                    inputMode="numeric"
                    required
                    minLength={10}
                    maxLength={10}
                    value={phone}
                    onChange={(e) => {
                      const nextDigits = normalizeTenDigitPhone(e.target.value);
                      setPhone(nextDigits);
                      setAddress((prev) => ({ ...prev, phone: nextDigits }));
                      setError(null);
                    }}
                    placeholder="10-digit mobile number"
                    className="w-full min-h-[48px] pl-10 pr-3.5 rounded-xl border border-slate-200 bg-white text-sm font-mono-num text-slate-900 placeholder:font-sans focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>
            </div>
          </section>

          <hr className="border-slate-100" />

          {/* Step 2: Default Delivery Address */}
          <section className="space-y-4">
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-emerald-600" />
              <h2 className="text-base font-bold text-slate-900">2. Default Delivery Address</h2>
            </div>

            <AddressFormFields
              value={address}
              onChange={setAddress}
              hideRecipientFields
            />
          </section>

          <div className="pt-2">
            <button
              type="submit"
              disabled={saving}
              className="w-full min-h-[52px] rounded-xl bg-emerald-600 px-6 text-base font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 inline-flex items-center justify-center gap-2 transition-colors"
            >
              {saving ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  Saving Profile &amp; Address...
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-5 h-5" />
                  Save Profile &amp; Continue
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
