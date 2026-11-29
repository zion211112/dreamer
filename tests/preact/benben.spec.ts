import { expect, test } from '@playwright/test';

const principal = { member: { id: 'member-1', schoolId: 'school-1', email: 'principal@school.test', displayName: 'Amina Principal', role: 'principal', status: 'active' }, school: { id: 'school-1', name: 'Benben Primary', code: 'BBP-1', county: 'Nairobi' }, memberships: [], capabilities: ['learners.read', 'learners.write', 'classes.write', 'attendance.write', 'marks.write', 'marks.confirm', 'reports.read', 'fees.read', 'fees.write', 'staff.manage', 'audit.read'] };
const classRow = { id: 'class-1', name: 'Grade 4 East', gradeLevel: 4, yearId: 'year-1', learners: 2 };
const learnerRows = [
  { id: 'learner-1', admissionNo: 'ADM-001', firstName: 'Wanjiku', lastName: 'Kamau', status: 'active', dateOfBirth: '2016-03-14', className: 'Grade 4 East' },
  { id: 'learner-2', admissionNo: 'ADM-002', firstName: 'Otieno', lastName: 'Odhiambo', status: 'active', dateOfBirth: null, className: 'Grade 4 East' },
];
const term = { id: 'term-1', yearId: 'year-1', name: 'Term 1', ordinal: 1, startsOn: '2026-01-05', endsOn: '2026-04-10' };
const attendanceRoster = learnerRows.map((row) => ({ learnerId: row.id, admissionNo: row.admissionNo, firstName: row.firstName, lastName: row.lastName, status: null, markedAt: null }));
const detail = {
  learner: { id: 'learner-1', admissionNo: 'ADM-001', firstName: 'Wanjiku', lastName: 'Kamau', dateOfBirth: '2016-03-14', status: 'active' },
  guardians: [{ id: 'guardian-1', name: 'Grace Kamau', phone: '+254700000001', relationship: 'Mother', isPrimary: true }],
  enrolments: [{ id: 'enrol-1', yearId: 'year-1', classId: 'class-1', className: 'Grade 4 East', gradeLevel: 4, yearName: '2026' }],
  attendance: { counts: { present: 18, absent: 1, late: 2, excused: 0 }, rate: 90 }, fees: { invoicedCents: 1250000, paidCents: 750000 },
};
const overview = {
  school: principal.school, term, counts: { learners: 2, classes: 1, staff: 4, assessments: 3, draftMarks: 5 },
  attendance: { day: '2026-11-28', present: 1, absent: 1, late: 0, excused: 0 }, fees: { invoicedCents: 2000000, paidCents: 1500000 },
  recentAudit: [{ id: 'audit-1', action: 'learner.created', occurredAt: '2026-11-28T09:00:00.000Z', memberName: 'Amina Principal' }],
};
let currentLearners = [...learnerRows];

test.beforeEach(async ({ page }) => {
  currentLearners = [...learnerRows];
  await page.route('**/api/auth/get-session', (route) => route.fulfill({ json: {
    session: { id: 'session-1', userId: 'principal-1' }, user: { id: 'principal-1', name: 'Amina Principal', email: 'principal@school.test' },
  } }));
  await page.route('**/api/benbenos/me', (route) => route.fulfill({ json: { data: principal } }));
  await page.route('**/api/benbenos/overview', (route) => route.fulfill({ json: { data: overview } }));
  await page.route('**/api/benbenos/classes', (route) => route.fulfill({ json: { data: [classRow] } }));
  await page.route('**/api/benbenos/years', (route) => route.fulfill({ json: { data: { years: [], terms: [term], currentTermId: term.id } } }));
  await page.route('**/api/benbenos/learners', async (route) => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON();
      currentLearners = [...currentLearners, { id: 'learner-new', admissionNo: body.admissionNo, firstName: body.firstName, lastName: body.lastName, status: 'active', dateOfBirth: body.dateOfBirth, className: 'Grade 4 East' }];
      await route.fulfill({ status: 201, json: { data: { id: 'learner-new' } } });
    } else await route.fulfill({ json: { data: currentLearners } });
  });
  await page.route('**/api/benbenos/learners/*', (route) => route.fulfill({ json: { data: detail } }));
  await page.route('**/api/benbenos/classes/*/attendance**', async (route) => {
    if (route.request().method() === 'PUT') await route.fulfill({ json: { data: { marked: 2 } } });
    else await route.fulfill({ json: { data: { roster: attendanceRoster } } });
  });
});

test('direct school-console routes load the role-aware shell and links', async ({ page }) => {
  await page.goto('/benben-os/learners');
  await expect(page.getByRole('heading', { name: 'Learners', level: 1 })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'School sections' }).getByRole('link')).toHaveCount(8);
  await expect(page.getByText('Benben Primary')).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/\/benben-os\/learners$/);
  await expect(page.getByRole('heading', { name: 'Learners', level: 1 })).toBeVisible();
});

test('school overview renders server-backed counts and recent activity', async ({ page }) => {
  await page.goto('/benben-os');
  await expect(page.getByRole('heading', { name: 'Today at Benben Primary' })).toBeVisible();
  await expect(page.getByText('Active learners')).toBeVisible();
  await expect(page.getByText('learner created')).toBeVisible();
  await expect(page.getByText('Present rate').locator('..')).toContainText('50%');
});

test('learner register filters, opens an authorized detail, and supports enrollment', async ({ page }) => {
  await page.goto('/benben-os/learners');
  await expect(page.getByText('ADM-001')).toBeVisible();
  await page.getByLabel('Find learner').fill('Otieno');
  await expect(page.getByText('ADM-002')).toBeVisible();
  await expect(page.getByText('ADM-001')).toHaveCount(0);
  await page.getByLabel('Find learner').clear();
  await page.getByRole('button', { name: 'Open' }).first().click();
  await expect(page.getByRole('heading', { name: 'Wanjiku Kamau' })).toBeVisible();
  await expect(page.getByText('Grace Kamau')).toBeVisible();
  await page.getByLabel('Enrol in class').selectOption('class-1');
  await page.getByRole('button', { name: 'Enrol' }).click();
  await expect(page.getByRole('heading', { name: 'Wanjiku Kamau' })).toBeVisible();
});

test('learner creation sends form values and reports success', async ({ page }) => {
  await page.goto('/benben-os/learners');
  await page.getByRole('button', { name: 'New learner' }).click();
  await page.getByLabel('Admission number').fill('ADM-003');
  await page.getByLabel('First name').fill('Njeri');
  await page.getByLabel('Last name').fill('Mwangi');
  let sent: Record<string, unknown> | undefined;
  await page.route('**/api/benbenos/learners', async (route) => {
    if (route.request().method() === 'POST') {
      sent = route.request().postDataJSON();
      currentLearners = [...currentLearners, { id: 'learner-new', admissionNo: sent.admissionNo as string, firstName: sent.firstName as string, lastName: sent.lastName as string, status: 'active', dateOfBirth: null, className: null }];
      await route.fulfill({ status: 201, json: { data: { id: 'learner-new' } } });
    } else await route.fulfill({ json: { data: currentLearners } });
  });
  await page.getByRole('button', { name: 'Save learner' }).click();
  await expect.poll(() => sent).toMatchObject({ admissionNo: 'ADM-003', firstName: 'Njeri', lastName: 'Mwangi' });
  await expect(page.getByRole('status')).toContainText('Learner added');
});

test('attendance marks the register and submits only marked learner rows', async ({ page }) => {
  await page.goto('/benben-os/attendance');
  await expect(page.getByRole('table')).toBeVisible();
  await page.getByRole('button', { name: 'Mark all present' }).click();
  await expect(page.getByText('2 of 2 marked · unsaved changes')).toBeVisible();
  let submitted: { day: string; records: Array<{ learnerId: string; status: string }> } | undefined;
  await page.route('**/api/benbenos/classes/class-1/attendance', async (route) => {
    if (route.request().method() === 'PUT') {
      submitted = route.request().postDataJSON();
      await route.fulfill({ json: { data: { marked: 2 } } });
    } else await route.fulfill({ json: { data: { roster: attendanceRoster.map((row) => ({ ...row, status: 'present' })) } } });
  });
  await page.getByRole('button', { name: 'Save register' }).click();
  await expect.poll(() => submitted?.records).toHaveLength(2);
  expect(submitted?.records.every((item) => item.status === 'present')).toBe(true);
  await expect(page.getByRole('status')).toContainText('Saved 2 attendance marks');
});

test('server membership-required response is not silently converted into a school choice', async ({ page }) => {
  await page.route('**/api/benbenos/me', (route) => route.fulfill({ status: 400, json: { error: 'school_selection_required' } }));
  await page.goto('/benben-os');
  await expect(page.getByRole('heading', { name: 'School selection required' })).toBeVisible();
  await expect(page.getByText(/selection is not available yet/)).toBeVisible();
});

test('accounts without a school receive the onboarding form', async ({ page }) => {
  await page.route('**/api/benbenos/me', (route) => route.fulfill({ status: 403, json: { error: 'no_school_membership' } }));
  await page.goto('/benben-os');
  await expect(page.getByRole('heading', { name: 'Set up your school' })).toBeVisible();
  await expect(page.getByLabel('School name')).toBeVisible();
  await expect(page.getByLabel('Year starts')).toBeVisible();
});

test('school console fits a mobile viewport and keeps section navigation reachable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/benben-os/learners');
  await expect(page.getByRole('link', { name: /Attendance/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('assessments create a marking scheme and auto-mark answer sheets as drafts', async ({ page }) => {
  const subject = { id: 'subject-1', code: 'MATH', name: 'Mathematics' };
  await page.route('**/api/benbenos/subjects', (route) => route.fulfill({ json: { data: [subject] } }));
  await page.route('**/api/benbenos/years', (route) => route.fulfill({ json: { data: { years: [], terms: [term], currentTermId: term.id } } }));
  let createdAssessment: Record<string, unknown> | undefined;
  await page.route('**/api/benbenos/assessments**', async (route) => {
    if (route.request().method() === 'POST') { createdAssessment = route.request().postDataJSON(); await route.fulfill({ status: 201, json: { data: { id: 'assessment-1' } } }); }
    else await route.fulfill({ json: { data: [{ id: 'assessment-1', title: 'Fractions', kind: 'formative', maxScore: 1, classId: 'class-1', className: classRow.name, subjectId: subject.id, subjectName: subject.name, termId: term.id, hasScheme: true, marked: 0, drafts: 0, confirmed: 0, autoMarked: 0 }] } });
  });
  await page.route('**/api/benbenos/assessments/assessment-1', (route) => route.fulfill({ json: { data: { assessment: { id: 'assessment-1', title: 'Fractions', kind: 'formative', maxScore: 1, classId: classRow.id, subjectId: subject.id, termId: term.id, scheme: [{ id: 'q1', type: 'mcq', marks: 1, correctOption: 0 }] }, roster: [{ learnerId: 'learner-1', admissionNo: 'ADM-001', firstName: 'Wanjiku', lastName: 'Kamau', mark: null }] } } }));
  await page.route('**/api/benbenos/assessments/assessment-1/confirm', (route) => route.fulfill({ json: { data: { confirmed: 1 } } }));
  await page.route('**/api/benbenos/assessments/assessment-1/reopen', (route) => route.fulfill({ json: { data: { reopened: 1 } } }));
  await page.goto('/benben-os/assessments');
  await expect(page.getByRole('button', { name: 'Open' })).toBeVisible();
  await page.getByRole('button', { name: 'New assessment' }).click();
  await page.getByLabel('Class').first().selectOption(classRow.id);
  await page.getByLabel('Subject').selectOption(subject.id);
  await page.getByLabel('Title').fill('Fractions');
  await page.getByLabel('Maximum score').fill('1');
  await page.getByRole('button', { name: 'Add multiple choice' }).click();
  await page.getByRole('button', { name: 'Create assessment' }).click();
  await expect(page.getByText('Assessment created.')).toBeVisible();
  await expect.poll(() => createdAssessment).toMatchObject({ maxScore: 1, scheme: [{ id: 'q1', type: 'mcq', marks: 1, correctOption: 0 }] });
  await page.getByRole('button', { name: 'Open' }).click();
  await page.getByLabel('Wanjiku Kamau q1').selectOption('0');
  let submitted: { entries: Array<{ learnerId: string; answers: Record<string, number> }> } | undefined;
  await page.route('**/api/benbenos/assessments/assessment-1/auto-mark', async (route) => {
    submitted = route.request().postDataJSON();
    await route.fulfill({ json: { data: { saved: 1 } } });
  });
  await page.getByRole('button', { name: 'Auto-mark entered sheets' }).click();
  await expect.poll(() => submitted?.entries?.[0]?.answers.q1).toBe(0);
  await expect(page.getByText('Auto-marked 1 sheets as drafts.')).toBeVisible();
  await page.getByRole('button', { name: 'Confirm drafts' }).click();
  await expect(page.getByText('Confirmed 1 marks. Reports now include them.')).toBeVisible();
  await page.getByRole('button', { name: 'Reopen' }).click();
  await expect(page.getByText('Reopened 1 marks for correction.')).toBeVisible();
});

test('term reports include a learner card from the selected class and term', async ({ page }) => {
  await page.route('**/api/benbenos/years', (route) => route.fulfill({ json: { data: { years: [], terms: [term], currentTermId: term.id } } }));
  await page.route('**/api/benbenos/reports?*', (route) => route.fulfill({ json: { data: { class: { id: classRow.id, name: classRow.name }, term, learners: [{ learnerId: 'learner-1', admissionNo: 'ADM-001', firstName: 'Wanjiku', lastName: 'Kamau', subjects: [{ subjectCode: 'MATH', subjectName: 'Mathematics', assessments: 2, percent: 82, level: 'EE' }], overallPercent: 82, overallLevel: 'EE', attendanceRate: 90, attendance: { present: 18, absent: 1, late: 2, excused: 0 } }] } } }));
  await page.goto('/benben-os/reports');
  await expect(page.getByText('Wanjiku Kamau')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Cohort summary' })).toContainText('82%');
  await page.getByRole('button', { name: 'Report card' }).click();
  await expect(page.getByRole('heading', { name: 'Wanjiku Kamau' })).toBeVisible();
  await expect(page.locator('#bb-report-card').getByText('EE', { exact: true })).toBeVisible();
});

test('fees record payments and generate term invoices', async ({ page }) => {
  const year = { id: 'year-1', name: '2026', startsOn: '2026-01-05', endsOn: '2026-11-27' };
  const structure = { id: 'fee-1', name: 'Tuition', gradeLevel: 4, amountCents: 1250000, yearId: year.id, yearName: year.name };
  await page.route('**/api/benbenos/years', (route) => route.fulfill({ json: { data: { years: [year], terms: [term], currentTermId: term.id } } }));
  let newStructure: Record<string, unknown> | undefined;
  await page.route('**/api/benbenos/fees/structures', async (route) => {
    if (route.request().method() === 'POST') { newStructure = route.request().postDataJSON(); await route.fulfill({ status: 201, json: { data: { id: 'fee-2' } } }); }
    else await route.fulfill({ json: { data: [structure] } });
  });
  await page.route('**/api/benbenos/fees/ledger?*', (route) => route.fulfill({ json: { data: { term, learners: [{ learnerId: 'learner-1', admissionNo: 'ADM-001', firstName: 'Wanjiku', lastName: 'Kamau', className: classRow.name, invoicedCents: 1250000, paidCents: 750000, balanceCents: 500000 }], totals: { invoicedCents: 1250000, paidCents: 750000, balanceCents: 500000 } } } }));
  let payment: Record<string, unknown> | undefined;
  let invoice: Record<string, unknown> | undefined;
  await page.route('**/api/benbenos/fees/payments', async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    payment = body;
    if (body.reference === 'DUP-1') await route.fulfill({ status: 409, json: { error: 'duplicate_reference' } });
    else await route.fulfill({ status: 201, json: { data: { id: 'payment-1' } } });
  });
  await page.route('**/api/benbenos/fees/invoices', async (route) => { invoice = route.request().postDataJSON(); await route.fulfill({ json: { data: { created: 1, skipped: 0 } } }); });
  await page.goto('/benben-os/fees');
  await expect(page.getByText('Outstanding')).toBeVisible();
  await page.getByLabel('Learner').selectOption('learner-1');
  await page.getByPlaceholder('12500').fill('1250');
  await page.getByRole('button', { name: 'Record payment' }).click();
  await expect.poll(() => payment?.amountKes).toBe('1250');
  await page.getByPlaceholder('12500').fill('400');
  await page.getByLabel('Reference · optional').fill('DUP-1');
  await page.getByRole('button', { name: 'Record payment' }).click();
  await expect(page.getByRole('alert')).toContainText('already recorded');
  await expect(page.getByPlaceholder('12500')).toHaveValue('400');
  await page.getByLabel('Fee structure').selectOption('fee-1');
  await page.getByRole('button', { name: 'Generate for term' }).click();
  await expect.poll(() => invoice?.termId).toBe(term.id);
  await expect(page.getByText('1 invoices created; 0 already existed.')).toBeVisible();
  await expect(page.getByText('Loading ledger…')).toHaveCount(0);
  await page.getByLabel('Name').fill('Sports fund');
  await page.getByLabel('Amount (KES)').last().fill('1500');
  await page.getByRole('button', { name: 'Add fee structure' }).click();
  await expect.poll(() => newStructure).toMatchObject({ name: 'Sports fund', amountKes: '1500', gradeLevel: null });
  await expect(page.getByText('Fee structure added.')).toBeVisible();
});

test('school setup creates an academic year, term, and class', async ({ page }) => {
  const year = { id: 'year-1', name: '2026', startsOn: '2026-01-05', endsOn: '2026-11-27' };
  let createdYear: Record<string, unknown> | undefined;
  await page.route('**/api/benbenos/years', async (route) => {
    if (route.request().method() === 'POST') { createdYear = route.request().postDataJSON(); await route.fulfill({ status: 201, json: { data: { id: 'year-2', name: '2027' } } }); }
    else await route.fulfill({ json: { data: { years: [year], terms: [term], currentYearId: year.id } } });
  });
  let createdTerm: Record<string, unknown> | undefined;
  await page.route('**/api/benbenos/terms', async (route) => { createdTerm = route.request().postDataJSON(); await route.fulfill({ status: 201, json: { data: { id: 'term-2' } } }); });
  let created: Record<string, unknown> | undefined;
  await page.route('**/api/benbenos/classes', async (route) => {
    if (route.request().method() === 'POST') { created = route.request().postDataJSON(); await route.fulfill({ status: 201, json: { data: { id: 'class-2' } } }); }
    else await route.fulfill({ json: { data: [classRow] } });
  });
  await page.goto('/benben-os/setup');
  const yearForm = page.locator('section.bb-card').filter({ has: page.getByRole('heading', { name: 'Academic years' }) }).locator('form');
  await yearForm.getByLabel('Label').fill('2027');
  await yearForm.getByLabel('Split into three terms automatically').uncheck();
  await yearForm.getByRole('button', { name: 'Add year' }).click();
  await expect.poll(() => createdYear?.name).toBe('2027');
  const termsForm = page.locator('section.bb-card').filter({ has: page.getByRole('heading', { name: 'Terms' }) }).locator('form');
  await termsForm.getByLabel('Name').fill('Term 2');
  await termsForm.getByLabel('Ordinal').selectOption('2');
  await termsForm.getByLabel('Starts').fill('2026-04-11');
  await termsForm.getByLabel('Ends').fill('2026-08-01');
  await termsForm.getByRole('button', { name: 'Add term' }).click();
  await expect.poll(() => createdTerm?.ordinal).toBe(2);
  await page.getByLabel('Class name').fill('Grade 5 West');
  await page.getByRole('button', { name: 'Add class' }).click();
  await expect.poll(() => created?.name).toBe('Grade 5 West');
  await expect(page.getByText('Grade 5 West created.')).toBeVisible();
  await expect(page.getByText('Loading school structure…')).toHaveCount(0);
});

test('staff administration invites teachers and scopes them to a class subject', async ({ page }) => {
  const subject = { id: 'subject-1', code: 'MATH', name: 'Mathematics' };
  const teacher = { id: 'member-2', email: 'teacher@school.test', displayName: 'Teacher One', role: 'teacher', status: 'active', createdAt: '2026-01-01T00:00:00Z', linked: true, assignments: 0 };
  await page.route('**/api/benbenos/subjects', (route) => route.fulfill({ json: { data: [subject] } }));
  let invited: Record<string, unknown> | undefined;
  await page.route('**/api/benbenos/staff', async (route) => {
    if (route.request().method() === 'POST') { invited = route.request().postDataJSON(); await route.fulfill({ status: 201, json: { data: { id: 'member-3' } } }); }
    else await route.fulfill({ json: { data: [teacher] } });
  });
  let assigned: Record<string, unknown> | undefined;
  let assignmentRows: Array<Record<string, unknown>> = [];
  await page.route('**/api/benbenos/assignments', async (route) => {
    if (route.request().method() === 'POST') {
      assigned = route.request().postDataJSON(); assignmentRows = [{ id: 'assignment-1', memberId: teacher.id, memberName: teacher.displayName, classId: classRow.id, className: classRow.name, gradeLevel: classRow.gradeLevel, subjectId: subject.id, subjectName: subject.name, subjectCode: subject.code }];
      await route.fulfill({ status: 201, json: { data: { id: 'assignment-1' } } });
    } else await route.fulfill({ json: { data: assignmentRows } });
  });
  await page.route('**/api/benbenos/assignments/assignment-1', (route) => route.fulfill({ status: 204 }));
  let update: Record<string, unknown> | undefined;
  await page.route('**/api/benbenos/staff/member-2', async (route) => {
    update = route.request().postDataJSON();
    await route.fulfill({ json: { data: { ...teacher, role: 'registrar', status: 'disabled' } } });
  });
  await page.goto('/benben-os/staff');
  await page.getByLabel('Full name').fill('New Teacher');
  await page.getByLabel('Email').fill('new.teacher@school.test');
  await page.getByRole('button', { name: 'Send invitation' }).click();
  await expect.poll(() => invited?.email).toBe('new.teacher@school.test');
  const assignmentForm = page.locator('form').filter({ has: page.getByRole('button', { name: 'Assign teacher' }) });
  await assignmentForm.getByRole('combobox').nth(0).selectOption(teacher.id);
  await assignmentForm.getByRole('combobox').nth(1).selectOption(classRow.id);
  await assignmentForm.getByRole('combobox').nth(2).selectOption(subject.id);
  await page.getByRole('button', { name: 'Assign teacher' }).click();
  await expect.poll(() => assigned).toMatchObject({ memberId: teacher.id, classId: classRow.id, subjectId: subject.id });
  await expect(page.getByText('Teacher One · Grade 4 East · Mathematics')).toBeVisible();
  await page.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('Teacher One · Grade 4 East · Mathematics')).toHaveCount(0);
  await page.getByLabel('Role for Teacher One').selectOption('registrar');
  await page.getByLabel('Status for Teacher One').selectOption('disabled');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => update).toMatchObject({ role: 'registrar', status: 'disabled' });
  await expect(page.getByText('Teacher One updated.')).toBeVisible();
});

test('all Benben routes avoid horizontal overflow across viewport widths', async ({ page }) => {
  const routes = [
    ['/benben-os', 'Today at Benben Primary'], ['/benben-os/learners', 'Learners'],
    ['/benben-os/attendance', 'Attendance'], ['/benben-os/assessments', 'Assessments'],
    ['/benben-os/reports', 'Term reports'], ['/benben-os/fees', 'Fees'],
    ['/benben-os/setup', 'School setup'], ['/benben-os/staff', 'Staff & access'],
  ] as const;
  for (const [path, title] of routes) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
    for (const width of [390, 760, 1024, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  }
});

test('school role capabilities limit actions and staff administration presentation', async ({ page }) => {
  await page.route('**/api/benbenos/me', (route) => route.fulfill({ json: { data: { ...principal, member: { ...principal.member, role: 'teacher' }, capabilities: ['reports.read'] } } }));
  await page.goto('/benben-os/assessments');
  await expect(page.getByRole('heading', { name: 'Assessments', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New assessment' })).toHaveCount(0);
  await page.goto('/benben-os/staff');
  await expect(page.getByRole('alert')).toContainText('does not permit staff administration');
  await expect(page.getByRole('button', { name: 'Send invitation' })).toHaveCount(0);
});
