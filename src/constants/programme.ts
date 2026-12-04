export const PROGRAMME_BRAND = {
  name: 'WEBDEV',
  fullTitle: 'Web Development Skill Acquisition Programme',
  logoSrc: '/web.webp',
  logoAlt: 'WEBDEV symbol logo',
  maxTeacherAccounts: 3,
} as const;

export const PUBLIC_NAV_LINKS = [
  { label: 'Overview', href: '/#overview' },
  { label: 'About', href: '/about' },
  { label: 'Features', href: '/#features' },
  { label: 'How It Works', href: '/#how-it-works' },
  { label: 'Sign In', href: '/login' },
] as const;

export const STUDENT_NAV_ITEMS = [
  { label: 'Home', to: '/student', icon: 'layout-dashboard' },
  { label: 'My Classes', to: '/student/classes', icon: 'calendar' },
  { label: 'My Attendance', to: '/student/attendance', icon: 'check-square' },
  { label: 'Announcements', to: '/student/announcements', icon: 'megaphone' },
  { label: 'Notifications', to: '/student/notifications', icon: 'bell' },
  { label: 'My Profile', to: '/student/profile', icon: 'user' },
] as const;

export const TEACHER_NAV_ITEMS = [
  { label: 'Overview', to: '/teacher', icon: 'layout-dashboard' },
  { label: 'Participants', to: '/teacher/participants', icon: 'users' },
  { label: 'Classes', to: '/teacher/classes', icon: 'calendar' },
  { label: 'Attendance', to: '/teacher/attendance', icon: 'clipboard-check' },
  { label: 'Announcements', to: '/teacher/announcements', icon: 'megaphone' },
  { label: 'Notifications', to: '/teacher/notifications', icon: 'bell' },
  { label: 'Reports', to: '/teacher/reports', icon: 'bar-chart-3' },
  { label: 'Settings', to: '/teacher/settings', icon: 'settings' },
] as const;
