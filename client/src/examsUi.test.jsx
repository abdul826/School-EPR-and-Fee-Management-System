import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import { createStore } from '@/store';
import { AppRoutes } from '@/App';
import { api } from '@/api/client';
import { apiError, ok, routeApi } from '@/test/apiMock';

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, api: { get: vi.fn(), post: vi.fn(), request: vi.fn() }, ensureCsrf: vi.fn() };
});

const id = (n) => String(n).padStart(24, '0');
const year = { id: id(10), name: '2026-27', startYear: 2026, startDate: '2026-04-01', endDate: '2027-03-31', isCurrent: true };
const classes = [{ id: id(20), name: 'Class 1', order: 0, isActive: true, sections: [{ id: id(30), name: 'A', isActive: true }, { id: id(31), name: 'B', isActive: true }] }];
const subjects = [
  { id: id(50), name: 'English', isActive: true },
  { id: id(51), name: 'Maths', isActive: true },
];
const base = {
  'GET /tenant/context': () => ok({ slug: 'a', branding: { name: 'Alpha Public School', highlights: [], leadership: [] } }),
  'GET /auth/me': () => ok({ user: { id: id(1), fullName: 'Asha', role: 'SCHOOL_ADMIN', mustChangePassword: false } }),
  'GET /academic-years': () => ok([year]),
  'GET /classes': () => ok(classes),
  'GET /subjects': () => ok(subjects),
};
const sent = (calls, method, url) => calls.filter((c) => c.method === method && c.url === url).at(-1)?.data;

function renderApp(path, extra) {
  const calls = routeApi(api, { ...base, ...extra });
  render(
    <Provider store={createStore()}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </Provider>
  );
  return calls;
}

beforeEach(() => {
  api.get.mockReset();
  api.post.mockReset();
  api.request.mockReset();
  vi.spyOn(window, 'open').mockImplementation(() => null);
});
afterEach(() => vi.restoreAllMocks());

const exam = (over = {}) => ({
  id: id(900),
  classId: id(20),
  className: 'Class 1',
  name: 'Half Yearly',
  type: 'HALF_YEARLY',
  status: 'DRAFT',
  subjects: [
    { subjectId: id(50), subjectName: 'English', maxMarks: 100, passMarks: 33, date: '2026-09-21', startTime: '09:00', endTime: '12:00' },
    { subjectId: id(51), subjectName: 'Maths', maxMarks: 50, passMarks: 17, date: null, startTime: null, endTime: null },
  ],
  instructions: null,
  ...over,
});
const grid = (over = {}) => ({
  examId: id(900),
  locked: false,
  subject: { subjectId: id(50), subjectName: 'English', maxMarks: 100, passMarks: 33 },
  students: [
    { enrollmentId: id(601), studentId: id(101), rollNo: 1, name: 'Asha Kumar', marks: 88, absent: false },
    { enrollmentId: id(602), studentId: id(102), rollNo: 2, name: 'Bilal Kumar', marks: null, absent: false },
  ],
  ...over,
});
async function openExam(user, name = /Half Yearly/) {
  await user.click(await screen.findByRole('button', { name }));
  return screen.findByRole('region', { name: /^Exam / });
}

describe('Exams & Results page', () => {
  it('creates an exam with subjects, marks and the date sheet', async () => {
    const calls = renderApp('/console/exams', { 'GET /exams': () => ok([]), 'POST /exams': () => ok(exam()) });
    const user = userEvent.setup();
    expect(await screen.findByText('No exams yet')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /New exam/ }));
    const dialog = await screen.findByRole('dialog');
    const create = within(dialog).getByRole('button', { name: 'Create exam' });
    expect(create).toBeDisabled();
    await waitFor(() => expect(within(dialog).getByLabelText('Subject 1').querySelectorAll('option').length).toBeGreaterThan(1));
    await user.selectOptions(within(dialog).getByLabelText(/^Class/), id(20));
    await user.type(within(dialog).getByLabelText(/Exam name/), 'Half Yearly');
    await user.selectOptions(within(dialog).getByLabelText('Subject 1'), id(50));
    await user.type(within(dialog).getByLabelText('Exam date 1'), '2026-09-21');
    await user.click(within(dialog).getByRole('button', { name: /Add subject/ }));
    await user.selectOptions(within(dialog).getByLabelText('Subject 2'), id(51));
    const max = within(dialog).getByLabelText('Maximum marks 2');
    await user.clear(max);
    await user.type(max, '50');
    const pass = within(dialog).getByLabelText('Pass marks 2');
    await user.clear(pass);
    await user.type(pass, '17');
    await user.click(create);
    await waitFor(() =>
      expect(sent(calls, 'POST', '/exams')).toEqual({
        classId: id(20),
        name: 'Half Yearly',
        type: 'UNIT_TEST',
        instructions: null,
        subjects: [
          { subjectId: id(50), maxMarks: 100, passMarks: 33, date: '2026-09-21', startTime: null, endTime: null },
          { subjectId: id(51), maxMarks: 50, passMarks: 17, date: null, startTime: null, endTime: null },
        ],
      })
    );
  });

  it('enters marks (numbers and Absent) and saves only what changed', async () => {
    const calls = renderApp('/console/exams', {
      'GET /exams': () => ok([exam()]),
      'GET /exams/:id/marks': () => ok(grid()),
      'PUT /exams/:id/marks': () => ok(grid()),
    });
    const user = userEvent.setup();
    const detail = await openExam(user);
    expect(within(detail).getByText('Draft')).toBeInTheDocument();
    const marks = await within(detail).findByLabelText('Marks of Bilal Kumar');
    expect(within(detail).getByLabelText('Marks of Asha Kumar')).toHaveValue('88');
    expect(within(detail).getByRole('button', { name: 'Save marks' })).toBeDisabled();
    await user.type(marks, '61.5');
    await user.click(within(detail).getByLabelText('Absent: Asha Kumar'));
    await user.click(within(detail).getByRole('button', { name: 'Save marks' }));
    expect(await within(detail).findByText('Marks saved.')).toBeInTheDocument();
    expect(sent(calls, 'PUT', `/exams/${id(900)}/marks`)).toEqual({
      sectionId: id(30),
      subjectId: id(50),
      entries: expect.arrayContaining([{ enrollmentId: id(602), absent: false, marks: 61.5 }, { enrollmentId: id(601), absent: true, marks: null }]),
    });
  });

  it('shows results with Pass / Fail and ranks, and explains which marks are missing when publishing is refused', async () => {
    renderApp('/console/exams', {
      'GET /exams': () => ok([exam()]),
      'GET /exams/:id/marks': () => ok(grid()),
      'GET /exams/:id/results': () =>
        ok({
          exam: exam(),
          summary: { students: 2, passed: 1, failed: 0, incomplete: 1, top: [] },
          rows: [
            { enrollmentId: id(601), name: 'Asha Kumar', sectionName: 'A', classRank: 1, total: 130, percent: 86.67, result: 'PASS', grade: 'A', subjects: [{ subjectId: id(50), entered: true, absent: false, marks: 88, passed: true }, { subjectId: id(51), entered: true, absent: false, marks: 42, passed: true }] },
            { enrollmentId: id(602), name: 'Bilal Kumar', sectionName: 'A', classRank: null, total: 0, percent: 0, result: 'INCOMPLETE', grade: null, subjects: [{ subjectId: id(50), entered: false, absent: false, marks: null, passed: null }, { subjectId: id(51), entered: false, absent: false, marks: null, passed: null }] },
          ],
        }),
      'POST /exams/:id/publish': () => {
        throw apiError(409, 'MARKS_INCOMPLETE', [{ message: 'Bilal Kumar (A): English, Maths' }]);
      },
    });
    const user = userEvent.setup();
    const detail = await openExam(user);
    await user.click(within(detail).getByRole('tab', { name: 'Results' }));
    const table = await within(detail).findByRole('table', { name: 'Results' });
    expect(within(table).getByText('Pass')).toBeInTheDocument();
    expect(within(table).getByText('Marks missing')).toBeInTheDocument();
    expect(within(detail).getByText(/1 passed · 0 failed · 1 with marks missing/)).toBeInTheDocument();
    await user.click(within(detail).getByRole('button', { name: 'Publish results' }));
    expect(await within(detail).findByText('Bilal Kumar (A): English, Maths')).toBeInTheDocument();
  });

  it('locks marks once published, and unpublishing needs a reason', async () => {
    const published = exam({ status: 'PUBLISHED' });
    const calls = renderApp('/console/exams', {
      'GET /exams': () => ok([published]),
      'GET /exams/:id/marks': () => ok(grid({ locked: true })),
      'POST /exams/:id/unpublish': () => ok(exam()),
    });
    const user = userEvent.setup();
    const detail = await openExam(user);
    expect(within(detail).getByText('Published')).toBeInTheDocument();
    expect(await within(detail).findByText(/marks are locked/)).toBeInTheDocument();
    expect(within(detail).getByLabelText('Marks of Asha Kumar')).toBeDisabled();
    expect(within(detail).queryByRole('button', { name: 'Publish results' })).not.toBeInTheDocument();
    await user.click(within(detail).getByRole('button', { name: 'Unpublish' }));
    const submit = within(detail).getByRole('button', { name: 'Unpublish results' });
    expect(submit).toBeDisabled();
    await user.type(within(detail).getByLabelText(/Why are the results/), 'Maths paper rechecked');
    await user.click(submit);
    await waitFor(() => expect(sent(calls, 'POST', `/exams/${id(900)}/unpublish`)).toEqual({ reason: 'Maths paper rechecked' }));
  });

  it('prints admit cards and report cards, leaving out the students who are unticked', async () => {
    renderApp('/console/exams', {
      'GET /exams': () => ok([exam({ status: 'PUBLISHED' })]),
      'GET /exams/:id/marks': () => ok(grid({ locked: true })),
      'GET /exams/:id/print-list': ({ params }) =>
        ok([
          { enrollmentId: id(601), name: 'Asha Kumar', sectionName: 'A', duePaise: 0 },
          { enrollmentId: id(602), name: 'Bilal Kumar', sectionName: 'A', duePaise: params.dueUpTo ? 150000 : 0 },
        ]),
    });
    const user = userEvent.setup();
    const detail = await openExam(user);
    await user.click(within(detail).getByRole('tab', { name: 'Print' }));
    await user.type(await within(detail).findByLabelText('Show fees due up to'), '2026-07');
    expect(await within(detail).findByText('₹1,500 due')).toBeInTheDocument();
    expect(within(detail).getByText('No dues')).toBeInTheDocument();
    await user.click(within(detail).getByLabelText('Print for Bilal Kumar'));
    await user.click(within(detail).getByRole('button', { name: /Admit cards/ }));
    expect(window.open).toHaveBeenLastCalledWith(`/api/v1/exams/${id(900)}/admit-cards/pdf?exclude=${id(602)}`, '_blank', 'noopener');
    await user.click(within(detail).getByRole('button', { name: /Report cards/ }));
    expect(window.open).toHaveBeenLastCalledWith(`/api/v1/exams/${id(900)}/report-cards/pdf?exclude=${id(602)}`, '_blank', 'noopener');
  });

  it('does not offer report cards before the results are published', async () => {
    renderApp('/console/exams', { 'GET /exams': () => ok([exam()]), 'GET /exams/:id/marks': () => ok(grid()), 'GET /exams/:id/print-list': () => ok([]) });
    const user = userEvent.setup();
    const detail = await openExam(user);
    await user.click(within(detail).getByRole('tab', { name: 'Print' }));
    expect(await within(detail).findByRole('button', { name: /Report cards/ })).toBeDisabled();
    expect(within(detail).getByRole('button', { name: /Admit cards/ })).toBeEnabled();
  });
});

const slot = (over) => ({ id: id(1000), day: 1, period: 1, sectionId: id(30), classId: id(20), className: 'Class 1', sectionName: 'A', subjectId: id(50), subjectName: 'English', teacherId: id(801), teacherName: 'Ravi Sir', ...over });
const teachers = [
  { id: id(801), fullName: 'Ravi Sir', staffType: 'TEACHING', isActive: true },
  { id: id(802), fullName: 'Sita Madam', staffType: 'TEACHING', isActive: true },
];

describe('Timetable page', () => {
  async function pickSection(user) {
    const select = await screen.findByLabelText('Class');
    await waitFor(() => expect(select.querySelectorAll('option').length).toBeGreaterThan(1));
    await user.selectOptions(select, 'Class 1');
    await waitFor(() => expect(screen.getByLabelText('Section')).not.toBeDisabled());
    await user.selectOptions(screen.getByLabelText('Section'), 'A');
  }

  it('sets a period with subject and teacher, and shows the clash message when the teacher is busy', async () => {
    let clash = true;
    const calls = renderApp('/console/timetable', {
      'GET /staff': () => ok(teachers),
      'GET /timetable/section/:id': () => ok({ sectionId: id(30), className: 'Class 1', sectionName: 'A', periods: 8, days: [1, 2, 3, 4, 5, 6], slots: [slot()] }),
      'PUT /timetable/slots': () => {
        if (clash) throw apiError(409, 'TEACHER_CLASH', [{ message: 'Teacher is busy in this period' }]);
        return ok(slot({ day: 2 }));
      },
    });
    const user = userEvent.setup();
    await pickSection(user);
    const table = await screen.findByRole('table', { name: 'Timetable' });
    expect(within(table).getByRole('button', { name: 'Mon period 1: English' })).toBeInTheDocument();
    await user.click(within(table).getByRole('button', { name: 'Tue period 1 empty' }));
    const dialog = await screen.findByRole('dialog');
    await user.selectOptions(within(dialog).getByLabelText(/^Subject/), id(51));
    await user.selectOptions(within(dialog).getByLabelText('Teacher'), id(801));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Teacher is busy in this period')).toBeInTheDocument();
    expect(sent(calls, 'PUT', '/timetable/slots')).toEqual({ sectionId: id(30), day: 2, period: 1, subjectId: id(51), teacherId: id(801) });
    clash = false;
    await user.selectOptions(within(dialog).getByLabelText('Teacher'), id(802));
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it("shows a teacher's week with the classes they take", async () => {
    renderApp('/console/timetable', { 'GET /staff': () => ok(teachers), 'GET /timetable/teacher/:id': () => ok({ teacherId: id(801), teacherName: 'Ravi Sir', periods: 8, days: [1, 2, 3, 4, 5, 6], slots: [slot({ day: 3, period: 4 })], covers: [] }) });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'Teacher timetable' }));
    await waitFor(() => expect(screen.getByLabelText('Teacher').querySelectorAll('option').length).toBeGreaterThan(1));
    await user.selectOptions(screen.getByLabelText('Teacher'), id(801));
    const table = await screen.findByRole('table', { name: 'Timetable' });
    expect(within(table).getByText('Class 1 A')).toBeInTheDocument();
  });

  it('shows who needs cover and who is free, assigns cover, and can remove it', async () => {
    const plan = (covered) => ({
      date: '2026-07-20',
      day: 1,
      absentTeacherIds: [id(801)],
      periods: [
        {
          period: 1,
          freeCount: 1,
          freeTeachers: [{ teacherId: id(802), name: 'Sita Madam' }],
          needs: [{ ...slot(), absentTeacherName: 'Ravi Sir', substitution: covered ? { id: id(1100), substituteTeacherId: id(802), substituteName: 'Sita Madam' } : null }],
        },
        ...[2, 3, 4, 5, 6, 7, 8].map((period) => ({ period, freeCount: 0, freeTeachers: [], needs: [] })),
      ],
    });
    let covered = false;
    const calls = renderApp('/console/timetable', {
      'GET /substitutions': () => ok(plan(covered)),
      'POST /substitutions': () => {
        covered = true;
        return ok({ id: id(1100) });
      },
      'DELETE /substitutions/:id': () => {
        covered = false;
        return ok({ deleted: true });
      },
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'Substitution' }));
    const table = await screen.findByRole('table', { name: 'Cover plan' });
    expect(within(table).getByText(/Ravi Sir absent/)).toBeInTheDocument();
    expect(within(table).getByText('1 free: Sita Madam')).toBeInTheDocument();
    await user.selectOptions(within(table).getByLabelText('Cover for Class 1 A period 1'), id(802));
    expect(await within(table).findByText('Covered by Sita Madam')).toBeInTheDocument();
    expect(sent(calls, 'POST', '/substitutions')).toMatchObject({ period: 1, sectionId: id(30), substituteTeacherId: id(802) });
    await user.click(within(table).getByRole('button', { name: 'Remove cover for Class 1 A period 1' }));
    await waitFor(() => expect(within(table).queryByText('Covered by Sita Madam')).not.toBeInTheDocument());
  });
});
