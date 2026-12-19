import React, { useState } from 'react';
import {
  Edit3,
  Loader2,
  LogOut,
  MapPin,
  Phone,
  Plus,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { type AddressInput, useAuth } from '../context/AuthContext';
import { AddressFormFields, validateAddressInput } from './AddressFormFields';
import { AuthPanel } from './AuthPanel';
import {
  type DeliveryAddress,
  formatFullAddress,
  isValidTenDigitPhone,
  normalizeTenDigitPhone,
  VALIDATION_LIMITS,
} from '../types';

function emptyAddressDraft(defaultName: string, defaultPhone: string): AddressInput {
  return {
    label: 'Home',
    fullName: defaultName,
    phone: defaultPhone,
    house: '',
    street: '',
    area: '',
    city: '',
    state: '',
    pincode: '',
    notes: '',
    isDefault: false,
  };
}

interface AccountViewProps {
  signInNotice?: string | null;
}

export const AccountView: React.FC<AccountViewProps> = ({ signInNotice }) => {
  const {
    user,
    userProfile,
    addresses,
    logout,
    updateCustomerProfile,
    saveAddress,
    setDefaultAddress,
    deleteAddress,
  } = useAuth();

  const [editingProfile, setEditingProfile] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [profilePhone, setProfilePhone] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);

  const [addressEditorOpen, setAddressEditorOpen] = useState(false);
  const [addressDraft, setAddressDraft] = useState<AddressInput>(() =>
    emptyAddressDraft('', '')
  );
  const [makeNewDefault, setMakeNewDefault] = useState(false);
  const [savingAddress, setSavingAddress] = useState(false);
  const [addressError, setAddressError] = useState<string | null>(null);
  const [busyAddressId, setBusyAddressId] = useState<string | null>(null);

  if (!user) {
    return (
      <div className="max-w-md mx-auto space-y-4">
        {signInNotice && (
          <div
            role="alert"
            className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900"
          >
            {signInNotice}
          </div>
        )}
        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <AuthPanel />
        </div>
      </div>
    );
  }

  const startEditProfile = () => {
    setProfileName(userProfile?.displayName || user.displayName || '');
    setProfilePhone(normalizeTenDigitPhone(userProfile?.phone || ''));
    setProfileError(null);
    setProfileSuccess(null);
    setEditingProfile(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setProfileSuccess(null);

    const cleanName = profileName.trim();
    const cleanPhone = normalizeTenDigitPhone(profilePhone);
    if (cleanName.length < VALIDATION_LIMITS.NAME_MIN || cleanName.length > VALIDATION_LIMITS.NAME_MAX) {
      setProfileError('Full name must be at least 2 characters.');
      return;
    }
    if (!isValidTenDigitPhone(cleanPhone)) {
      setProfileError('Please enter a valid 10-digit mobile number.');
      return;
    }

    setSavingProfile(true);
    try {
      await updateCustomerProfile({
        fullName: cleanName,
        phone: cleanPhone,
      });
      setEditingProfile(false);
      setProfileSuccess('Profile updated.');
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const openAddAddress = () => {
    setAddressDraft(
      emptyAddressDraft(
        userProfile?.displayName || user.displayName || '',
        userProfile?.phone || ''
      )
    );
    setMakeNewDefault(addresses.length === 0);
    setAddressError(null);
    setAddressEditorOpen(true);
  };

  const openEditAddress = (addr: DeliveryAddress) => {
    setAddressDraft({
      id: addr.id,
      label: addr.label || 'Home',
      fullName: addr.fullName,
      phone: addr.phone,
      house: addr.house || '',
      street: addr.street,
      area: addr.area || '',
      city: addr.city,
      state: addr.state || '',
      pincode: addr.pincode || addr.postalCode,
      notes: addr.notes || '',
      isDefault: Boolean(addr.isDefault),
    });
    setMakeNewDefault(Boolean(addr.isDefault));
    setAddressError(null);
    setAddressEditorOpen(true);
  };

  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddressError(null);

    const validation = validateAddressInput(addressDraft);
    if (!validation.valid) {
      setAddressError(validation.error);
      return;
    }

    setSavingAddress(true);
    try {
      await saveAddress(validation.value, makeNewDefault);
      setAddressEditorOpen(false);
    } catch (err) {
      setAddressError(err instanceof Error ? err.message : 'Unable to save address.');
    } finally {
      setSavingAddress(false);
    }
  };

  const handleSetDefault = async (addressId: string) => {
    setAddressError(null);
    setBusyAddressId(addressId);
    try {
      await setDefaultAddress(addressId);
    } catch (err) {
      setAddressError(err instanceof Error ? err.message : 'Unable to update default address.');
    } finally {
      setBusyAddressId(null);
    }
  };

  const handleDeleteAddress = async (addressId: string) => {
    setAddressError(null);
    setBusyAddressId(addressId);
    try {
      await deleteAddress(addressId);
    } catch (err) {
      setAddressError(err instanceof Error ? err.message : 'Unable to delete address.');
    } finally {
      setBusyAddressId(null);
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      {/* Profile Details Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={userProfile?.displayName || user.displayName || 'Profile'}
                referrerPolicy="no-referrer"
                className="w-12 h-12 rounded-full object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold text-lg shrink-0">
                {(userProfile?.displayName || user.displayName || user.email || 'U')[0].toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-slate-900 truncate">
                {userProfile?.displayName || user.displayName || 'Customer'}
              </h1>
              <p className="text-xs text-slate-500 truncate">{user.email}</p>
              {userProfile?.phone && (
                <div className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800">
                  <Phone className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="font-mono-num">{userProfile.phone}</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!editingProfile && (
              <button
                type="button"
                onClick={startEditProfile}
                className="min-h-[42px] px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Edit Profile
              </button>
            )}
            <button
              type="button"
              onClick={() => void logout()}
              className="min-h-[42px] px-4 rounded-xl border border-red-200 text-xs font-semibold text-red-600 hover:bg-red-50 inline-flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>

        {profileSuccess && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
            {profileSuccess}
          </div>
        )}

        {editingProfile && (
          <form onSubmit={(e) => void handleSaveProfile(e)} className="pt-4 border-t border-slate-100 space-y-4">
            {profileError && (
              <div role="alert" className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-medium text-red-800">
                {profileError}
              </div>
            )}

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
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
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
                    value={profilePhone}
                    onChange={(e) => {
                      setProfilePhone(normalizeTenDigitPhone(e.target.value));
                      setProfileError(null);
                    }}
                    placeholder="10-digit mobile number"
                    className="w-full min-h-[48px] pl-10 pr-3.5 rounded-xl border border-slate-200 text-sm font-mono-num text-slate-900 placeholder:font-sans focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setEditingProfile(false)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingProfile}
                className="min-h-[44px] px-5 rounded-xl bg-emerald-600 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                {savingProfile && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Save Profile
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Saved Addresses Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <MapPin className="w-4 h-4 text-emerald-600" />
            <h2 className="text-base font-bold text-slate-900">Saved Delivery Addresses</h2>
          </div>

          {!addressEditorOpen && (
            <button
              type="button"
              onClick={openAddAddress}
              className="min-h-[40px] px-3.5 rounded-xl bg-emerald-600 text-xs font-semibold text-white hover:bg-emerald-700 inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Address
            </button>
          )}
        </div>

        {addressError && !addressEditorOpen && (
          <div role="alert" className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-medium text-red-800">
            {addressError}
          </div>
        )}

        {addressEditorOpen && (
          <form
            onSubmit={(e) => void handleSaveAddress(e)}
            className="rounded-2xl border border-emerald-200 bg-emerald-50/30 p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {addressDraft.id ? 'Edit Delivery Address' : 'Add New Delivery Address'}
              </h3>
              <button
                type="button"
                onClick={() => setAddressEditorOpen(false)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-white"
                aria-label="Close address form"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {addressError && (
              <div role="alert" className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-medium text-red-800">
                {addressError}
              </div>
            )}

            <AddressFormFields value={addressDraft} onChange={setAddressDraft} />

            <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={makeNewDefault}
                onChange={(e) => setMakeNewDefault(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
              />
              Set as my default delivery address
            </label>

            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => setAddressEditorOpen(false)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingAddress}
                className="min-h-[44px] px-5 rounded-xl bg-emerald-600 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                {savingAddress && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Save Address
              </button>
            </div>
          </form>
        )}

        {addresses.length === 0 ? (
          <p className="text-sm text-slate-500">
            No saved delivery addresses yet. Add your first address above.
          </p>
        ) : (
          <div className="space-y-3">
            {addresses.map((addr) => {
              const id = addr.id || '';
              const isBusy = busyAddressId === id;
              return (
                <article
                  key={id}
                  className={`rounded-xl border p-4 space-y-2 ${
                    addr.isDefault
                      ? 'border-emerald-300 bg-emerald-50/40'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center flex-wrap gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          {addr.label || 'Address'}
                        </span>
                        {addr.isDefault && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                            <Star className="w-3 h-3 fill-emerald-600 text-emerald-600" />
                            Default
                          </span>
                        )}
                      </div>
                      <div className="mt-1 text-sm font-semibold text-slate-900">
                        {addr.fullName} · <span className="font-mono-num">{addr.phone}</span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-600 leading-relaxed">
                        {formatFullAddress(addr)}
                      </p>
                      {addr.notes && (
                        <p className="mt-0.5 text-xs text-slate-500">Note: {addr.notes}</p>
                      )}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2">
                    {!addr.isDefault && id && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSetDefault(id)}
                        className="min-h-[36px] px-3 rounded-lg border border-emerald-200 bg-white text-xs font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
                      >
                        Set as Default
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => openEditAddress(addr)}
                      className="min-h-[36px] px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1"
                    >
                      <Edit3 className="w-3 h-3" />
                      Edit
                    </button>
                    {addresses.length > 1 && id && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDeleteAddress(id)}
                        className="min-h-[36px] px-3 rounded-lg border border-red-200 bg-white text-xs font-semibold text-red-600 hover:bg-red-50 inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <Trash2 className="w-3 h-3" />
                        Delete
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
