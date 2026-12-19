import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../firebase';
import {
  type AddressLabel,
  type DeliveryAddress,
  isUserProfileComplete,
  isValidTenDigitPhone,
  normalizeTenDigitPhone,
  type UserProfile,
  VALIDATION_LIMITS,
} from '../types';

export interface AddressInput {
  id?: string;
  label: AddressLabel;
  fullName: string;
  phone: string;
  house: string;
  street: string;
  area: string;
  city: string;
  state: string;
  pincode: string;
  notes: string;
  isDefault?: boolean;
}

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  userProfile: UserProfile | null;
  profileLoading: boolean;
  addresses: DeliveryAddress[];
  addressesLoading: boolean;
  defaultAddress: DeliveryAddress | null;
  isProfileComplete: boolean;
  authError: string | null;
  signingIn: boolean;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  getIdToken: (forceRefresh?: boolean) => Promise<string>;
  saveCompleteProfile: (params: {
    fullName: string;
    phone: string;
    address: AddressInput;
  }) => Promise<DeliveryAddress>;
  updateCustomerProfile: (params: {
    fullName: string;
    phone: string;
  }) => Promise<void>;
  saveAddress: (input: AddressInput, makeDefault?: boolean) => Promise<DeliveryAddress>;
  setDefaultAddress: (addressId: string) => Promise<void>;
  deleteAddress: (addressId: string) => Promise<void>;
  clearAuthError: () => void;
  retryProfileSync: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function mapFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const rawMessage = err instanceof Error ? err.message : String(err || '');

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Please check your details and try again.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Please sign in or reset your password.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a few minutes and try again.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Please contact store support.';
    case 'auth/operation-not-allowed':
      return 'Email/password authentication is not enabled in Firebase Authentication settings yet.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists for this email using a different sign-in method.';
    case 'auth/popup-blocked':
      return 'Sign-in pop-up was blocked by your browser. Please allow pop-ups or use email and password.';
    case 'auth/network-request-failed':
      return 'Network error while contacting authentication service. Check your connection and retry.';
    default:
      return rawMessage || 'Authentication failed. Please try again.';
  }
}

function generateAddressId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `addr_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  return `addr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function buildSavedAddressSnapshot(addr: DeliveryAddress): DeliveryAddress {
  const base: DeliveryAddress = {
    ...(addr.id ? { id: addr.id } : {}),
    ...(addr.label ? { label: addr.label } : {}),
    fullName: addr.fullName,
    phone: addr.phone,
    house: addr.house || '',
    street: addr.street,
    area: addr.area || '',
    city: addr.city,
    state: addr.state || '',
    pincode: addr.pincode || addr.postalCode,
    postalCode: addr.pincode || addr.postalCode,
    notes: addr.notes || '',
    ...(typeof addr.isDefault === 'boolean' ? { isDefault: addr.isDefault } : {}),
  };
  return base;
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [addresses, setAddresses] = useState<DeliveryAddress[]>([]);
  const [addressesLoading, setAddressesLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [listenerTick, setListenerTick] = useState(0);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        setUserProfile(null);
        setAddresses([]);
        setProfileLoading(false);
        setAddressesLoading(false);
        setAuthReady(true);
        return;
      }

      setProfileLoading(true);
      setAddressesLoading(true);

      // Ensure user profile doc exists in users/{uid}
      if (nextUser.email) {
        const userRef = doc(db, 'users', nextUser.uid);
        try {
          const existing = await getDoc(userRef);
          if (!existing.exists()) {
            const payload = {
              uid: nextUser.uid,
              email: nextUser.email,
              displayName: (nextUser.displayName || nextUser.email.split('@')[0]).slice(0, 100),
              photoURL: (nextUser.photoURL || '').slice(0, 500),
              profileCompleted: false,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            await setDoc(userRef, payload);
          }
        } catch (err) {
          console.error('Failed to initialize user profile:', err);
        }
      }

      setAuthReady(true);
    });

    return unsubscribe;
  }, []);

  // Live sync user profile and saved addresses while authenticated
  useEffect(() => {
    if (!authReady || !user) return;

    const uid = user.uid;
    const userPath = `users/${uid}`;
    const addressesPath = `users/${uid}/addresses`;

    const unsubUser = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        setUserProfile(snap.exists() ? (snap.data() as UserProfile) : null);
        setProfileLoading(false);
      },
      (err) => {
        console.error(`Firestore user listener error (${userPath}):`, err);
        setAuthError(
          err instanceof Error ? err.message : 'Unable to load your user profile.'
        );
        setProfileLoading(false);
      }
    );

    const addressesQuery = query(collection(db, 'users', uid, 'addresses'), limit(25));
    const unsubAddresses = onSnapshot(
      addressesQuery,
      (snap) => {
        const list = snap.docs.map((d) => ({ ...(d.data() as DeliveryAddress), id: d.id }));
        list.sort((a, b) => {
          if (a.isDefault && !b.isDefault) return -1;
          if (!a.isDefault && b.isDefault) return 1;
          const tA = (a.createdAt as { seconds?: number })?.seconds || 0;
          const tB = (b.createdAt as { seconds?: number })?.seconds || 0;
          return tB - tA;
        });
        setAddresses(list);
        setAddressesLoading(false);
      },
      (err) => {
        console.error(`Firestore addresses listener error (${addressesPath}):`, err);
        setAuthError(
          err instanceof Error ? err.message : 'Unable to load your saved delivery addresses.'
        );
        setAddressesLoading(false);
      }
    );

    return () => {
      unsubUser();
      unsubAddresses();
    };
  }, [authReady, user, listenerTick]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setAuthError(mapFirebaseAuthError(err));
      }
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    setAuthError(null);
    setSigningIn(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err) {
      throw new Error(mapFirebaseAuthError(err));
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signUpWithEmail = useCallback(async (email: string, password: string) => {
    setAuthError(null);
    setSigningIn(true);
    try {
      await createUserWithEmailAndPassword(auth, email.trim(), password);
    } catch (err) {
      throw new Error(mapFirebaseAuthError(err));
    } finally {
      setSigningIn(false);
    }
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    setAuthError(null);
    try {
      await sendPasswordResetEmail(auth, email.trim());
    } catch (err) {
      throw new Error(mapFirebaseAuthError(err));
    }
  }, []);

  const logout = useCallback(async () => {
    setAuthError(null);
    try {
      await signOut(auth);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-out failed');
    }
  }, []);

  const getIdToken = useCallback(async (forceRefresh = false): Promise<string> => {
    if (!auth.currentUser) {
      throw new Error('Please sign in to continue');
    }
    return auth.currentUser.getIdToken(forceRefresh);
  }, []);

  const saveCompleteProfile = useCallback(
    async ({
      fullName,
      phone,
      address,
    }: {
      fullName: string;
      phone: string;
      address: AddressInput;
    }): Promise<DeliveryAddress> => {
      if (!auth.currentUser) throw new Error('Sign in required');
      const currentUser = auth.currentUser;
      const uid = currentUser.uid;
      const cleanName = fullName.trim().slice(0, VALIDATION_LIMITS.NAME_MAX);
      const cleanPhone = normalizeTenDigitPhone(phone);
      if (cleanName.length < VALIDATION_LIMITS.NAME_MIN) {
        throw new Error('Please enter your full name (at least 2 characters).');
      }
      if (!isValidTenDigitPhone(cleanPhone)) {
        throw new Error('Please enter a valid 10-digit mobile number.');
      }

      const userRef = doc(db, 'users', uid);
      try {
        const existingUserSnap = await getDoc(userRef);
        if (!existingUserSnap.exists() && currentUser.email) {
          await setDoc(userRef, {
            uid,
            email: currentUser.email,
            displayName: cleanName,
            photoURL: (currentUser.photoURL || '').slice(0, 500),
            profileCompleted: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
      }

      const addressId = address.id || generateAddressId();
      const pincode = address.pincode.trim();
      const now = serverTimestamp();

      const addrDocPayload: Record<string, unknown> = {
        id: addressId,
        userId: uid,
        label: address.label || 'Home',
        fullName: cleanName,
        phone: cleanPhone,
        house: address.house.trim().slice(0, VALIDATION_LIMITS.HOUSE_MAX),
        street: address.street.trim().slice(0, VALIDATION_LIMITS.STREET_MAX),
        area: address.area.trim().slice(0, VALIDATION_LIMITS.AREA_MAX),
        city: address.city.trim().slice(0, VALIDATION_LIMITS.CITY_MAX),
        state: address.state.trim().slice(0, VALIDATION_LIMITS.STATE_MAX),
        pincode,
        postalCode: pincode,
        notes: address.notes.trim().slice(0, VALIDATION_LIMITS.NOTES_MAX),
        isDefault: true,
        createdAt: now,
        updatedAt: now,
      };

      const savedSnapshot = buildSavedAddressSnapshot(addrDocPayload as unknown as DeliveryAddress);

      const batch = writeBatch(db);
      for (const existing of addresses) {
        if (existing.id && existing.id !== addressId && existing.isDefault) {
          batch.update(doc(db, 'users', uid, 'addresses', existing.id), {
            isDefault: false,
            updatedAt: now,
          });
        }
      }

      const addrRef = doc(db, 'users', uid, 'addresses', addressId);
      const isExistingAddr = addresses.some((a) => a.id === addressId);
      if (isExistingAddr) {
        const updateFields = { ...addrDocPayload };
        delete updateFields.id;
        delete updateFields.userId;
        delete updateFields.createdAt;
        batch.update(addrRef, updateFields);
      } else {
        batch.set(addrRef, addrDocPayload);
      }

      batch.update(userRef, {
        displayName: cleanName,
        phone: cleanPhone,
        profileCompleted: true,
        defaultAddressId: addressId,
        savedAddress: savedSnapshot,
        updatedAt: now,
      });

      try {
        await batch.commit();
        return savedSnapshot;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
      }
    },
    [addresses]
  );

  const updateCustomerProfile = useCallback(
    async ({
      fullName,
      phone,
    }: {
      fullName: string;
      phone: string;
    }) => {
      if (!auth.currentUser) throw new Error('Sign in required');
      const uid = auth.currentUser.uid;
      const cleanName = fullName.trim().slice(0, VALIDATION_LIMITS.NAME_MAX);
      const cleanPhone = normalizeTenDigitPhone(phone);
      if (cleanName.length < VALIDATION_LIMITS.NAME_MIN) {
        throw new Error('Full name must be at least 2 characters.');
      }
      if (!isValidTenDigitPhone(cleanPhone)) {
        throw new Error('Please enter a valid 10-digit mobile number.');
      }

      try {
        const batch = writeBatch(db);
        batch.update(doc(db, 'users', uid), {
          displayName: cleanName,
          phone: cleanPhone,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
      }
    },
    []
  );

  const saveAddress = useCallback(
    async (input: AddressInput, makeDefault?: boolean): Promise<DeliveryAddress> => {
      if (!auth.currentUser) throw new Error('Sign in required');
      const uid = auth.currentUser.uid;

      const addressId = input.id || generateAddressId();
      const isEditing = Boolean(input.id && addresses.some((a) => a.id === input.id));
      const existingEntry = isEditing ? addresses.find((a) => a.id === addressId) : undefined;
      const shouldBeDefault =
        makeDefault !== undefined
          ? makeDefault
          : addresses.length === 0 || Boolean(existingEntry?.isDefault) || Boolean(input.isDefault);

      const pincode = input.pincode.trim();
      const now = serverTimestamp();

      const baseFields: Record<string, unknown> = {
        label: input.label || 'Home',
        fullName: input.fullName.trim().slice(0, VALIDATION_LIMITS.NAME_MAX),
        phone: normalizeTenDigitPhone(input.phone),
        house: input.house.trim().slice(0, VALIDATION_LIMITS.HOUSE_MAX),
        street: input.street.trim().slice(0, VALIDATION_LIMITS.STREET_MAX),
        area: input.area.trim().slice(0, VALIDATION_LIMITS.AREA_MAX),
        city: input.city.trim().slice(0, VALIDATION_LIMITS.CITY_MAX),
        state: input.state.trim().slice(0, VALIDATION_LIMITS.STATE_MAX),
        pincode,
        postalCode: pincode,
        notes: input.notes.trim().slice(0, VALIDATION_LIMITS.NOTES_MAX),
        isDefault: shouldBeDefault,
        updatedAt: now,
      };

      const batch = writeBatch(db);
      const addrRef = doc(db, 'users', uid, 'addresses', addressId);

      if (shouldBeDefault) {
        for (const other of addresses) {
          if (other.id && other.id !== addressId && other.isDefault) {
            batch.update(doc(db, 'users', uid, 'addresses', other.id), {
              isDefault: false,
              updatedAt: now,
            });
          }
        }
      }

      if (isEditing) {
        batch.update(addrRef, baseFields);
      } else {
        batch.set(addrRef, {
          id: addressId,
          userId: uid,
          ...baseFields,
          createdAt: now,
        });
      }

      const snapshotAddr = buildSavedAddressSnapshot({
        id: addressId,
        ...(baseFields as unknown as DeliveryAddress),
      });

      if (shouldBeDefault) {
        batch.update(doc(db, 'users', uid), {
          defaultAddressId: addressId,
          savedAddress: snapshotAddr,
          updatedAt: now,
        });
      }

      try {
        await batch.commit();
        return snapshotAddr;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${uid}/addresses/${addressId}`);
      }
    },
    [addresses]
  );

  const setDefaultAddress = useCallback(
    async (addressId: string) => {
      if (!auth.currentUser) throw new Error('Sign in required');
      const uid = auth.currentUser.uid;
      const target = addresses.find((a) => a.id === addressId);
      if (!target) throw new Error('Selected address could not be found');

      const now = serverTimestamp();
      const batch = writeBatch(db);

      for (const other of addresses) {
        if (other.id && other.id !== addressId && other.isDefault) {
          batch.update(doc(db, 'users', uid, 'addresses', other.id), {
            isDefault: false,
            updatedAt: now,
          });
        }
      }

      batch.update(doc(db, 'users', uid, 'addresses', addressId), {
        isDefault: true,
        updatedAt: now,
      });

      const snapshotAddr = buildSavedAddressSnapshot({ ...target, isDefault: true });
      batch.update(doc(db, 'users', uid), {
        defaultAddressId: addressId,
        savedAddress: snapshotAddr,
        updatedAt: now,
      });

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/addresses/${addressId}`);
      }
    },
    [addresses]
  );

  const deleteAddress = useCallback(
    async (addressId: string) => {
      if (!auth.currentUser) throw new Error('Sign in required');
      const uid = auth.currentUser.uid;
      const remaining = addresses.filter((a) => a.id !== addressId);

      if (userProfile?.profileCompleted && remaining.length === 0) {
        throw new Error('At least one saved delivery address is required on your profile.');
      }

      const deletingTarget = addresses.find((a) => a.id === addressId);
      const now = serverTimestamp();
      const batch = writeBatch(db);
      batch.delete(doc(db, 'users', uid, 'addresses', addressId));

      if (deletingTarget?.isDefault && remaining.length > 0 && remaining[0].id) {
        const nextDefault = remaining[0];
        batch.update(doc(db, 'users', uid, 'addresses', nextDefault.id!), {
          isDefault: true,
          updatedAt: now,
        });
        batch.update(doc(db, 'users', uid), {
          defaultAddressId: nextDefault.id!,
          savedAddress: buildSavedAddressSnapshot({ ...nextDefault, isDefault: true }),
          updatedAt: now,
        });
      }

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `users/${uid}/addresses/${addressId}`);
      }
    },
    [addresses, userProfile]
  );

  const clearAuthError = useCallback(() => setAuthError(null), []);
  const retryProfileSync = useCallback(() => {
    setAuthError(null);
    setProfileLoading(true);
    setAddressesLoading(true);
    setListenerTick((t) => t + 1);
  }, []);

  const defaultAddress = useMemo(() => {
    if (addresses.length > 0) {
      return (
        addresses.find((a) => a.isDefault) ||
        addresses.find((a) => a.id === userProfile?.defaultAddressId) ||
        addresses[0]
      );
    }
    return userProfile?.savedAddress || null;
  }, [addresses, userProfile]);

  const isProfileComplete = useMemo(
    () => isUserProfileComplete(userProfile, addresses),
    [userProfile, addresses]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        userProfile,
        profileLoading,
        addresses,
        addressesLoading,
        defaultAddress,
        isProfileComplete,
        authError,
        signingIn,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        sendPasswordReset,
        logout,
        getIdToken,
        saveCompleteProfile,
        updateCustomerProfile,
        saveAddress,
        setDefaultAddress,
        deleteAddress,
        clearAuthError,
        retryProfileSync,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
