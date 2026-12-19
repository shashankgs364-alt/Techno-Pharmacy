import React from 'react';
import {
  ChevronRight,
  ClipboardList,
  LogIn,
  LogOut,
  ShoppingBag,
  Store,
  User as UserIcon,
  X,
} from 'lucide-react';
import { TechnoLogo } from './TechnoLogo';
import { HOME_CATEGORIES } from '../types';
import { useAuth } from '../context/AuthContext';

interface MenuDrawerProps {
  open: boolean;
  onClose: () => void;
  totalCartUnits: number;
  onGoHome: () => void;
  onGoCart: () => void;
  onGoOrders: () => void;
  onGoAccount: () => void;
  onSelectCategory: (category: string) => void;
  onOpenSignIn: () => void;
}

export const MenuDrawer: React.FC<MenuDrawerProps> = ({
  open,
  onClose,
  totalCartUnits,
  onGoHome,
  onGoCart,
  onGoOrders,
  onGoAccount,
  onSelectCategory,
  onOpenSignIn,
}) => {
  const { user, userProfile, logout } = useAuth();

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex bg-slate-900/50 backdrop-blur-xs"
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Store Menu"
        className="w-80 max-w-[86vw] h-full bg-white shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-4 border-b border-emerald-100 flex items-center justify-between bg-emerald-50/40">
          <TechnoLogo size="sm" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 hover:bg-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {/* Customer Quick Summary */}
          <div className="rounded-2xl border border-emerald-100 bg-emerald-50/50 p-3.5">
            {user ? (
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 truncate">
                    {userProfile?.displayName || user.displayName || 'Customer'}
                  </div>
                  <div className="text-xs text-slate-600 truncate">
                    {userProfile?.phone || user.email}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onGoAccount();
                  }}
                  className="text-xs font-semibold text-emerald-700 hover:underline shrink-0"
                >
                  Profile
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSignIn();
                }}
                className="w-full min-h-[44px] rounded-xl bg-emerald-600 text-white text-xs font-semibold flex items-center justify-center gap-2 hover:bg-emerald-700"
              >
                <LogIn className="w-4 h-4" />
                Sign In / Create Account
              </button>
            )}
          </div>

          {/* Primary Customer Destinations */}
          <div className="space-y-1">
            <div className="px-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Pharmacy
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onGoHome();
              }}
              className="w-full min-h-[48px] px-3 rounded-xl flex items-center justify-between text-sm font-semibold text-slate-800 hover:bg-emerald-50 hover:text-emerald-800"
            >
              <span className="flex items-center gap-3">
                <Store className="w-4 h-4 text-emerald-600" />
                Pharmacy Home
              </span>
              <ChevronRight className="w-4 h-4 text-slate-400" />
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onGoCart();
              }}
              className="w-full min-h-[48px] px-3 rounded-xl flex items-center justify-between text-sm font-semibold text-slate-800 hover:bg-emerald-50 hover:text-emerald-800"
            >
              <span className="flex items-center gap-3">
                <ShoppingBag className="w-4 h-4 text-emerald-600" />
                Shopping Cart
              </span>
              {totalCartUnits > 0 ? (
                <span className="font-mono-num text-xs font-bold text-emerald-700">
                  {totalCartUnits}
                </span>
              ) : (
                <ChevronRight className="w-4 h-4 text-slate-400" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onGoOrders();
              }}
              className="w-full min-h-[48px] px-3 rounded-xl flex items-center justify-between text-sm font-semibold text-slate-800 hover:bg-emerald-50 hover:text-emerald-800"
            >
              <span className="flex items-center gap-3">
                <ClipboardList className="w-4 h-4 text-emerald-600" />
                My Orders
              </span>
              <ChevronRight className="w-4 h-4 text-slate-400" />
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onGoAccount();
              }}
              className="w-full min-h-[48px] px-3 rounded-xl flex items-center justify-between text-sm font-semibold text-slate-800 hover:bg-emerald-50 hover:text-emerald-800"
            >
              <span className="flex items-center gap-3">
                <UserIcon className="w-4 h-4 text-emerald-600" />
                Account &amp; Addresses
              </span>
              <ChevronRight className="w-4 h-4 text-slate-400" />
            </button>
          </div>

          {/* Shop by Category Shortcut List */}
          <div className="space-y-1.5">
            <div className="px-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Categories
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {HOME_CATEGORIES.map((category) => (
                <button
                  key={category}
                  type="button"
                  onClick={() => {
                    onClose();
                    onSelectCategory(category);
                  }}
                  className="min-h-[40px] px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-left text-xs font-medium text-slate-700 hover:border-emerald-300 hover:bg-emerald-50/50 hover:text-emerald-800 line-clamp-1"
                >
                  {category}
                </button>
              ))}
            </div>
          </div>
        </div>

        {user && (
          <div className="p-4 border-t border-slate-100">
            <button
              type="button"
              onClick={() => {
                onClose();
                void logout();
              }}
              className="w-full min-h-[44px] rounded-xl border border-red-200 text-xs font-semibold text-red-600 hover:bg-red-50 flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              Sign Out
            </button>
          </div>
        )}
      </aside>
    </div>
  );
};
