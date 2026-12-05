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
  | 'cancelled';

export interface ClassCardVisualTheme {
  visualState: ClassBoxVisualState;
  effectiveStatus: EffectiveClassStatus;
  windowOpen: boolean;
  cardClassName: string;
  sidebarClassName: string;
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

  if (effectiveStatus === 'cancelled') {
    return {
      visualState: 'cancelled',
      effectiveStatus,
      windowOpen: false,
      cardClassName: 'border-2 border-[#FCA5A5] bg-[#FEF2F2]/75',
      sidebarClassName: 'bg-[#DC2626]',
      statusLabel: 'Cancelled',
      statusTone: 'danger',
    };
  }

  // Going on right now (or check-in window currently active)
  if (effectiveStatus === 'in_progress' || windowOpen) {
    if (windowOpen) {
      return {
        visualState: 'live_open',
        effectiveStatus,
        windowOpen: true,
        cardClassName: 'border-2 animate-webdev-live-green',
        sidebarClassName: 'bg-[#16A34A]',
        statusLabel: 'Live · Attendance Open',
        statusTone: 'success',
      };
    }

    return {
      visualState: 'live_closed',
      effectiveStatus,
      windowOpen: false,
      cardClassName: 'border-2 border-[#A855F7] bg-[#FAF5FF]',
      sidebarClassName: 'bg-[#9333EA]',
      statusLabel: 'In Progress · Check-in Closed',
      statusTone: 'purple',
    };
  }

  // Coming up (scheduled / rescheduled before start & window not open yet)
  if (effectiveStatus === 'upcoming' || effectiveStatus === 'rescheduled') {
    return {
      visualState: 'upcoming',
      effectiveStatus,
      windowOpen: false,
      cardClassName: 'border-2 border-[#60A5FA] bg-[#EFF6FF]/75',
      sidebarClassName: 'bg-[#2563EB]',
      statusLabel: effectiveStatus === 'rescheduled' ? 'Rescheduled' : 'Coming Up',
      statusTone: effectiveStatus === 'rescheduled' ? 'warning' : 'info',
    };
  }

  // Finished: half-red/half-green sidebar if student was Present; red box if Absent or teacher overview
  if (attendanceRecord?.status === 'present') {
    return {
      visualState: 'finished_present',
      effectiveStatus,
      windowOpen: false,
      cardClassName: 'border-2 border-[#86EFAC] bg-white',
      sidebarClassName: 'webdev-sidebar-finished-present',
      statusLabel: attendanceRecord.excusedCorrection
        ? 'Finished · Present (Excused)'
        : 'Finished · Present',
      statusTone: 'success',
    };
  }

  return {
    visualState: 'finished_absent',
    effectiveStatus,
    windowOpen: false,
    cardClassName: 'border-2 border-[#F87171] bg-[#FEF2F2]/80',
    sidebarClassName: 'bg-[#DC2626]',
    statusLabel: attendanceRecord?.status === 'absent' ? 'Finished · Absent' : 'Finished',
    statusTone: 'danger',
  };
}
