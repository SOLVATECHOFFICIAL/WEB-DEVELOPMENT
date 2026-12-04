import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import writeXlsxFile, {
  type Sheet,
  type SheetData,
} from 'write-excel-file/browser';
import {
  resolveTrackTitle,
  type AttendanceReportPayload,
  type ReportFilters,
} from '../../shared/attendanceAnalytics';
import {
  PROGRAMME_TIMEZONE,
  PROGRAMME_TIMEZONE_LABEL,
  formatLagosDateDisplay,
} from '../../shared/classSchedule';

const INSTITUTION_NAME = 'WEBDEV — Web Development Skill Acquisition Programme';

/**
 * Neutralizes spreadsheet formula injection (CSV / Excel DDE payloads)
 * whenever a cell starts with =, +, -, @, tab, or carriage return.
 */
export function sanitizeSpreadsheetCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value).replace(/\r\n/g, ' ').replace(/[\r\n]/g, ' ');
  if (/^[=+\-@\t]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const safe = sanitizeSpreadsheetCell(value);
  if (/[",\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function formatGeneratedAtWat(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return `${new Intl.DateTimeFormat('en-NG', {
    timeZone: PROGRAMME_TIMEZONE,
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(ms))} (${PROGRAMME_TIMEZONE_LABEL})`;
}

export function describeActiveReportFilters(
  filters: ReportFilters,
  report: AttendanceReportPayload,
  viewerMode: 'admin' | 'teacher' | 'student'
): string[] {
  const parts: string[] = [];

  if (viewerMode === 'student') {
    parts.push('Scope: Personal Attendance Report');
  } else if (report.scope === 'assigned') {
    parts.push('Scope: My Assigned Classes');
  } else {
    parts.push('Scope: Institution-Wide');
  }

  if (filters.startDate || filters.endDate) {
    parts.push(
      `Date Range: ${filters.startDate || 'Start'} to ${filters.endDate || 'Present'}`
    );
  } else if (filters.period && filters.period !== 'all') {
    const labelMap: Record<string, string> = {
      daily: 'Daily (Today)',
      weekly: 'Last 7 Days',
      monthly: 'Current Month',
      semester: 'Current Semester',
    };
    parts.push(`Period: ${labelMap[filters.period] || filters.period}`);
  } else {
    parts.push('Period: All Dates');
  }

  if (filters.trackId && filters.trackId !== 'ALL') {
    parts.push(`Subject/Track: ${resolveTrackTitle(filters.trackId)}`);
  }

  if (filters.classId && filters.classId !== 'ALL') {
    const cls = report.filterOptions.classes.find((c) => c.id === filters.classId);
    parts.push(`Class: ${cls?.label || filters.classId}`);
  }

  if (viewerMode !== 'student' && filters.departmentId && filters.departmentId !== 'ALL') {
    const dept = report.filterOptions.departments.find(
      (d) => d.id === filters.departmentId
    );
    parts.push(`Department: ${dept?.label || filters.departmentId}`);
  }

  if (viewerMode !== 'student' && filters.studentUid && filters.studentUid !== 'ALL') {
    const student = report.filterOptions.students.find(
      (s) => s.uid === filters.studentUid
    );
    parts.push(`Student: ${student?.label || filters.studentUid}`);
  }

  if (
    viewerMode === 'admin' &&
    report.scope === 'all' &&
    filters.teacherUid &&
    filters.teacherUid !== 'ALL'
  ) {
    const teacher = report.filterOptions.teachers.find(
      (t) => t.uid === filters.teacherUid
    );
    parts.push(`Instructor: ${teacher?.label || filters.teacherUid}`);
  }

  if (filters.status && filters.status !== 'all') {
    parts.push(`Status: ${filters.status.toUpperCase()}`);
  }

  return parts;
}

function buildFileSlug(prefix: string): string {
  const datePart = new Date().toISOString().slice(0, 10);
  return `${prefix}-${datePart}`;
}

function triggerBrowserBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatVerificationLabel(method: string): string {
  switch (method) {
    case 'gps':
      return 'GPS Location';
    case 'online_code':
      return '12-Char Code';
    case 'teacher_excused':
      return 'Excused (Instructor)';
    case 'auto_absent':
      return 'Window Closed';
    case 'pending_absent':
      return 'Closed (No Check-In)';
    default:
      return 'Recorded';
  }
}

export interface ExportReportOptions {
  report: AttendanceReportPayload;
  reportTitle: string;
  viewerMode: 'admin' | 'teacher' | 'student';
  studentLabel?: string;
}

export function exportAttendanceReportCsv(options: ExportReportOptions): void {
  const { report, reportTitle, viewerMode, studentLabel } = options;
  const filtersSummary = describeActiveReportFilters(
    report.appliedFilters,
    report,
    viewerMode
  );
  const generatedLabel = formatGeneratedAtWat(report.generatedAt);

  const lines: Array<Array<string | number>> = [
    [INSTITUTION_NAME],
    [reportTitle],
    ['Generated At', generatedLabel],
    ...(studentLabel ? [['Participant', studentLabel]] : []),
    ['Active Filters', filtersSummary.join(' | ')],
    [],
    ['ATTENDANCE SUMMARY'],
    ['Metric', 'Value'],
    ['Overall Attendance Percentage', `${report.overview.attendancePercentage}%`],
    ['Present Sessions', report.overview.presentCount],
    ['Absent Sessions', report.overview.absentCount],
    ['Excused Absences (Included in Present)', report.overview.excusedCount],
    ['Eligible Attendance Sessions', report.overview.eligibleSessions],
    ['Total Non-Cancelled Classes', report.overview.totalClasses],
  ];

  if (viewerMode !== 'student') {
    lines.push(
      ['Approved Students', report.overview.approvedStudents],
      ['Total Registered Students', report.overview.totalRegisteredStudents],
      ['Registered Teachers', report.overview.totalTeachers],
      ['Total Attendance Sessions', report.overview.totalAttendanceSessions],
      ['Total Database Attendance Records', report.overview.totalAttendanceRecords]
    );
  }

  if (viewerMode !== 'student' && report.byStudent.length > 0) {
    lines.push(
      [],
      ['PARTICIPANT ATTENDANCE SUMMARY'],
      ['Student Name', 'Student ID', 'Department', 'Programme', 'Present', 'Absent', 'Excused', 'Eligible', 'Rate (%)', 'Flag'],
      ...report.byStudent.map((row) => [
        row.fullName,
        row.studentId,
        row.departmentName,
        row.programmeName,
        row.present,
        row.absent,
        row.excused,
        row.eligible,
        `${row.rate}%`,
        row.frequentAbsences
          ? 'Frequent Absences'
          : row.lowAttendance
            ? 'Low Attendance'
            : 'On Track',
      ])
    );
  }

  if (report.bySubject.length > 0) {
    lines.push(
      [],
      ['SUBJECT / TRACK BREAKDOWN'],
      ['Subject / Track', 'Classes', 'Present', 'Absent', 'Excused', 'Eligible', 'Rate (%)'],
      ...report.bySubject.map((row) => [
        row.trackTitle,
        row.classCount,
        row.present,
        row.absent,
        row.excused,
        row.eligible,
        `${row.rate}%`,
      ])
    );
  }

  if (report.byClass.length > 0) {
    lines.push(
      [],
      ['CLASS PERFORMANCE BREAKDOWN'],
      ['Class Title', 'Date', 'Mode', 'Subject / Track', 'Instructor', 'Present', 'Absent', 'Excused', 'Eligible', 'Rate (%)'],
      ...report.byClass.map((row) => [
        row.title,
        row.scheduledDate,
        row.attendanceType === 'online' ? 'Online' : 'Physical',
        row.trackTitle,
        row.instructorName,
        row.present,
        row.absent,
        row.excused,
        row.eligible,
        `${row.rate}%`,
      ])
    );
  }

  lines.push(
    [],
    ['DETAILED ATTENDANCE RECORDS'],
    viewerMode === 'student'
      ? ['Date', 'Class', 'Subject / Track', 'Mode', 'Status', 'Excused', 'Verification', 'Excuse Note']
      : ['Date', 'Class', 'Subject / Track', 'Student', 'Student ID', 'Department', 'Status', 'Excused', 'Verification', 'Excuse Note'],
    ...report.records.map((rec) =>
      viewerMode === 'student'
        ? [
            rec.classDate,
            rec.classTitle,
            rec.trackTitle,
            rec.attendanceType === 'online' ? 'Online' : 'Physical',
            rec.status === 'present' ? 'Present' : 'Absent',
            rec.excusedCorrection ? 'Yes' : 'No',
            formatVerificationLabel(rec.verificationMethod),
            rec.correctionReason || '',
          ]
        : [
            rec.classDate,
            rec.classTitle,
            rec.trackTitle,
            rec.studentName,
            rec.studentId,
            rec.departmentName,
            rec.status === 'present' ? 'Present' : 'Absent',
            rec.excusedCorrection ? 'Yes' : 'No',
            formatVerificationLabel(rec.verificationMethod),
            rec.correctionReason || '',
          ]
    )
  );

  const csvBody =
    '\uFEFF' + lines.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
  const blob = new Blob([csvBody], { type: 'text/csv;charset=utf-8;' });
  triggerBrowserBlobDownload(
    blob,
    `${buildFileSlug(viewerMode === 'student' ? 'webdev-my-attendance' : 'webdev-attendance-report')}.csv`
  );
}

function xlsxHeaderCell(text: string) {
  return {
    value: sanitizeSpreadsheetCell(text),
    fontWeight: 'bold' as const,
    backgroundColor: '#EFF6FF',
    textColor: '#102A43',
  };
}

function xlsxTextCell(value: string | number | boolean | null | undefined) {
  return {
    value: sanitizeSpreadsheetCell(value),
  };
}

function xlsxNumCell(value: number) {
  return {
    value,
    type: Number,
  };
}

export async function exportAttendanceReportXlsx(
  options: ExportReportOptions
): Promise<void> {
  const { report, reportTitle, viewerMode, studentLabel } = options;
  const filtersSummary = describeActiveReportFilters(
    report.appliedFilters,
    report,
    viewerMode
  );
  const generatedLabel = formatGeneratedAtWat(report.generatedAt);

  const overviewData: SheetData = [
    [{ value: INSTITUTION_NAME, fontWeight: 'bold', textColor: '#102A43' }],
    [
      {
        value: sanitizeSpreadsheetCell(reportTitle),
        fontWeight: 'bold',
        textColor: '#2563EB',
      },
    ],
    [xlsxTextCell('Generated At'), xlsxTextCell(generatedLabel)],
    ...(studentLabel ? [[xlsxTextCell('Participant'), xlsxTextCell(studentLabel)]] : []),
    [xlsxTextCell('Active Filters'), xlsxTextCell(filtersSummary.join(' | '))],
    [],
    [xlsxHeaderCell('Summary Metric'), xlsxHeaderCell('Value')],
    [xlsxTextCell('Overall Attendance Rate'), xlsxTextCell(`${report.overview.attendancePercentage}%`)],
    [xlsxTextCell('Present Sessions'), xlsxNumCell(report.overview.presentCount)],
    [xlsxTextCell('Absent Sessions'), xlsxNumCell(report.overview.absentCount)],
    [xlsxTextCell('Excused Absences (Included in Present)'), xlsxNumCell(report.overview.excusedCount)],
    [xlsxTextCell('Eligible Sessions'), xlsxNumCell(report.overview.eligibleSessions)],
    [xlsxTextCell('Total Classes (Active)'), xlsxNumCell(report.overview.totalClasses)],
  ];

  if (viewerMode !== 'student') {
    overviewData.push(
      [xlsxTextCell('Approved Students'), xlsxNumCell(report.overview.approvedStudents)],
      [xlsxTextCell('Total Registered Students'), xlsxNumCell(report.overview.totalRegisteredStudents)],
      [xlsxTextCell('Registered Teachers'), xlsxNumCell(report.overview.totalTeachers)],
      [xlsxTextCell('Attendance Sessions'), xlsxNumCell(report.overview.totalAttendanceSessions)],
      [xlsxTextCell('Attendance Records in DB'), xlsxNumCell(report.overview.totalAttendanceRecords)]
    );
  }

  const classSheetData: SheetData = [
    [
      xlsxHeaderCell('Class Title'),
      xlsxHeaderCell('Date'),
      xlsxHeaderCell('Time (WAT)'),
      xlsxHeaderCell('Mode'),
      xlsxHeaderCell('Subject / Track'),
      xlsxHeaderCell('Instructor'),
      xlsxHeaderCell('Present'),
      xlsxHeaderCell('Absent'),
      xlsxHeaderCell('Excused'),
      xlsxHeaderCell('Eligible'),
      xlsxHeaderCell('Rate (%)'),
    ],
    ...report.byClass.map((row) => [
      xlsxTextCell(row.title),
      xlsxTextCell(row.scheduledDate),
      xlsxTextCell(`${row.startTime}-${row.endTime}`),
      xlsxTextCell(row.attendanceType === 'online' ? 'Online' : 'Physical'),
      xlsxTextCell(row.trackTitle),
      xlsxTextCell(row.instructorName),
      xlsxNumCell(row.present),
      xlsxNumCell(row.absent),
      xlsxNumCell(row.excused),
      xlsxNumCell(row.eligible),
      xlsxTextCell(`${row.rate}%`),
    ]),
  ];

  const subjectSheetData: SheetData = [
    [
      xlsxHeaderCell('Subject / Track'),
      xlsxHeaderCell('Classes'),
      xlsxHeaderCell('Present'),
      xlsxHeaderCell('Absent'),
      xlsxHeaderCell('Excused'),
      xlsxHeaderCell('Eligible'),
      xlsxHeaderCell('Rate (%)'),
    ],
    ...report.bySubject.map((row) => [
      xlsxTextCell(row.trackTitle),
      xlsxNumCell(row.classCount),
      xlsxNumCell(row.present),
      xlsxNumCell(row.absent),
      xlsxNumCell(row.excused),
      xlsxNumCell(row.eligible),
      xlsxTextCell(`${row.rate}%`),
    ]),
  ];

  const recordsSheetData: SheetData = [
    viewerMode === 'student'
      ? [
          xlsxHeaderCell('Date'),
          xlsxHeaderCell('Class'),
          xlsxHeaderCell('Subject / Track'),
          xlsxHeaderCell('Mode'),
          xlsxHeaderCell('Status'),
          xlsxHeaderCell('Excused'),
          xlsxHeaderCell('Verification'),
          xlsxHeaderCell('Notes'),
        ]
      : [
          xlsxHeaderCell('Date'),
          xlsxHeaderCell('Class'),
          xlsxHeaderCell('Subject / Track'),
          xlsxHeaderCell('Student'),
          xlsxHeaderCell('Student ID'),
          xlsxHeaderCell('Department'),
          xlsxHeaderCell('Status'),
          xlsxHeaderCell('Excused'),
          xlsxHeaderCell('Verification'),
          xlsxHeaderCell('Notes'),
        ],
    ...report.records.map((rec) =>
      viewerMode === 'student'
        ? [
            xlsxTextCell(rec.classDate),
            xlsxTextCell(rec.classTitle),
            xlsxTextCell(rec.trackTitle),
            xlsxTextCell(rec.attendanceType === 'online' ? 'Online' : 'Physical'),
            xlsxTextCell(rec.status === 'present' ? 'Present' : 'Absent'),
            xlsxTextCell(rec.excusedCorrection ? 'Yes' : 'No'),
            xlsxTextCell(formatVerificationLabel(rec.verificationMethod)),
            xlsxTextCell(rec.correctionReason || ''),
          ]
        : [
            xlsxTextCell(rec.classDate),
            xlsxTextCell(rec.classTitle),
            xlsxTextCell(rec.trackTitle),
            xlsxTextCell(rec.studentName),
            xlsxTextCell(rec.studentId),
            xlsxTextCell(rec.departmentName),
            xlsxTextCell(rec.status === 'present' ? 'Present' : 'Absent'),
            xlsxTextCell(rec.excusedCorrection ? 'Yes' : 'No'),
            xlsxTextCell(formatVerificationLabel(rec.verificationMethod)),
            xlsxTextCell(rec.correctionReason || ''),
          ]
    ),
  ];

  type BrowserSheet = Sheet<File | Blob>;
  const sheets: BrowserSheet[] = [
    {
      sheet: 'Overview',
      data: overviewData,
      columns: [{ width: 38 }, { width: 52 }],
    },
    {
      sheet: 'By Class',
      data: classSheetData,
      columns: [
        { width: 28 },
        { width: 14 },
        { width: 14 },
        { width: 12 },
        { width: 24 },
        { width: 22 },
        { width: 10 },
        { width: 10 },
        { width: 10 },
        { width: 10 },
        { width: 10 },
      ],
    },
    {
      sheet: 'By Subject',
      data: subjectSheetData,
      columns: [
        { width: 30 },
        { width: 10 },
        { width: 10 },
        { width: 10 },
        { width: 10 },
        { width: 10 },
        { width: 10 },
      ],
    },
  ];

  if (viewerMode !== 'student' && report.byStudent.length > 0) {
    const studentSheetData: SheetData = [
      [
        xlsxHeaderCell('Student Name'),
        xlsxHeaderCell('Student ID'),
        xlsxHeaderCell('Department'),
        xlsxHeaderCell('Programme'),
        xlsxHeaderCell('Present'),
        xlsxHeaderCell('Absent'),
        xlsxHeaderCell('Excused'),
        xlsxHeaderCell('Eligible'),
        xlsxHeaderCell('Rate (%)'),
        xlsxHeaderCell('Attendance Flag'),
      ],
      ...report.byStudent.map((row) => [
        xlsxTextCell(row.fullName),
        xlsxTextCell(row.studentId),
        xlsxTextCell(row.departmentName),
        xlsxTextCell(row.programmeName),
        xlsxNumCell(row.present),
        xlsxNumCell(row.absent),
        xlsxNumCell(row.excused),
        xlsxNumCell(row.eligible),
        xlsxTextCell(`${row.rate}%`),
        xlsxTextCell(
          row.frequentAbsences
            ? 'Frequent Absences'
            : row.lowAttendance
              ? 'Low Attendance'
              : 'On Track'
        ),
      ]),
    ];

    sheets.splice(1, 0, {
      sheet: 'Participants',
      data: studentSheetData,
      columns: [
        { width: 26 },
        { width: 16 },
        { width: 28 },
        { width: 28 },
        { width: 10 },
        { width: 10 },
        { width: 10 },
        { width: 10 },
        { width: 10 },
        { width: 18 },
      ],
    });
  }

  sheets.push({
    sheet: 'Detailed Records',
    data: recordsSheetData,
  });

  await writeXlsxFile(sheets).toFile(
    `${buildFileSlug(
      viewerMode === 'student' ? 'webdev-my-attendance' : 'webdev-attendance-report'
    )}.xlsx`
  );
}

type JsPdfWithLastAutoTable = jsPDF & {
  lastAutoTable?: { finalY: number };
};

export function exportAttendanceReportPdf(options: ExportReportOptions): void {
  const { report, reportTitle, viewerMode, studentLabel } = options;
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
  }) as JsPdfWithLastAutoTable;

  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 40;
  const filtersSummary = describeActiveReportFilters(
    report.appliedFilters,
    report,
    viewerMode
  );
  const generatedLabel = formatGeneratedAtWat(report.generatedAt);

  // Institutional header bar
  doc.setFillColor(16, 42, 67); // #102A43
  doc.rect(0, 0, pageWidth, 82, 'F');
  doc.setFillColor(37, 99, 235); // #2563EB accent strip
  doc.rect(0, 82, pageWidth, 4, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(INSTITUTION_NAME, marginX, 34);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.text(reportTitle, marginX, 54);

  doc.setFontSize(8.5);
  doc.setTextColor(219, 234, 254);
  doc.text(`Generated: ${generatedLabel}`, marginX, 70);

  let currentY = 104;
  doc.setTextColor(23, 32, 51);
  doc.setFontSize(9);

  if (studentLabel) {
    doc.setFont('helvetica', 'bold');
    doc.text(`Participant: `, marginX, currentY);
    doc.setFont('helvetica', 'normal');
    doc.text(studentLabel, marginX + 58, currentY);
    currentY += 15;
  }

  doc.setFont('helvetica', 'bold');
  doc.text('Active Filters:', marginX, currentY);
  doc.setFont('helvetica', 'normal');
  const wrappedFilters = doc.splitTextToSize(
    filtersSummary.join(' · '),
    pageWidth - marginX * 2 - 66
  );
  doc.text(wrappedFilters, marginX + 66, currentY);
  currentY += Math.max(16, wrappedFilters.length * 12) + 8;

  // Overview summary grid table
  const summaryRows: Array<[string, string, string, string]> = [
    [
      'Attendance Percentage',
      `${report.overview.attendancePercentage}%`,
      'Eligible Sessions',
      String(report.overview.eligibleSessions),
    ],
    [
      'Present Sessions',
      String(report.overview.presentCount),
      'Absent Sessions',
      String(report.overview.absentCount),
    ],
    [
      'Excused Absences',
      String(report.overview.excusedCount),
      'Active Classes',
      String(report.overview.totalClasses),
    ],
  ];

  if (viewerMode !== 'student') {
    summaryRows.push(
      [
        'Approved Students',
        `${report.overview.approvedStudents} (${report.overview.totalRegisteredStudents} registered)`,
        'Registered Teachers',
        String(report.overview.totalTeachers),
      ],
      [
        'Attendance Sessions',
        String(report.overview.totalAttendanceSessions),
        'Recorded DB Entries',
        String(report.overview.totalAttendanceRecords),
      ]
    );
  }

  autoTable(doc, {
    startY: currentY,
    margin: { left: marginX, right: marginX },
    head: [['Key Statistic', 'Value', 'Key Statistic', 'Value']],
    body: summaryRows,
    theme: 'grid',
    headStyles: { fillColor: [37, 99, 235], textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5, textColor: [23, 32, 51] },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [248, 250, 252] },
      2: { fontStyle: 'bold', fillColor: [248, 250, 252] },
    },
  });

  currentY = (doc.lastAutoTable?.finalY ?? currentY + 80) + 18;

  // Subject / Track summary
  if (report.bySubject.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(16, 42, 67);
    doc.text('Subject / Track Breakdown', marginX, currentY);
    currentY += 6;

    autoTable(doc, {
      startY: currentY,
      margin: { left: marginX, right: marginX },
      head: [['Subject / Track', 'Classes', 'Present', 'Absent', 'Excused', 'Rate']],
      body: report.bySubject.map((row) => [
        row.trackTitle,
        String(row.classCount),
        String(row.present),
        String(row.absent),
        String(row.excused),
        `${row.rate}%`,
      ]),
      theme: 'striped',
      headStyles: { fillColor: [16, 42, 67], textColor: 255, fontSize: 8 },
      bodyStyles: { fontSize: 8 },
    });
    currentY = (doc.lastAutoTable?.finalY ?? currentY + 60) + 18;
  }

  // Participant summary (Teacher/Admin only)
  if (viewerMode !== 'student' && report.byStudent.length > 0) {
    if (currentY > 680) {
      doc.addPage();
      currentY = 44;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(16, 42, 67);
    doc.text('Participant Attendance Summary', marginX, currentY);
    currentY += 6;

    autoTable(doc, {
      startY: currentY,
      margin: { left: marginX, right: marginX },
      head: [['Student', 'ID', 'Department', 'Present', 'Absent', 'Excused', 'Rate']],
      body: report.byStudent.slice(0, 120).map((row) => [
        row.fullName,
        row.studentId,
        row.departmentName,
        String(row.present),
        String(row.absent),
        String(row.excused),
        `${row.rate}%`,
      ]),
      theme: 'striped',
      headStyles: { fillColor: [16, 42, 67], textColor: 255, fontSize: 8 },
      bodyStyles: { fontSize: 7.5 },
    });
    currentY = (doc.lastAutoTable?.finalY ?? currentY + 60) + 18;
  }

  // Class summary
  if (report.byClass.length > 0) {
    if (currentY > 680) {
      doc.addPage();
      currentY = 44;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(16, 42, 67);
    doc.text('Class Attendance Summary', marginX, currentY);
    currentY += 6;

    autoTable(doc, {
      startY: currentY,
      margin: { left: marginX, right: marginX },
      head: [['Class', 'Date', 'Mode', 'Present', 'Absent', 'Excused', 'Rate']],
      body: report.byClass.slice(0, 80).map((row) => [
        row.title,
        formatLagosDateDisplay(row.scheduledDate),
        row.attendanceType === 'online' ? 'Online' : 'Physical',
        String(row.present),
        String(row.absent),
        String(row.excused),
        `${row.rate}%`,
      ]),
      theme: 'striped',
      headStyles: { fillColor: [16, 42, 67], textColor: 255, fontSize: 8 },
      bodyStyles: { fontSize: 7.5 },
    });
    currentY = (doc.lastAutoTable?.finalY ?? currentY + 60) + 18;
  }

  // Detailed records (capped safely to keep PDF snappy)
  if (report.records.length > 0) {
    if (currentY > 680) {
      doc.addPage();
      currentY = 44;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(16, 42, 67);
    doc.text(
      `Detailed Attendance Records${
        report.records.length > 150 ? ' (Latest 150 shown)' : ''
      }`,
      marginX,
      currentY
    );
    currentY += 6;

    autoTable(doc, {
      startY: currentY,
      margin: { left: marginX, right: marginX },
      head:
        viewerMode === 'student'
          ? [['Date', 'Class', 'Subject', 'Mode', 'Status', 'Verification']]
          : [['Date', 'Class', 'Student', 'ID', 'Status', 'Verification']],
      body: report.records.slice(0, 150).map((rec) => {
        const statusText =
          rec.status === 'present'
            ? rec.excusedCorrection
              ? 'Present (Excused)'
              : 'Present'
            : 'Absent';
        return viewerMode === 'student'
          ? [
              rec.classDate,
              rec.classTitle,
              rec.trackTitle,
              rec.attendanceType === 'online' ? 'Online' : 'Physical',
              statusText,
              formatVerificationLabel(rec.verificationMethod),
            ]
          : [
              rec.classDate,
              rec.classTitle,
              rec.studentName,
              rec.studentId,
              statusText,
              formatVerificationLabel(rec.verificationMethod),
            ];
      }),
      theme: 'striped',
      headStyles: { fillColor: [37, 99, 235], textColor: 255, fontSize: 8 },
      bodyStyles: { fontSize: 7.5 },
    });
  }

  // Page numbers footer
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i += 1) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `${INSTITUTION_NAME} · Page ${i} of ${totalPages}`,
      marginX,
      doc.internal.pageSize.getHeight() - 22
    );
  }

  doc.save(
    `${buildFileSlug(
      viewerMode === 'student' ? 'webdev-my-attendance' : 'webdev-attendance-report'
    )}.pdf`
  );
}
