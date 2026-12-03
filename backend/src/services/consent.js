// Data Privacy Act of 2012 (RA 10173) consent notice shown on first login.
// Whenever the text changes, bump CONSENT_VERSION (e.g. '1.1'); every user
// will then be asked to agree again.
//
// NOTE FOR THE GROUP: review this text with your adviser / your school's
// Data Protection Officer before the final demo.
const CONSENT_VERSION = '1.1';

const CONSENT_TEXT = `InternSync Data Privacy Notice (version ${CONSENT_VERSION})

In compliance with the Data Privacy Act of 2012 (Republic Act No. 10173), InternSync collects and processes the following personal information:
- Your name, email address, username, and (for students) student number and program.
- Your assigned company, coordinator, and OJT schedule.
- Your time-in and time-out records and computed internship hours.
- Your phone's GPS location at the moment you time in or time out (not continuously).
- A single camera photo that you take when you time in. The photo is uploaded with that attendance record so your assigned coordinator can use it as supporting attendance proof. InternSync does not take photos in the background.
- A notification token for your device, if you allow notifications.

Purpose: to schedule and monitor on-the-job training (OJT) attendance and progress, validate attendance records using the submitted GPS location and time-in photo, and support coordinator review.

Access: your data can be seen only by you, your assigned coordinator, and the system administrator. It is not sold or shared with third parties.

Retention: attendance records and their proof photos are retained with OJT records until the OJT program ends and only as long as required by school policy. Accounts are deactivated, not deleted, so official attendance records stay complete.

Your rights: you may ask to access or correct your personal data, or raise a concern, through your coordinator or the school's Data Protection Officer.

By selecting "I agree", you consent to the collection and processing of your personal information as described above.`;

module.exports = { CONSENT_VERSION, CONSENT_TEXT };
