import { getAttendanceWindowState } from '../../shared/attendance';
import {
  resolveEffectiveClassStatus,
  type EffectiveClassStatus,
} from '../../shared/classSchedule';
import type { StatusTone } from '../components/ui/StatusBadge';
import type { AttendanceRecord, ClassRecord } from '../types/programme';

export type ClassBoxVisualState =
  | 'live_open'
  | 'live_closed'
  | 'upcoming'
  | 'finished_present'
  | 'finished_absent'
  | 'finished_purple'
  | 'cancelled';

export interface ClassCardVisualTheme {
  visualState: ClassBoxVisualState;
  effectiveStatus: EffectiveClassStatus;
  windowOpen: boolean;
  isOnline: boolean;
  cardClassName: string;
  sidebarClassName: string;
  accentTextClassName: string;
  innerPanelClassName: string;
  statusLabel: string;
  statusTone: StatusTone;
}

export function getClassCardVisualTheme(
  cls: ClassRecord,
  attendanceRecord?: AttendanceRecord | null,
  nowMs: number = Date.now()
): ClassCardVisualTheme {
  const effectiveStatus = resolveEffectiveClassStatus(cls, nowMs);
  const windowInfo = getAttendanceWindowState(cls, nowMs);
  const windowOpen = windowInfo.state === 'open';
  const isOnline =
    cls.attendanceType === 'online' || cls.deliveryMode === 'virtual';

  if (effectiveStatus === 'cancelled') {
    return {
      visualState: 'cancelled',
      effectiveStatus,
      windowOpen: false,
      isOnline,
      cardClassName: 'border-2 webdev-box-cancelled text-white shadow-sm',
      sidebarClassName: 'bg-[#FDA4AF]',
      accentTextClassName: 'text-rose-100',
      innerPanelClassName: 'border border-white/25 bg-black/25 text-white',
      statusLabel: 'Cancelled',
      statusTone: 'danger',
    };
  }

  // Personal attendance result takes clear visual precedence with full colors & gradients
  if (attendanceRecord?.status === 'present') {
    const isFinished = effectiveStatus === 'completed';
    const baseLabel = attendanceRecord.excusedCorrection
      ? 'Present (Excused)'
      : 'Present';
    const statusLabel = isFinished
      ? isOnline
        ? `Finished · Online · ${baseLabel}`
        : `Finished · ${baseLabel}`
      : isOnline
        ? `Online · ${baseLabel}`
        : baseLabel;

    return {
      visualState: 'finished_present',
      effectiveStatus,
      windowOpen,
      isOnline,
      cardClassName: isOnline
        ? 'border-2 webdev-box-online-present text-white shadow-md'
        : 'border-2 webdev-box-present text-white shadow-md',
      sidebarClassName: isFinished
        ? 'webdev-sidebar-finished-present'
        : isOnline
          ? 'bg-[#38BDF8]'
          : 'bg-[#BBF7D0]',
      accentTextClassName: 'text-emerald-100',
      innerPanelClassName: 'border border-white/25 bg-black/20 text-white',
      statusLabel,
      statusTone: 'success',
    };
  }

  if (attendanceRecord?.status === 'absent') {
    const statusLabel = isOnline ? 'Online · Absent' : 'Absent';
    return {
      visualState: 'finished_absent',
      effectiveStatus,
      windowOpen: false,
      isOnline,
      cardClassName: isOnline
        ? 'border-2 webdev-box-online-absent text-white shadow-md'
        : 'border-2 webdev-box-absent text-white shadow-md',
      sidebarClassName: isOnline ? 'bg-[#60A5FA]' : 'bg-[#FECACA]',
      accentTextClassName: 'text-rose-100',
      innerPanelClassName: 'border border-white/25 bg-black/25 text-white',
      statusLabel,
      statusTone: 'danger',
    };
  }

  // Going on right now / window open (unmarked)
  if (effectiveStatus === 'in_progress' || windowOpen) {
    if (windowOpen) {
      return {
        visualState: 'live_open',
        effectiveStatus,
        windowOpen: true,
        isOnline,
        cardClassName: isOnline
          ? 'border-2 webdev-box-live-online text-white shadow-md'
          : 'border-2 webdev-box-live-green text-white shadow-md',
        sidebarClassName: isOnline ? 'bg-[#6EE7B7]' : 'bg-[#DCFCE7]',
        accentTextClassName: 'text-emerald-100',
        innerPanelClassName: 'border border-white/25 bg-black/20 text-white',
        statusLabel: isOnline
          ? 'Live · Online · Open'
          : 'Live · Attendance Open',
        statusTone: 'success',
      };
    }

    return {
      visualState: 'live_closed',
      effectiveStatus,
      windowOpen: false,
      isOnline,
      cardClassName: 'border-2 webdev-box-live-closed text-white shadow-md',
      sidebarClassName: 'bg-[#E9D5FF]',
      accentTextClassName: 'text-purple-100',
      innerPanelClassName: 'border border-white/25 bg-black/20 text-white',
      statusLabel: isOnline
        ? 'Live Online · Window Closed'
        : 'In Progress · Closed',
      statusTone: 'purple',
    };
  }

  // Coming up (Online = Blue, Physical = Deep Sky-Blue)
  if (effectiveStatus === 'upcoming' || effectiveStatus === 'rescheduled') {
    const label =
      effectiveStatus === 'rescheduled'
        ? isOnline
          ? 'Online · Rescheduled'
          : 'Rescheduled'
        : isOnline
          ? 'Online · Coming Up'
          : 'Coming Up';

    return {
      visualState: 'upcoming',
      effectiveStatus,
      windowOpen: false,
      isOnline,
      cardClassName: isOnline
        ? 'border-2 webdev-box-online text-white shadow-sm'
        : 'border-2 webdev-box-upcoming text-white shadow-sm',
      sidebarClassName: isOnline ? 'bg-[#BFDBFE]' : 'bg-[#BAE6FD]',
      accentTextClassName: 'text-blue-100',
      innerPanelClassName: 'border border-white/25 bg-black/20 text-white',
      statusLabel: label,
      statusTone: effectiveStatus === 'rescheduled' ? 'warning' : 'info',
    };
  }

  // Finished with no student attendance record (Teacher view or unrecorded completed session -> Purple / Blue+Purple)
  return {
    visualState: 'finished_purple',
    effectiveStatus,
    windowOpen: false,
    isOnline,
    cardClassName: isOnline
      ? 'border-2 webdev-box-online-finished text-white shadow-sm'
      : 'border-2 webdev-box-finished text-white shadow-sm',
    sidebarClassName: isOnline ? 'bg-[#93C5FD]' : 'bg-[#D8B4FE]',
    accentTextClassName: 'text-purple-100',
    innerPanelClassName: 'border border-white/25 bg-black/20 text-white',
    statusLabel: isOnline ? 'Finished · Online' : 'Finished',
    statusTone: 'purple',
  };
}
