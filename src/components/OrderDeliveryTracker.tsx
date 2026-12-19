import React, { useMemo, useState } from 'react';
import {
  Bike,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  Copy,
  FileCheck2,
  Home,
  KeyRound,
  PackageCheck,
  Phone,
  ShieldCheck,
  Truck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import {
  DEFAULT_ROBOT_UNLOCK_PASSWORD,
  formatTimestamp,
  isOrderDeliveredStatus,
  normalizeOrderStatus,
  type Order,
  type OrderStatus,
  type OrderStatusEvent,
} from '../types';

interface OrderDeliveryTrackerProps {
  order: Order;
  nowMs: number;
  defaultExpanded?: boolean;
}

interface MilestoneConfig {
  key: OrderStatus;
  label: string;
  shortLabel: string;
  description: string;
}

const RX_MILESTONES: MilestoneConfig[] = [
  {
    key: 'placed',
    label: 'Order Placed',
    shortLabel: 'Placed',
    description: 'Order received by Techno Pharmacy',
  },
  {
    key: 'prescription_verified',
    label: 'Rx Verified',
    shortLabel: 'Rx Check',
    description: 'Licensed pharmacist verifies your prescription',
  },
  {
    key: 'packed',
    label: 'Packed',
    shortLabel: 'Packed',
    description: 'Medicines packed and sealed for dispatch',
  },
  {
    key: 'out_for_delivery',
    label: 'Out for Delivery',
    shortLabel: 'On Way',
    description: 'Delivery rider is heading to your address',
  },
  {
    key: 'delivered',
    label: 'Delivered',
    shortLabel: 'Delivered',
    description: 'Handed over and COD payment collected',
  },
];

const OTC_MILESTONES: MilestoneConfig[] = [
  {
    key: 'placed',
    label: 'Order Placed',
    shortLabel: 'Placed',
    description: 'Order received by Techno Pharmacy',
  },
  {
    key: 'packed',
    label: 'Packed',
    shortLabel: 'Packed',
    description: 'Items packed and sealed for dispatch',
  },
  {
    key: 'out_for_delivery',
    label: 'Out for Delivery',
    shortLabel: 'On Way',
    description: 'Delivery rider is heading to your address',
  },
  {
    key: 'delivered',
    label: 'Delivered',
    shortLabel: 'Delivered',
    description: 'Handed over and COD payment collected',
  },
];

export function parseFirestoreTimeMs(ts: unknown): number | null {
  if (!ts) return null;
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isNaN(parsed) ? null : parsed;
  }
  if (typeof ts === 'object' && ts !== null) {
    if ('toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
      return (ts as { toMillis: () => number }).toMillis();
    }
    if ('toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
      return (ts as { toDate: () => Date }).toDate().getTime();
    }
    if ('seconds' in ts && typeof (ts as { seconds: number }).seconds === 'number') {
      const ns =
        'nanoseconds' in ts && typeof (ts as { nanoseconds?: number }).nanoseconds === 'number'
          ? (ts as { nanoseconds: number }).nanoseconds
          : 0;
      return (ts as { seconds: number }).seconds * 1000 + Math.floor(ns / 1_000_000);
    }
  }
  return null;
}

function formatClockTime(ms: number): string {
  return new Date(ms).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatCountdownParts(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, '0')}m`;
  }
  return `${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
}

function formatDurationMinutes(ms: number): string {
  const mins = Math.max(1, Math.round(ms / 60000));
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
}

function findStageTimestampMs(order: Order, status: OrderStatus): number | null {
  const history = Array.isArray(order.statusHistory) ? order.statusHistory : [];
  for (let i = history.length - 1; i >= 0; i--) {
    if (normalizeOrderStatus(history[i]?.status) === status) {
      const parsed = parseFirestoreTimeMs(history[i].at);
      if (parsed !== null) return parsed;
    }
  }
  if (status === 'placed') {
    return parseFirestoreTimeMs(order.createdAt);
  }
  if (normalizeOrderStatus(order.status) === status) {
    return parseFirestoreTimeMs(order.updatedAt);
  }
  return null;
}

interface EtaDetails {
  estimatedArrivalMs: number;
  stageStartedMs: number;
  windowDurationMs: number;
  headline: string;
  subline: string;
  overdue: boolean;
}

function computeEtaDetails(order: Order, nowMs: number): EtaDetails | null {
  const status = normalizeOrderStatus(order.status);
  if (status === 'cancelled' || status === 'rejected' || isOrderDeliveredStatus(order.status)) {
    return null;
  }

  const placedMs = findStageTimestampMs(order, 'placed') ?? nowMs;
  const rxVerifiedMs = findStageTimestampMs(order, 'prescription_verified');
  const packedMs = findStageTimestampMs(order, 'packed');
  const dispatchedMs = findStageTimestampMs(order, 'out_for_delivery');

  const MIN = 60 * 1000;

  let estimatedArrivalMs: number;
  let stageStartedMs: number;
  let windowDurationMs: number;
  let headline: string;
  let subline: string;

  switch (status) {
    case 'prescription_verified': {
      stageStartedMs = rxVerifiedMs ?? parseFirestoreTimeMs(order.updatedAt) ?? placedMs;
      windowDurationMs = 32 * MIN;
      estimatedArrivalMs = Math.max(stageStartedMs + windowDurationMs, placedMs + 38 * MIN);
      headline = 'Prescription approved · Packing next';
      subline = 'Store staff are assembling your medicines before rider handover.';
      break;
    }
    case 'packed': {
      stageStartedMs = packedMs ?? parseFirestoreTimeMs(order.updatedAt) ?? placedMs;
      windowDurationMs = 22 * MIN;
      estimatedArrivalMs = stageStartedMs + windowDurationMs;
      headline = 'Packed & awaiting rider pickup';
      subline = 'Your sealed parcel is in the dispatch rack for the next nearby rider.';
      break;
    }
    case 'out_for_delivery': {
      stageStartedMs = dispatchedMs ?? parseFirestoreTimeMs(order.updatedAt) ?? placedMs;
      windowDurationMs = 15 * MIN;
      estimatedArrivalMs = stageStartedMs + windowDurationMs;
      headline = order.riderName
        ? `${order.riderName} is on the way`
        : 'Rider is on the way';
      subline = `Keep ${order.paymentMethod === 'COD' ? 'exact cash ready for Cash on Delivery' : 'your phone nearby'} upon arrival.`;
      break;
    }
    case 'placed':
    default: {
      stageStartedMs = placedMs;
      windowDurationMs = (order.requiresPrescription ? 45 : 30) * MIN;
      estimatedArrivalMs = stageStartedMs + windowDurationMs;
      headline = order.requiresPrescription
        ? 'Pharmacist Rx review & dispatch'
        : 'Preparing your order at pharmacy';
      subline = order.requiresPrescription
        ? 'Rider will be assigned immediately after Rx verification & packing.'
        : 'A delivery rider will pick up your order once packed.';
      break;
    }
  }

  const remainingMs = estimatedArrivalMs - nowMs;
  return {
    estimatedArrivalMs,
    stageStartedMs,
    windowDurationMs,
    headline,
    subline,
    overdue: remainingMs <= 0,
  };
}

function getMilestoneIcon(key: OrderStatus, className: string) {
  switch (key) {
    case 'placed':
      return <ClipboardCheck className={className} />;
    case 'prescription_verified':
      return <FileCheck2 className={className} />;
    case 'packed':
      return <PackageCheck className={className} />;
    case 'out_for_delivery':
      return <Bike className={className} />;
    case 'delivered':
      return <Home className={className} />;
    default:
      return <ShieldCheck className={className} />;
  }
}

function roleLabel(role: OrderStatusEvent['byRole']): string {
  switch (role) {
    case 'rider':
      return 'Delivery Rider';
    case 'admin':
      return 'Pharmacy Desk';
    case 'customer':
      return 'You';
  }
}

function riderInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'DR';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const OrderDeliveryTracker: React.FC<OrderDeliveryTrackerProps> = ({
  order,
  nowMs,
  defaultExpanded = false,
}) => {
  const [timelineExpanded, setTimelineExpanded] = useState(defaultExpanded);
  const [robotPinCopied, setRobotPinCopied] = useState(false);

  const robotPassword = order.robotPassword || DEFAULT_ROBOT_UNLOCK_PASSWORD;

  const handleCopyRobotPassword = async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(robotPassword);
      } else {
        const tempInput = document.createElement('input');
        tempInput.value = robotPassword;
        document.body.appendChild(tempInput);
        tempInput.select();
        document.execCommand('copy');
        document.body.removeChild(tempInput);
      }
      setRobotPinCopied(true);
      window.setTimeout(() => setRobotPinCopied(false), 2000);
    } catch {
      setRobotPinCopied(false);
    }
  };

  const milestones = order.requiresPrescription ? RX_MILESTONES : OTC_MILESTONES;
  const normalizedStatus = normalizeOrderStatus(order.status);
  const isTerminalNegative = normalizedStatus === 'cancelled' || normalizedStatus === 'rejected';
  const isDelivered = isOrderDeliveredStatus(order.status);

  const activeMilestoneIndex = useMemo(() => {
    const idx = milestones.findIndex((m) => m.key === normalizedStatus);
    return idx >= 0 ? idx : 0;
  }, [milestones, normalizedStatus]);

  const eta = useMemo(() => computeEtaDetails(order, nowMs), [order, nowMs]);

  const progressPercent = useMemo(() => {
    if (isTerminalNegative) return 0;
    if (isDelivered) return 100;
    if (activeMilestoneIndex < 0) return 0;
    const stepRatio = activeMilestoneIndex / (milestones.length - 1);
    let subProgress = 0;
    if (eta && activeMilestoneIndex < milestones.length - 1) {
      const elapsed = Math.max(0, nowMs - eta.stageStartedMs);
      const frac = Math.min(0.75, elapsed / Math.max(1, eta.windowDurationMs));
      subProgress = frac * (1 / (milestones.length - 1));
    }
    return Math.min(98, Math.max(8, Math.round((stepRatio + subProgress) * 100)));
  }, [isTerminalNegative, isDelivered, activeMilestoneIndex, milestones.length, eta, nowMs]);

  const sortedHistory = useMemo(() => {
    const list = Array.isArray(order.statusHistory) ? [...order.statusHistory] : [];
    return list.reverse();
  }, [order.statusHistory]);

  const latestRiderOrDispatchUpdate = useMemo(() => {
    for (const evt of sortedHistory) {
      const evtStatus = normalizeOrderStatus(evt.status);
      if (evt.byRole === 'rider' || evtStatus === 'out_for_delivery' || evtStatus === 'delivered') {
        return evt;
      }
    }
    return sortedHistory[0] || null;
  }, [sortedHistory]);

  const placedMs = findStageTimestampMs(order, 'placed');
  const deliveredMs = isDelivered ? findStageTimestampMs(order, 'delivered') : null;

  if (isTerminalNegative) {
    return (
      <div className="space-y-3">
        <div className="rounded-xl bg-red-50 border border-red-200 p-3.5 flex items-start gap-2.5 text-xs text-red-900">
          <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">
              {normalizedStatus === 'rejected' ? 'Order Rejected: ' : 'Order Cancelled: '}
            </span>
            {order.prescriptionNote ||
              order.statusHistory?.[order.statusHistory.length - 1]?.note ||
              'Stock has been returned to inventory.'}
          </div>
        </div>

        {sortedHistory.length > 0 && (
          <div>
            <button
              type="button"
              aria-expanded={timelineExpanded}
              onClick={() => setTimelineExpanded((v) => !v)}
              className="min-h-[40px] inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
            >
              {timelineExpanded ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
              <span>Status Updates ({sortedHistory.length})</span>
            </button>
            {timelineExpanded && (
              <ol className="mt-2 space-y-2 border-t border-slate-100 pt-3">
                {sortedHistory.map((evt, i) => (
                  <li key={`${evt.status}-${evt.at}-${i}`} className="flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-800">{evt.note}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {roleLabel(evt.byRole)}
                      </div>
                    </div>
                    <time className="text-[11px] text-slate-500 font-mono-num whitespace-nowrap shrink-0">
                      {formatTimestamp(evt.at)}
                    </time>
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}
      </div>
    );
  }

  const remainingMs = eta ? eta.estimatedArrivalMs - nowMs : 0;

  return (
    <div className="space-y-4">
      {/* 1. Estimated Arrival Countdown / Completion Banner */}
      {isDelivered ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2.5 text-emerald-950 font-semibold">
            <UserCheck className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>
              Delivered {deliveredMs ? `on ${formatTimestamp(deliveredMs)}` : 'successfully'}
            </span>
          </div>
          {placedMs && deliveredMs && deliveredMs > placedMs && (
            <span className="text-emerald-800 font-mono-num">
              Fulfilled in {formatDurationMinutes(deliveredMs - placedMs)}
            </span>
          )}
        </div>
      ) : eta ? (
        <div
          className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            normalizedStatus === 'out_for_delivery'
              ? 'border-emerald-200 bg-emerald-50/70'
              : 'border-slate-200 bg-slate-50/80'
          }`}
        >
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                normalizedStatus === 'out_for_delivery'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-white border border-slate-200 text-emerald-700'
              }`}
            >
              {normalizedStatus === 'out_for_delivery' ? (
                <Bike className="w-5 h-5" />
              ) : (
                <Clock className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center flex-wrap gap-x-2 text-xs text-slate-500">
                <span className="font-semibold text-emerald-800">Estimated Arrival</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num">
                  {eta.overdue ? 'Arriving shortly' : `By ${formatClockTime(eta.estimatedArrivalMs)}`}
                </span>
              </div>
              <div className="text-sm font-bold text-slate-900 mt-0.5">{eta.headline}</div>
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{eta.subline}</p>
            </div>
          </div>

          <div className="sm:text-right shrink-0 pl-[52px] sm:pl-0">
            <div className="text-[11px] font-medium text-slate-500">
              {eta.overdue ? 'Arrival status' : 'Arriving in'}
            </div>
            <div
              aria-live="polite"
              className={`text-xl sm:text-2xl font-bold font-mono-num tracking-tight ${
                normalizedStatus === 'out_for_delivery' ? 'text-emerald-700' : 'text-slate-900'
              }`}
            >
              {eta.overdue ? 'Any moment' : formatCountdownParts(remainingMs)}
            </div>
          </div>
        </div>
      ) : null}

      {/* 1B. Delivery OTP Verification Card */}
      {(order.deliveryOtp || isDelivered) && (
        (() => {
          const isOtpVerified = isDelivered;
          return (
            <div
              className={`rounded-xl border p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                isOtpVerified
                  ? 'border-emerald-200 bg-emerald-50/50'
                  : 'border-amber-200 bg-amber-50/70'
              }`}
            >
              <div className="flex items-start gap-3 min-w-0">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    isOtpVerified
                      ? 'bg-emerald-600 text-white'
                      : 'bg-amber-600 text-white'
                  }`}
                >
                  {isOtpVerified ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : (
                    <ShieldCheck className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center flex-wrap gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-900">
                      Delivery OTP
                    </span>
                    {isOtpVerified && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                        Verified &amp; Delivered
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 mt-0.5 leading-snug">
                    {isOtpVerified
                      ? 'Rider handover confirmed with delivery verification.'
                      : 'Share this OTP with the rider upon delivery.'}
                  </p>
                </div>
              </div>

              {order.deliveryOtp && (
                <div className="pl-12 sm:pl-0 shrink-0">
                  <div
                    aria-label={`Delivery OTP ${order.deliveryOtp}`}
                    className={`inline-flex items-center justify-center rounded-xl border px-4 py-2 font-mono-num text-lg sm:text-xl font-extrabold tracking-[0.25em] ${
                      isOtpVerified
                        ? 'border-emerald-200 bg-white text-emerald-800'
                        : 'border-amber-300 bg-white text-slate-950 shadow-2xs'
                    }`}
                  >
                    {order.deliveryOtp}
                  </div>
                </div>
              )}
            </div>
          );
        })()
      )}

      {/* 1C. Robot Unlock Password Card */}
      <div className="rounded-xl border border-emerald-300 bg-emerald-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0">
            <KeyRound className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold uppercase tracking-wider text-emerald-950">
              Robot Unlock Password
            </div>
            <p className="text-xs text-emerald-900 mt-1 leading-snug">
              Enter this PIN on the delivery robot keypad to unlock your medicine compartment.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 pl-[52px] sm:pl-0 shrink-0">
          <div
            aria-label={`Robot Unlock Password ${robotPassword}`}
            className="inline-flex items-center justify-center rounded-xl border-2 border-emerald-300 bg-white px-4 py-2 font-mono-num text-2xl sm:text-3xl font-extrabold tracking-[0.28em] text-slate-950 select-all"
          >
            {robotPassword}
          </div>
          <button
            type="button"
            onClick={() => void handleCopyRobotPassword()}
            aria-label={robotPinCopied ? 'Robot unlock password copied' : 'Copy robot unlock password'}
            className="min-h-[48px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
          >
            {robotPinCopied ? (
              <>
                <Check className="w-4 h-4" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* 2. Visual Delivery Progress Track */}
      <div className="pt-1">
        <div
          role="progressbar"
          aria-label={`Delivery progress for order ${order.orderNumber}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progressPercent}
          className="relative"
        >
          {/* Connector track behind milestone circles */}
          <div className="hidden sm:block absolute top-4 left-[8%] right-[8%] h-1 bg-slate-200 rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-600 origin-left transition-transform duration-300 motion-reduce:transition-none"
              style={{ transform: `scaleX(${progressPercent / 100})` }}
            />
          </div>

          {/* Mobile compact bar above steps */}
          <div className="sm:hidden h-1.5 w-full bg-slate-200 rounded-full overflow-hidden mb-3">
            <div
              className="h-full bg-emerald-600 origin-left transition-transform duration-300 motion-reduce:transition-none"
              style={{ transform: `scaleX(${progressPercent / 100})` }}
            />
          </div>

          <div
            className={`grid gap-2 ${
              milestones.length === 5 ? 'grid-cols-5' : 'grid-cols-4'
            }`}
          >
            {milestones.map((step, idx) => {
              const isCompleted =
                isDelivered || (activeMilestoneIndex >= 0 && idx < activeMilestoneIndex);
              const isCurrent = !isDelivered && idx === activeMilestoneIndex;
              const reachedAtMs = findStageTimestampMs(order, step.key);

              return (
                <div
                  key={step.key}
                  className="relative flex flex-col items-center text-center min-w-0"
                >
                  <div
                    className={`relative z-10 w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
                      isCompleted
                        ? 'bg-emerald-600 text-white'
                        : isCurrent
                          ? 'bg-white border-2 border-emerald-600 text-emerald-700 ring-4 ring-emerald-50'
                          : 'bg-white border border-slate-300 text-slate-400'
                    }`}
                    title={step.description}
                  >
                    {isCompleted ? (
                      <Check className="w-4 h-4 stroke-[2.5]" />
                    ) : (
                      getMilestoneIcon(step.key, 'w-4 h-4')
                    )}
                  </div>

                  <div
                    className={`mt-2 text-[11px] sm:text-xs font-semibold leading-tight break-words w-full ${
                      isCompleted || isCurrent ? 'text-slate-900' : 'text-slate-400'
                    }`}
                  >
                    <span className="sm:hidden">{step.shortLabel}</span>
                    <span className="hidden sm:inline">{step.label}</span>
                  </div>

                  <div className="mt-0.5 text-[10px] text-slate-500 font-mono-num min-h-[14px]">
                    {reachedAtMs !== null
                      ? formatClockTime(reachedAtMs)
                      : isCurrent
                        ? 'In progress'
                        : ''}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 3. Delivery Rider Status & Updates */}
      <div className="border-t border-slate-100 pt-3.5 space-y-3">
        {order.riderId ? (
          <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
                {riderInitials(order.riderName || 'Rider')}
              </div>
              <div className="min-w-0">
                <div className="flex items-center flex-wrap gap-x-2 text-xs text-emerald-800">
                  <span className="font-semibold">Delivery Rider Assigned</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {isDelivered
                      ? 'Delivery completed'
                      : 'Active on route'}
                  </span>
                </div>
                <div className="text-sm font-bold text-slate-900 truncate mt-0.5">
                  {order.riderName || 'Assigned Pharmacy Rider'}
                </div>
                {latestRiderOrDispatchUpdate && (
                  <div className="text-xs text-slate-700 mt-0.5">
                    {latestRiderOrDispatchUpdate.note}
                  </div>
                )}
              </div>
            </div>

            {order.riderPhone && (
              <a
                href={`tel:${order.riderPhone}`}
                className="min-h-[44px] px-4 rounded-xl bg-white border border-emerald-300 hover:bg-emerald-50 text-xs font-semibold text-emerald-800 inline-flex items-center justify-center gap-1.5 font-mono-num shrink-0 whitespace-nowrap transition-colors"
              >
                <Phone className="w-3.5 h-3.5 text-emerald-700" />
                <span>Call {order.riderPhone}</span>
              </a>
            )}
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3 text-xs text-slate-600 bg-slate-50 border border-slate-200/80 rounded-xl px-3.5 py-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <Truck className="w-4 h-4 text-slate-500 shrink-0" />
              <span className="truncate">
                {isDelivered
                  ? 'Delivery completed · Handed over by pharmacy delivery team'
                  : normalizedStatus === 'out_for_delivery'
                    ? 'Rider is on the way with your order'
                    : normalizedStatus === 'packed'
                      ? 'Rider assignment in progress · Ready for dispatch'
                      : 'Rider status: Pending pharmacy packing before rider pickup'}
              </span>
            </div>
            {latestRiderOrDispatchUpdate && (
              <span className="hidden sm:inline text-[11px] text-slate-500 font-mono-num shrink-0">
                {formatClockTime(
                  parseFirestoreTimeMs(latestRiderOrDispatchUpdate.at) ?? nowMs
                )}
              </span>
            )}
          </div>
        )}

        {/* Expandable Chronological Delivery & Rider Status Updates */}
        {sortedHistory.length > 0 && (
          <div>
            <button
              type="button"
              aria-expanded={timelineExpanded}
              onClick={() => setTimelineExpanded((v) => !v)}
              className="min-h-[40px] inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
            >
              {timelineExpanded ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
              <span>
                {timelineExpanded
                  ? `Hide Delivery Updates (${sortedHistory.length})`
                  : `View Delivery Updates (${sortedHistory.length})`}
              </span>
            </button>

            {timelineExpanded && (
              <ol className="mt-2 divide-y divide-slate-100 border-t border-slate-100">
                {sortedHistory.map((evt, idx) => {
                  const isLatest = idx === 0;
                  return (
                    <li
                      key={`${evt.status}-${evt.at}-${idx}`}
                      className="py-2.5 flex items-start justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div
                          className={`leading-snug ${
                            isLatest ? 'text-slate-900 font-semibold' : 'text-slate-700 font-medium'
                          }`}
                        >
                          {evt.note}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {roleLabel(evt.byRole)}
                        </div>
                      </div>
                      <time className="text-[11px] text-slate-500 font-mono-num whitespace-nowrap shrink-0">
                        {formatTimestamp(evt.at)}
                      </time>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
