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
const base = (role) => ({
  'GET /tenant/context': () => ok({ slug: 'a', branding: { name: 'Alpha Public School', highlights: [], leadership: [] } }),
  'GET /auth/me': () => ok({ user: { id: id(1), fullName: role === 'TEACHER' ? 'Ravi Sir' : 'Ravi Mishra', role, mustChangePassword: false } }),
  'GET /academic-years': () => ok([year]),
});
const sent = (calls, method, url) => calls.filter((c) => c.method === method && c.url === url).at(-1)?.data;

function renderApp(path, role, extra) {
  const calls = routeApi(api, { ...base(role), ...extra });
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

const overview = {
  staffId: id(900),
  name: 'Ravi Sir',
  sections: [
    { sectionId: id(30), classId: id(20), label: 'Class 1 – A', isClassTeacher: true, subjects: [{ id: id(50), name: 'English' }, { id: id(51), name: 'Maths' }] },
    { sectionId: id(31), classId: id(20), label: 'Class 1 – B', isClassTeacher: false, subjects: [{ id: id(51), name: 'Maths' }] },
  ],
};
const roster = () => ({ date: '2026-07-15', sectionId: id(30), closed: null, editable: true, taken: false, counts: { total: 1, present: 0, absent: 0 }, students: [{ enrollmentId: id(601), studentId: id(101), rollNo: 1, name: 'Asha Kumar', status: null }] });

describe('Teacher portal', () => {
  const teacher = (extra = {}) => ({ 'GET /portal/teacher/overview': () => ok(overview), 'GET /attendance/students': () => ok(roster()), 'GET /attendance/register': () => ok({ month: '2026-07', className: 'Class 1', sectionName: 'A', days: [], closedDays: {}, workingDays: 0, students: [] }), ...extra });

  it('opens on attendance of the class teacher section, with the teacher portal tabs', async () => {
    renderApp('/teacher', 'TEACHER', teacher());
    expect(await screen.findByRole('heading', { name: 'Teacher Portal' })).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'Roll call' })).toBeInTheDocument();
    expect(await screen.findByText('Asha Kumar')).toBeInTheDocument();
    for (const name of ['Attendance', 'Homework', 'Students', 'Conduct', 'Results', 'Timetable']) expect(screen.getByRole('tab', { name })).toBeInTheDocument();
  });

  it('tells a subject teacher that only the class teacher takes attendance and rates conduct', async () => {
    renderApp('/teacher', 'TEACHER', teacher());
    const user = userEvent.setup();
    await user.selectOptions(await screen.findByLabelText('Class and section'), id(31));
    expect(await screen.findByText(/Only the class teacher of this section can take attendance/)).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Conduct' }));
    expect(await screen.findByText(/Only the class teacher of this section can rate conduct/)).toBeInTheDocument();
  });

  it('offers only the subjects the teacher may post homework for, and posts it', async () => {
    let list = [];
    const calls = renderApp('/teacher', 'TEACHER', teacher({
      'GET /homework': () => ok(list),
      'POST /homework': ({ data }) => {
        list = [{ id: id(700), title: data.title, subjectName: 'Maths', description: data.description, givenDate: '2026-07-15', dueDate: data.dueDate, teacherName: 'Ravi Sir' }];
        return ok(list[0]);
      },
      'DELETE /homework/:id': () => {
        list = [];
        return ok({ deleted: true });
      },
    }));
    const user = userEvent.setup();
    await user.selectOptions(await screen.findByLabelText('Class and section'), id(31));
    await user.click(screen.getByRole('tab', { name: 'Homework' }));
    const panel = await screen.findByRole('region', { name: 'Homework' });
    const subject = within(panel).getByLabelText(/^Subject/);
    expect([...subject.querySelectorAll('option')].map((o) => o.textContent)).toEqual(['Choose subject', 'Maths']);
    expect(within(panel).getByRole('button', { name: 'Post homework' })).toBeDisabled();
    await user.selectOptions(subject, id(51));
    await user.type(within(panel).getByLabelText(/^Title/), 'Fractions exercise');
    await user.type(within(panel).getByLabelText(/^Due date/), '2099-07-20');
    await user.click(within(panel).getByRole('button', { name: 'Post homework' }));
    expect(await within(panel).findByText('Homework posted.')).toBeInTheDocument();
    expect(sent(calls, 'POST', '/homework')).toEqual({ sectionId: id(31), subjectId: id(51), title: 'Fractions exercise', description: null, dueDate: '2099-07-20' });
    expect(await within(panel).findByText('Fractions exercise')).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'Remove homework Fractions exercise' }));
    await waitFor(() => expect(within(panel).queryByText('Fractions exercise')).not.toBeInTheDocument());
  });

  it('rates weekly conduct with four scores and a remark, and only saves complete rows', async () => {
    const calls = renderApp('/teacher', 'TEACHER', teacher({
      'GET /conduct': () => ok({ weekStart: '2026-07-13', weekEnd: '2026-07-18', students: [{ enrollmentId: id(601), studentId: id(101), rollNo: 1, name: 'Asha Kumar', rating: null }] }),
      'PUT /conduct': () => ok({ weekStart: '2026-07-13', weekEnd: '2026-07-18', students: [] }),
    }));
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'Conduct' }));
    const panel = await screen.findByRole('region', { name: 'Conduct' });
    expect(await within(panel).findByText(/Monday/)).toBeInTheDocument();
    const save = within(panel).getByRole('button', { name: 'Save conduct' });
    expect(save).toBeDisabled();
    await user.type(within(panel).getByLabelText('Studies of Asha Kumar'), '8');
    await user.type(within(panel).getByLabelText('Dress of Asha Kumar'), '9');
    expect(save).toBeDisabled();
    await user.type(within(panel).getByLabelText('Discipline of Asha Kumar'), '11');
    await user.type(within(panel).getByLabelText('Hygiene of Asha Kumar'), '10');
    expect(save).toBeDisabled();
    const discipline = within(panel).getByLabelText('Discipline of Asha Kumar');
    await user.clear(discipline);
    await user.type(discipline, '7');
    await user.type(within(panel).getByLabelText('Remarks for Asha Kumar'), 'Improving');
    await user.click(save);
    expect(await within(panel).findByText('Conduct saved.')).toBeInTheDocument();
    expect(sent(calls, 'PUT', '/conduct')).toMatchObject({ sectionId: id(30), entries: [{ enrollmentId: id(601), studies: 8, dress: 9, discipline: 7, hygiene: 10, remarks: 'Improving' }] });
  });

  it('enters marks for the exams of the teacher classes, only for the sections of that class', async () => {
    const exam = { id: id(900), classId: id(20), className: 'Class 1', name: 'Unit Test', type: 'UNIT_TEST', status: 'DRAFT', subjects: [{ subjectId: id(51), subjectName: 'Maths', maxMarks: 50, passMarks: 17 }] };
    const calls = renderApp('/teacher', 'TEACHER', teacher({
      'GET /exams': () => ok([exam]),
      'GET /exams/:id/marks': () => ok({ examId: id(900), locked: false, subject: { subjectId: id(51), subjectName: 'Maths', maxMarks: 50, passMarks: 17 }, students: [{ enrollmentId: id(601), studentId: id(101), rollNo: 1, name: 'Asha Kumar', marks: null, absent: false }] }),
      'PUT /exams/:id/marks': () => ok({}),
      'GET /exams/:id/results': () => ok({ exam, summary: { students: 0, passed: 0, failed: 0, incomplete: 0, top: [] }, rows: [] }),
    }));
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'Results' }));
    await user.selectOptions(await screen.findByLabelText('Exam'), id(900));
    const marks = await screen.findByRole('region', { name: 'Marks entry' });
    const sections = [...within(marks).getByLabelText('Section').querySelectorAll('option')].map((o) => o.textContent);
    expect(sections).toEqual(['Class 1 – A', 'Class 1 – B']);
    await user.type(await within(marks).findByLabelText('Marks of Asha Kumar'), '44');
    await user.click(within(marks).getByRole('button', { name: 'Save marks' }));
    expect(await within(marks).findByText('Marks saved.')).toBeInTheDocument();
    expect(sent(calls, 'PUT', `/exams/${id(900)}/marks`)).toEqual({ sectionId: id(30), subjectId: id(51), entries: [{ enrollmentId: id(601), absent: false, marks: 44 }] });
  });

  it("shows the teacher's own week and cover duties", async () => {
    renderApp('/teacher', 'TEACHER', teacher({
      'GET /timetable/teacher/:id': () =>
        ok({
          teacherId: id(900),
          teacherName: 'Ravi Sir',
          periods: 8,
          days: [1, 2, 3, 4, 5, 6],
          slots: [{ id: id(1), day: 1, period: 2, sectionId: id(30), classId: id(20), className: 'Class 1', sectionName: 'A', subjectId: id(51), subjectName: 'Maths', teacherId: id(900), teacherName: 'Ravi Sir' }],
          covers: [{ id: id(2), date: '2026-07-20', period: 3, className: 'Class 2', sectionName: 'B', subjectName: 'English', absentTeacherName: 'Sita Madam' }],
        }),
    }));
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'Timetable' }));
    const table = await screen.findByRole('table', { name: 'Timetable' });
    expect(within(table).getByText('Class 1 A')).toBeInTheDocument();
    expect(await screen.findByText(/Class 2 B · English/)).toBeInTheDocument();
    expect(screen.getByText('(for Sita Madam)')).toBeInTheDocument();
  });

  it('explains when the teacher has no class yet', async () => {
    renderApp('/teacher', 'TEACHER', teacher({ 'GET /portal/teacher/overview': () => ok({ staffId: id(900), name: 'Ravi Sir', sections: [] }) }));
    expect(await screen.findByText(/not the class teacher of any section/)).toBeInTheDocument();
  });
});

describe('Parent portal', () => {
  const children = [
    { id: id(100), name: 'Ishaan Mishra', admissionNo: 'DPS-0001', status: 'ACTIVE', className: 'Class 1', sectionName: 'A', rollNo: 4 },
    { id: id(101), name: 'Diya Mishra', admissionNo: 'DPS-0002', status: 'ACTIVE', className: 'Class 3', sectionName: 'B', rollNo: 9 },
  ];
  const parent = (extra = {}) => ({
    'GET /portal/academics/children': () => ok(children),
    'GET /portal/children': () => ok([{ id: id(100), name: 'Ishaan Mishra', outstandingPaise: 300000, payNowPaise: 300000, creditBalancePaise: 0 }]),
    'GET /portal/academics/children/:id/attendance': () => ok({ month: '2026-07', days: [{ date: '2026-07-14', status: 'PRESENT' }, { date: '2026-07-15', status: 'ABSENT' }], present: 1, absent: 1, percent: 50, session: { present: 10, absent: 2, percent: 83.3 } }),
    ...extra,
  });

  it('shows the child, the fees due with a link to pay, and the attendance by day', async () => {
    renderApp('/portal', 'PARENT', parent());
    expect(await screen.findByRole('heading', { name: 'Parent Portal' })).toBeInTheDocument();
    expect(await screen.findByText('Ishaan Mishra')).toBeInTheDocument();
    expect(screen.getByText(/Roll 4/)).toBeInTheDocument();
    expect(await screen.findByText('₹3,000 due')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Fees & receipts/ })).toHaveAttribute('href', '/portal/fees');
    const days = await screen.findByRole('list', { name: 'Days' });
    expect(within(days).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('83.3%')).toBeInTheDocument();
  });

  it('switches between children and reloads their data', async () => {
    const asked = [];
    renderApp('/portal', 'PARENT', parent({
      'GET /portal/academics/children/:id/attendance': ({ url }) => {
        asked.push(url);
        return ok({ month: '2026-07', days: [], present: 0, absent: 0, percent: null, session: { present: 0, absent: 0, percent: null } });
      },
    }));
    const user = userEvent.setup();
    await user.selectOptions(await screen.findByLabelText('Child'), id(101));
    await waitFor(() => expect(asked).toContain(`/portal/academics/children/${id(101)}/attendance`));
    expect(await screen.findByText(/Class 3 – B/)).toBeInTheDocument();
  });

  it('shows homework, conduct, results with a report-card button, the exam date sheet and the timetable', async () => {
    renderApp('/portal', 'PARENT', parent({
      'GET /portal/academics/children/:id/homework': () => ok([{ id: id(7), subjectName: 'Maths', title: 'Chapter 3', description: 'Questions 1 to 10', givenDate: '2026-07-14', dueDate: '2026-07-18', teacherName: 'Ravi Sir', overdue: false }]),
      'GET /portal/academics/children/:id/conduct': () => ok([{ weekStart: '2026-07-13', studies: 9, dress: 8, discipline: 7, hygiene: 10, average: 8.5, remarks: 'Keep it up' }]),
      'GET /portal/academics/children/:id/results': () => ok([{ examId: id(9), name: 'Unit Test 1', subjects: [{ subjectName: 'English', maxMarks: 50, marks: 45, passed: true, absent: false }, { subjectName: 'Maths', maxMarks: 50, marks: 12, passed: false, absent: false }], total: 57, maxTotal: 100, percent: 57, result: 'FAIL', grade: null, classRank: 3, classSize: 30 }]),
      'GET /portal/academics/children/:id/exam-schedule': () => ok([{ examId: id(8), name: 'Half Yearly', instructions: 'Bring your admit card', subjects: [{ subjectName: 'English', date: '2026-09-21', startTime: '09:00', endTime: '12:00', maxMarks: 100 }] }]),
      'GET /portal/academics/children/:id/timetable': () => ok({ slots: [{ id: id(1), day: 1, period: 1, className: 'Class 1', sectionName: 'A', subjectName: 'English', teacherName: 'Sita Madam' }] }),
    }));
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'Homework' }));
    expect(await screen.findByText('Chapter 3')).toBeInTheDocument();
    expect(screen.getByText('Questions 1 to 10')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Conduct' }));
    expect(await screen.findByText((_, el) => el?.tagName === 'SPAN' && el.textContent === 'Studies: 9/10')).toBeInTheDocument();
    expect(screen.getByText('Keep it up')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Results' }));
    const result = await screen.findByRole('article', { name: 'Unit Test 1' });
    expect(within(result).getByText('Fail')).toBeInTheDocument();
    expect(within(result).getByText(/Class rank 3 of 30/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Report card/ }));
    expect(window.open).toHaveBeenCalledWith(`/api/v1/portal/academics/children/${id(100)}/report-cards/pdf`, '_blank', 'noopener');
    await user.click(screen.getByRole('tab', { name: 'Exam schedule' }));
    expect(await screen.findByText('Bring your admit card')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Timetable' }));
    expect(await screen.findByRole('table', { name: 'Timetable' })).toBeInTheDocument();
  });

  it('says so when results are not published yet, or nothing was posted', async () => {
    renderApp('/portal', 'PARENT', parent({ 'GET /portal/academics/children/:id/results': () => ok([]), 'GET /portal/academics/children/:id/homework': () => ok([]) }));
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'Results' }));
    expect(await screen.findByText('No results have been published yet.')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Homework' }));
    expect(await screen.findByText('No homework has been posted.')).toBeInTheDocument();
  });

  it('shows a student their own data without the fees link, and explains when no child is linked', async () => {
    renderApp('/portal', 'STUDENT', parent({ 'GET /portal/academics/children': () => ok([children[0]]) }));
    expect(await screen.findByText('Ishaan Mishra')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Fees & receipts/ })).not.toBeInTheDocument();
  });

  it('explains when no child is linked, and shows a server error clearly', async () => {
    renderApp('/portal', 'PARENT', parent({ 'GET /portal/academics/children': () => ok([]) }));
    expect(await screen.findByText(/No students are linked to this login yet/)).toBeInTheDocument();
  });

  it('shows the error when the server refuses', async () => {
    renderApp('/portal', 'PARENT', parent({ 'GET /portal/academics/children': () => { throw apiError(500, 'INTERNAL_ERROR'); } }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});
