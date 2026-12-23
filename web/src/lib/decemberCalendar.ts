// Scheduled NYSE cash equity closes for the sealed Dec 21 cohort only.
// Checked 2026-12-22 against https://www.nyse.com/trade/hours-calendars
// This list does not assert that a future session actually took place.
// All dates below are Eastern Standard Time. Dec 24 closes at 13:00 ET.
const days = [
  '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24',
  '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31',
  '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08',
  '2027-01-11', '2027-01-12', '2027-01-13', '2027-01-14', '2027-01-15',
  '2027-01-19', '2027-01-20', '2027-01-21',
];
export const decemberCalendar = Object.freeze(days.map(date => Object.freeze({
  date, closeUtc: date + (date === '2026-12-24' ? 'T18:00:00.000Z' : 'T21:00:00.000Z'),
})));
